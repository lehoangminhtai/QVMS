<?php

namespace App\Services\Task;

use App\Auth\AuthContext;
use App\Exceptions\ApiException;
use App\Repositories\TaskRepository;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Ghi validation task. Mọi thay đổi sinh lịch sử ở đây (một chỗ) để FE và import
 * ghi giống nhau. Trạng thái task và trạng thái phê duyệt là HAI khái niệm tách
 * biệt: duyệt đủ năm người KHÔNG tự đánh dấu task COMPLETED.
 */
class TaskService
{
    public const STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'PENDING_APPROVAL', 'COMPLETED', 'OVERDUE', 'REJECTED'];
    public const APPROVAL_STATUSES = ['PENDING', 'NEEDS_REVIEW', 'APPROVED', 'REJECTED'];

    private const T = TaskRepository::TABLE;
    private const A = TaskRepository::APPROVALS;
    private const H = TaskRepository::HISTORY;

    public function __construct(
        private TaskRepository $tasks,
        private MasterDataService $master,
    ) {}

    /**
     * Phê duyệt chỉ đi qua `approval()` (ký). Người không phải ADMIN sửa task thì giữ nguyên
     * trạng thái duyệt hiện có — không "ký hộ" được qua form sửa.
     */
    private function guardApprovers(array $input, ?array $current, ?AuthContext $ctx): array
    {
        if (!$ctx || $ctx->hasRole('ADMIN')) {
            return $input;
        }
        $input['approvers'] = $current !== null
            ? $current['approvers']
            : array_map(fn ($a) => ['name' => $a['name'], 'status' => 'PENDING'], $input['approvers'] ?? []);

        return $input;
    }

    public function create(array $input, ?string $actor, ?AuthContext $ctx = null): array
    {
        $input = $this->guardApprovers($input, null, $ctx);
        $id = (string) Str::uuid();
        DB::transaction(function () use ($id, $input, $actor) {
            DB::table(self::T)->insert($this->row($input) + [
                'id'         => $id,
                'sort_order' => $this->tasks->maxSortOrder() + 1,
                'created_by' => $actor,
                'updated_by' => $actor,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $this->writeApprovers($id, $input['approvers'] ?? []);
            $this->log($id, [['type' => 'CREATED']], $actor);
        });

        return $this->tasks->find($id);
    }

    public function update(string $id, array $input, ?string $actor, ?AuthContext $ctx = null): array
    {
        $prev = $this->mustFind($id);
        $input = $this->guardApprovers($input, $prev, $ctx);
        DB::transaction(function () use ($id, $prev, $input, $actor) {
            DB::table(self::T)->where('id', $id)->update($this->row($input) + ['updated_by' => $actor, 'updated_at' => now()]);
            $this->writeApprovers($id, $input['approvers'] ?? []);
            $this->log($id, $this->diffEvents($prev, $input), $actor);
        });

        return $this->tasks->find($id);
    }

    public function updateDates(string $id, string $start, string $end, ?string $actor): array
    {
        $t = $this->mustFind($id);
        if ($start > $end) {
            throw new ApiException('date_order', 'Must Start không được sau Must Completed.', 422);
        }

        return $this->update($id, ['mustStart' => $start, 'mustCompleted' => $end] + $t, $actor);
    }

    /** @param string[] $ids */
    public function destroy(array $ids): int
    {
        return DB::table(self::T)->whereIn('id', $ids)->delete(); // approvals + history: ON DELETE CASCADE
    }

    /** Thao tác duyệt mô phỏng (chưa có đăng nhập). Không đổi trạng thái thực thi của task. */
    public function approval(string $id, string $approver, string $action, ?string $comment, ?string $actor, ?AuthContext $ctx = null): array
    {
        // Ký là việc của chính người duyệt. ADMIN chỉ được đặt lại (RESET) chữ ký của người khác.
        if ($ctx && $ctx->displayName() !== $approver && !($action === 'RESET' && $ctx->hasRole('ADMIN'))) {
            throw new ApiException('not_your_approval', 'Bạn chỉ có thể ký duyệt ở dòng của chính mình.', 403);
        }
        $t = $this->mustFind($id);
        $comment = $comment !== null && trim($comment) !== '' ? $comment : null;
        if ($action !== 'APPROVE' && $action !== 'RESET' && $comment === null) {
            throw new ApiException('comment_required', 'Cần nhập nhận xét.', 422);
        }

        DB::transaction(function () use ($t, $id, $approver, $action, $comment, $actor) {
            $current = collect($t['approvers'])->firstWhere('name', $approver);
            if (!$current) {
                DB::table(self::A)->insert(['task_id' => $id, 'approver' => $approver, 'status' => 'PENDING', 'position' => count($t['approvers'])]);
                $current = ['name' => $approver, 'status' => 'PENDING'];
            }

            $events = [];
            if ($action === 'COMMENT') {
                DB::table(self::A)->where('task_id', $id)->where('approver', $approver)->update(['comment' => $comment]);
                $events[] = ['type' => 'COMMENTED', 'approver' => $approver, 'comment' => $comment];
            } else {
                $status = ['APPROVE' => 'APPROVED', 'REJECT' => 'REJECTED', 'RESET' => 'PENDING'][$action];
                DB::table(self::A)->where('task_id', $id)->where('approver', $approver)->update(array_filter([
                    'status'      => $status,
                    'comment'     => $comment,
                    'approved_at' => $action === 'RESET' ? null : now(),
                ], fn ($v, $k) => $v !== null || $k === 'approved_at', ARRAY_FILTER_USE_BOTH));
                $events[] = [
                    'type'     => ['APPROVE' => 'APPROVED', 'REJECT' => 'REJECTED', 'RESET' => 'APPROVAL_RESET'][$action],
                    'approver' => $approver,
                    'from'     => $current['status'],
                    'to'       => $status,
                    'comment'  => $comment,
                ];
                $after = array_map(fn ($a) => $a['name'] === $approver ? ['status' => $status] + $a : $a, $t['approvers'] ?: [['name' => $approver, 'status' => $status]]);
                if (!self::allApproved($t['approvers']) && self::allApproved($after)) {
                    $events[] = ['type' => 'APPROVAL_COMPLETED'];
                }
            }
            DB::table(self::T)->where('id', $id)->update(['updated_by' => $actor, 'updated_at' => now()]);
            $this->log($id, $events, $actor);
        });

        return $this->tasks->find($id);
    }

    /** Thứ tự hàng mới (Gantt kéo lên/xuống). Id không có trong danh sách giữ thứ tự cũ, xếp sau. */
    public function reorder(array $ids): void
    {
        DB::transaction(function () use ($ids) {
            $rest = DB::table(self::T)->whereNotIn('id', $ids)->orderBy('sort_order')->pluck('id')->all();
            foreach (array_chunk(array_values(array_merge($ids, $rest)), 200, false) as $c => $chunk) {
                $case = '';
                $bindings = [];
                foreach ($chunk as $i => $id) {
                    $case .= ' WHEN ? THEN ?';
                    array_push($bindings, $id, $c * 200 + $i + 1);
                }
                DB::update(
                    'UPDATE ' . self::T . " SET sort_order = CASE id{$case} END WHERE id IN (" . implode(',', array_fill(0, count($chunk), '?')) . ')',
                    [...$bindings, ...$chunk]
                );
            }
        });
    }

    /**
     * Áp dụng dữ liệu đã parse từ Excel (FE parse + preview, server ghi).
     * merge: trùng Family/Lines/Process/Items thì cập nhật, còn lại thêm mới. replace: thay toàn bộ.
     *
     * @return array{added:int,updated:int}
     */
    public function import(array $incoming, string $mode, array $itemTypes, array $approverNames, ?string $actor): array
    {
        return DB::transaction(function () use ($incoming, $mode, $itemTypes, $approverNames, $actor) {
            $added = 0;
            $updated = 0;
            if ($mode === 'replace') {
                DB::table(self::T)->delete();
                $this->master->clear();
            }
            $byKey = [];
            foreach ($this->tasks->all() as $t) {
                $byKey[self::key($t)] ??= $t;
            }
            $order = $this->tasks->maxSortOrder();

            foreach ($incoming as $inc) {
                $existing = $byKey[self::key($inc)] ?? null;
                if ($existing) {
                    unset($byKey[self::key($inc)]); // dòng trùng thứ hai trong file → thêm mới, không merge hai lần
                    $updated++;
                    DB::table(self::T)->where('id', $existing['id'])->update($this->row($inc) + [
                        'source' => isset($inc['source']) ? json_encode($inc['source'], JSON_UNESCAPED_UNICODE) : null,
                        'updated_by' => $actor,
                        'updated_at' => now(),
                    ]);
                    $this->writeApprovers($existing['id'], $inc['approvers'] ?? []);
                    $this->log($existing['id'], $inc['history'] ?? [['type' => 'IMPORTED']], $actor);
                    continue;
                }
                $added++;
                $this->insertImported($inc, ++$order, $actor);
            }

            $this->master->mergeFromTasks($this->tasks->all(), $itemTypes, $approverNames);

            return ['added' => $added, 'updated' => $updated];
        });
    }

    /**
     * Khôi phục dữ liệu gốc từ workbook. `database/seeders/data/qvms_seed.json` sinh bằng
     * `npm run seed:build` ở FE — cùng bộ parse Excel với màn hình Import, nên seed và import khớp nhau.
     */
    public function reset(?string $actor = null): void
    {
        $path = database_path('seeders/data/qvms_seed.json');
        $seed = json_decode((string) file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);

        DB::transaction(function () use ($seed, $actor) {
            DB::table(self::T)->delete();
            $this->master->clear();
            foreach ($seed['tasks'] as $i => $t) {
                $this->insertImported($t, $i + 1, $actor, keepId: true);
            }
            $this->master->mergeFromTasks($this->tasks->all(), $seed['itemTypes'] ?? [], $seed['approverNames'] ?? []);
        });
    }

    // ----------------------------------------------------------------------

    private function insertImported(array $t, int $order, ?string $actor, bool $keepId = false): void
    {
        $id = $keepId && !empty($t['id']) ? $t['id'] : (string) Str::uuid();
        DB::table(self::T)->insert($this->row($t) + [
            'id'         => $id,
            'sort_order' => $order,
            'source'     => isset($t['source']) ? json_encode($t['source'], JSON_UNESCAPED_UNICODE) : null,
            'created_by' => $actor,
            'updated_by' => $actor,
            'created_at' => isset($t['createdAt']) ? self::local($t['createdAt']) : now(),
            'updated_at' => isset($t['updatedAt']) ? self::local($t['updatedAt']) : now(),
        ]);
        $this->writeApprovers($id, $t['approvers'] ?? []);
        $this->log($id, $t['history'] ?? [['type' => 'IMPORTED']], $actor);
    }

    private function mustFind(string $id): array
    {
        return $this->tasks->find($id) ?? throw new ApiException('not_found', 'Không tìm thấy task.', 404);
    }

    /** Input camelCase của FE → cột DB. Chuỗi giữ nguyên (không trim) — dữ liệu gốc có khoảng trắng có nghĩa. */
    private function row(array $i): array
    {
        $opt = fn (string $k) => isset($i[$k]) && $i[$k] !== '' ? $i[$k] : null;

        return [
            'family'              => $i['family'],
            'lines'               => $i['lines'],
            'process'             => $i['process'],
            'items'               => $i['items'],
            'type'                => $i['type'],
            'documents'           => $opt('documents'),
            'must_start'          => $opt('mustStart'),
            'must_completed'      => $opt('mustCompleted'),
            'document_owner'      => $opt('documentOwner'),
            'document_submission' => $opt('documentSubmission'),
            'status'              => in_array($i['status'] ?? '', self::STATUSES, true) ? $i['status'] : 'NOT_STARTED',
        ];
    }

    private function writeApprovers(string $taskId, array $approvers): void
    {
        DB::table(self::A)->where('task_id', $taskId)->delete();
        $rows = [];
        foreach (array_values($approvers) as $pos => $a) {
            $rows[] = [
                'task_id'     => $taskId,
                'approver'    => $a['name'],
                'status'      => in_array($a['status'] ?? '', self::APPROVAL_STATUSES, true) ? $a['status'] : 'PENDING',
                'comment'     => $a['comment'] ?? null,
                'approved_at' => !empty($a['approvedAt']) ? self::local($a['approvedAt']) : null,
                'position'    => $pos,
            ];
        }
        if ($rows) {
            DB::table(self::A)->insert($rows);
        }
    }

    /** @param array<int,array<string,mixed>> $events mới nhất trước hoặc sau đều được; `at` thiếu thì lấy now */
    private function log(string $taskId, array $events, ?string $actor): void
    {
        if (!$events) {
            return;
        }
        $base = now();
        $rows = [];
        foreach (array_values($events) as $i => $e) {
            $rows[] = [
                'id'         => !empty($e['id']) && Str::isUuid($e['id']) ? $e['id'] : (string) Str::uuid(),
                'task_id'    => $taskId,
                'type'       => $e['type'],
                'approver'   => $e['approver'] ?? null,
                'comment'    => isset($e['comment']) ? mb_substr((string) $e['comment'], 0, 1000) : null,
                'from_value' => isset($e['from']) ? mb_substr((string) $e['from'], 0, 100) : null,
                'to_value'   => isset($e['to']) ? mb_substr((string) $e['to'], 0, 100) : null,
                'actor'      => $e['actor'] ?? $actor,
                // cùng một lần ghi: sự kiện sau mới hơn vài ms (APPROVAL_COMPLETED nằm trên APPROVED)
                'created_at' => isset($e['at']) ? self::local($e['at']) : $base->copy()->addMilliseconds($i)->format('Y-m-d H:i:s.v'),
            ];
        }
        DB::table(self::H)->insertOrIgnore($rows);
    }

    /** Sự kiện lịch sử suy ra từ một lần sửa — cùng quy tắc với FE trước đây. */
    private function diffEvents(array $prev, array $next): array
    {
        $out = [];
        $g = fn (array $a, string $k) => isset($a[$k]) && $a[$k] !== '' ? (string) $a[$k] : null;

        if (($prev['status'] ?? null) !== ($next['status'] ?? null)) {
            $out[] = ['type' => 'STATUS_CHANGED', 'from' => $prev['status'] ?? null, 'to' => $next['status'] ?? null];
        }
        if ($g($prev, 'mustStart') !== $g($next, 'mustStart') || $g($prev, 'mustCompleted') !== $g($next, 'mustCompleted')) {
            $out[] = [
                'type' => 'DATES_CHANGED',
                'from' => ($g($prev, 'mustStart') ?? '—') . ' → ' . ($g($prev, 'mustCompleted') ?? '—'),
                'to'   => ($g($next, 'mustStart') ?? '—') . ' → ' . ($g($next, 'mustCompleted') ?? '—'),
            ];
        }
        if ($g($next, 'documentSubmission') !== null && $g($prev, 'documentSubmission') !== $g($next, 'documentSubmission')) {
            $out[] = ['type' => 'DOCUMENT_SUBMITTED', 'to' => $g($next, 'documentSubmission')];
        }
        $prevApprovers = collect($prev['approvers'] ?? [])->keyBy('name');
        foreach ($next['approvers'] ?? [] as $a) {
            $old = $prevApprovers->get($a['name']);
            if (($old['status'] ?? 'PENDING') === $a['status']) {
                continue;
            }
            $out[] = [
                'type'     => $a['status'] === 'APPROVED' ? 'APPROVED' : ($a['status'] === 'REJECTED' ? 'REJECTED' : 'APPROVAL_RESET'),
                'approver' => $a['name'],
                'from'     => $old['status'] ?? 'PENDING',
                'to'       => $a['status'],
                'comment'  => $a['comment'] ?? null,
            ];
        }
        foreach (['family', 'lines', 'process', 'items', 'type', 'documents', 'documentOwner'] as $f) {
            if ($g($prev, $f) !== $g($next, $f)) {
                $out[] = ['type' => 'UPDATED'];
                break;
            }
        }
        if (!self::allApproved($prev['approvers'] ?? []) && self::allApproved($next['approvers'] ?? [])) {
            $out[] = ['type' => 'APPROVAL_COMPLETED'];
        }

        return $out;
    }

    private static function allApproved(array $approvers): bool
    {
        return $approvers && collect($approvers)->every(fn ($a) => ($a['status'] ?? null) === 'APPROVED');
    }

    /** Khoá nhận diện dòng trùng khi merge: không phân biệt hoa thường / khoảng trắng thừa. */
    public static function key(array $t): string
    {
        return implode('|', array_map(
            fn ($k) => mb_strtolower(preg_replace('/\s+/u', ' ', trim((string) ($t[$k] ?? '')))),
            ['family', 'lines', 'process', 'items']
        ));
    }

    private static function local(string $iso): string
    {
        return Carbon::parse($iso)->setTimezone(config('app.timezone'))->format('Y-m-d H:i:s.v');
    }
}
