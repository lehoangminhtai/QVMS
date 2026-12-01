<?php

namespace App\Services\Task;

use App\Auth\AuthContext;
use App\Exceptions\ApiException;
use App\Repositories\TaskRepository;
use App\Services\Auth\UserService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Ghi validation task. Mọi thay đổi sinh lịch sử ở đây (một chỗ) để FE và import ghi giống nhau.
 *
 * Quy trình trạng thái — chỉ task Doc (chỉ đổi qua submit / ký, form sửa không đổi được):
 *   NOT_STARTED --submit()--> PENDING_APPROVAL --đủ chữ ký--> COMPLETED
 *   Doc chưa có người duyệt: submit() → COMPLETED luôn.
 *   RESET một chữ ký của task COMPLETED → quay lại PENDING_APPROVAL.
 *   Đã gửi (khác NOT_STARTED) → chỉ ADMIN sửa được.
 * Run: ngoài quy trình — không gửi, không ký, không trạng thái (lưu NOT_STARTED, không ngày gửi; FE hiện "—").
 * Người duyệt chỉ có PENDING (chờ ký) / APPROVED (đã ký).
 */
class TaskService
{
    public const STATUSES = ['NOT_STARTED', 'PENDING_APPROVAL', 'COMPLETED'];
    public const APPROVAL_STATUSES = ['PENDING', 'APPROVED'];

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

    /**
     * Bộ người duyệt của task ĐÃ CÓ theo các tên được tick (form sửa / modal Submit):
     *  - người giữ lại giữ nguyên dòng của mình (trạng thái, nhận xét, ngày ký); người mới = PENDING;
     *  - người ĐÃ KÝ không bỏ được (422 approver_signed);
     *  - chỉ thêm được user có role APPROVER (tên lạ bị bỏ qua); task Doc còn ≥ 1 người (422 approvers_required);
     *  - thứ tự = thứ tự cột người duyệt. Ký / đặt lại chỉ qua approval().
     */
    private function pickApprovers(array $current, array $names, string $type): array
    {
        $names = array_values(array_unique(array_map('strval', $names)));
        $now = array_column($current, 'name');
        if ($type === 'Run' || (count($names) === count($now) && !array_diff($names, $now))) {
            return $current; // Run never signs; same set → nothing to check (e.g. a date-only update)
        }
        foreach ($current as $a) {
            if (($a['status'] ?? null) === 'APPROVED' && !in_array($a['name'], $names, true)) {
                throw new ApiException('approver_signed', "{$a['name']} đã ký — không bỏ được người này.", 422);
            }
        }
        $byName = collect($current)->keyBy('name');
        $order = array_values(array_unique(array_merge(app(UserService::class)->approverNames(), $now)));
        $out = [];
        foreach ($order as $n) {
            if (in_array($n, $names, true)) {
                $out[] = $byName[$n] ?? ['name' => $n, 'status' => 'PENDING'];
            }
        }
        if (!$out) {
            throw new ApiException('approvers_required', 'Chọn ít nhất một người duyệt.', 422);
        }

        return $out;
    }

    /** Giá trị suy ra do server quyết định: Type theo Items (sheet `table`); task mới có đủ cột người duyệt. */
    private function derive(array $input, bool $creating): array
    {
        // Family / Lines / Process are typed by hand: one spelling per group (Gantt groups by the exact text)
        foreach (['family', 'lines', 'process'] as $col) {
            if (isset($input[$col])) {
                $input[$col] = $this->canonical($col, (string) $input[$col]);
            }
        }
        $input['type'] = $this->master->typeFor((string) ($input['items'] ?? '')) ?? ($input['type'] ?? 'Doc');
        // same day is fine (a one-day task); Must Completed before Must Start is not
        if (!empty($input['mustStart']) && !empty($input['mustCompleted']) && $input['mustCompleted'] < $input['mustStart']) {
            throw new ApiException('date_order', 'Must Completed không được trước Must Start.', 422);
        }
        if ($creating) {
            $all = app(UserService::class)->approverNames();
            if (!array_key_exists('approvers', $input) || $input['type'] === 'Run') {
                $chosen = $all; // API / import without a choice, or Run (never signs): every approver column
            } else {
                // Doc: only the approvers the creator ticked — real APPROVER users, in column order
                $picked = array_column($input['approvers'], 'name');
                $chosen = array_values(array_filter($all, fn ($n) => in_array($n, $picked, true)));
                if (!$chosen) {
                    throw new ApiException('approvers_required', 'Chọn ít nhất một người duyệt.', 422);
                }
            }
            $input['approvers'] = array_map(fn ($n) => ['name' => $n, 'status' => 'PENDING'], $chosen);
        }

        return $input;
    }

    public function create(array $input, ?string $actor, ?AuthContext $ctx = null): array
    {
        // `+` keeps the LEFT value: the form's status wins, NOT_STARTED is only the default
        $input = $this->guardApprovers($this->derive($input, true), null, $ctx) + ['status' => 'NOT_STARTED'];
        if (self::workflow()) {
            // Doc starts Not Started (Submit moves it on); Run has no workflow — its "Completed" box is kept
            $input['status'] = $input['type'] === 'Run' && ($input['status'] ?? '') === 'COMPLETED' ? 'COMPLETED' : 'NOT_STARTED';
            if ($ctx) {
                $input['documentOwner'] = $ctx->displayName(); // chủ tài liệu = người tạo task
            }
            unset($input['documentSubmission']); // chỉ submit() mới điền
        } elseif ($ctx && empty($input['documentOwner'])) {
            $input['documentOwner'] = $ctx->displayName(); // manual: mặc định người tạo, sửa tay được
        }
        [$input, $submitted] = self::autoSubmit($input);
        $id = (string) Str::uuid();
        DB::transaction(function () use ($id, $input, $actor, $submitted) {
            DB::table(self::T)->insert($this->row($input) + [
                'id'         => $id,
                'sort_order' => $this->tasks->maxSortOrder() + 1,
                'created_by' => $actor,
                'updated_by' => $actor,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $this->writeApprovers($id, $input['approvers'] ?? []);
            $moved = $input['status'] !== 'NOT_STARTED' && $input['type'] === 'Doc'
                ? [['type' => 'STATUS_CHANGED', 'from' => 'NOT_STARTED', 'to' => $input['status']]] : [];
            $this->log($id, array_merge([['type' => 'CREATED']], $moved, $submitted), $actor);
        });

        return $this->tasks->find($id);
    }

    /** Chỉ chủ task (Document Owner = người tạo) mới sửa / gửi được; ADMIN được làm mọi task. */
    private static function assertOwner(array $task, ?AuthContext $ctx): void
    {
        if (!self::workflow()) {
            return; // manual: chỉ phân quyền theo role (api.role_routes)
        }
        if ($ctx && !$ctx->hasRole('ADMIN') && $ctx->displayName() !== ($task['documentOwner'] ?? null)) {
            throw new ApiException('not_your_task', 'Chỉ người tạo task mới được sửa / gửi duyệt.', 403);
        }
    }

    /** Sửa được = chủ task khi task CHƯA gửi; đã gửi duyệt thì chỉ ADMIN. */
    private static function assertEditable(array $task, ?AuthContext $ctx): void
    {
        self::assertOwner($task, $ctx);
        if (self::workflow() && $ctx && !$ctx->hasRole('ADMIN') && ($task['type'] ?? 'Doc') === 'Doc' && $task['status'] !== 'NOT_STARTED') {
            throw new ApiException('task_locked', 'Task đã gửi duyệt — chỉ Admin mới sửa được.', 403);
        }
    }

    public function update(string $id, array $input, ?string $actor, ?AuthContext $ctx = null): array
    {
        $prev = $this->mustFind($id);
        self::assertEditable($prev, $ctx);
        // đã có người ký → Documents khoá (kể cả ADMIN): người ký đã duyệt đúng số tài liệu này
        $signed = collect($prev['approvers'])->contains(fn ($a) => ($a['status'] ?? null) === 'APPROVED');
        if ($signed && trim((string) ($prev['documents'] ?? '')) !== trim((string) ($input['documents'] ?? ''))) {
            throw new ApiException('documents_locked', 'Task đã có người ký — không sửa được Documents.', 422);
        }
        // the approver SET may change (untick a pending one, tick a new one); statuses only change by signing
        $picked = isset($input['approvers']) ? array_column($input['approvers'], 'name') : null;
        $input = $this->derive($input, false);
        $input['approvers'] = $picked === null ? $prev['approvers'] : $this->pickApprovers($prev['approvers'], $picked, $input['type']);
        // form không đổi trạng thái; chỉ khi ADMIN sửa chữ ký thì tính lại (task COMPLETED import thiếu chữ ký không bị mở lại khi sửa ngày)
        if (self::workflow()) {
            $signs = fn (array $list) => array_column($list, 'status', 'name');
            $input['status'] = $input['type'] === 'Run'
                ? (($input['status'] ?? '') === 'COMPLETED' ? 'COMPLETED' : 'NOT_STARTED') // Run: the "Completed" box
                : ($signs($input['approvers'] ?? []) === $signs($prev['approvers'])
                    ? $prev['status']
                    : self::settle(['status' => $prev['status']] + $input, $input['approvers'] ?? []));
            // chủ tài liệu (người tạo) và ngày gửi (submit) không sửa qua form
            $input['documentOwner'] = $prev['documentOwner'] ?? null;
            $input['documentSubmission'] = $prev['documentSubmission'] ?? null;
        } // manual: Status / Owner / Submission lấy đúng như form gửi
        [$input] = self::autoSubmit($input); // status + submission date changes are logged by diffEvents
        DB::transaction(function () use ($id, $prev, $input, $actor) {
            DB::table(self::T)->where('id', $id)->update($this->row($input) + ['updated_by' => $actor, 'updated_at' => now()]);
            $this->writeApprovers($id, $input['approvers'] ?? []);
            $this->log($id, $this->diffEvents($prev, $input), $actor);
        });

        return $this->tasks->find($id);
    }

    public function updateDates(string $id, string $start, string $end, ?string $actor, ?AuthContext $ctx = null): array
    {
        $t = $this->mustFind($id);
        self::assertEditable($t, $ctx);
        if ($start > $end) {
            throw new ApiException('date_order', 'Must Completed không được trước Must Start.', 422);
        }

        return $this->update($id, ['mustStart' => $start, 'mustCompleted' => $end] + $t, $actor, $ctx);
    }

    /** @param string[] $ids — không phải ADMIN: chỉ xoá được task của mình khi chưa gửi duyệt (cùng luật với sửa). */
    public function destroy(array $ids, ?AuthContext $ctx = null): int
    {
        if ($ctx && !$ctx->hasRole('ADMIN')) {
            foreach (DB::table(self::T)->whereIn('id', $ids)->get(['document_owner', 'status']) as $r) {
                self::assertEditable(['documentOwner' => $r->document_owner, 'status' => $r->status], $ctx);
            }
        }

        return DB::table(self::T)->whereIn('id', $ids)->delete(); // approvals + history: ON DELETE CASCADE
    }

    /** Ký / đặt lại. Ký đủ → task COMPLETED; đặt lại chữ ký của task COMPLETED → PENDING_APPROVAL. */
    public function approval(string $id, string $approver, string $action, ?string $actor, ?AuthContext $ctx = null): array
    {
        // Ký là việc của chính người duyệt (workflow), trừ ADMIN.
        // ADMIN: mọi dòng, mọi thao tác, kể cả ký hộ trước khi Submit. Manual: APPROVER nào cũng làm được mọi dòng.
        $admin = $ctx?->hasRole('ADMIN') ?? false;
        $peer = !self::workflow() && $ctx?->hasRole('APPROVER');
        if ($ctx && !$admin && !$peer && $ctx->displayName() !== $approver) {
            throw new ApiException('not_your_approval', 'Bạn chỉ có thể ký duyệt ở dòng của chính mình.', 403);
        }
        $t = $this->mustFind($id);
        if ($t['type'] === 'Run') {
            throw new ApiException('no_approval_needed', 'Task Run không cần ký duyệt.', 422);
        }
        // ký luôn cần có Documents — kể cả ADMIN (ADMIN chỉ được bỏ qua bước Submit)
        if ($action === 'APPROVE' && trim((string) ($t['documents'] ?? '')) === '') {
            throw new ApiException('documents_required', 'Task chưa có Documents — chưa ký được.', 422);
        }
        if (self::workflow() && !$admin && $action === 'APPROVE' && $t['status'] !== 'PENDING_APPROVAL') {
            throw new ApiException('not_submitted', 'Task chưa được gửi duyệt.', 409);
        }
        DB::transaction(function () use ($t, $id, $approver, $action, $actor) {
            $current = collect($t['approvers'])->firstWhere('name', $approver)
                ?? throw new ApiException('not_an_approver', 'Người này không cần ký task này.', 422); // ô bôi đen

            $status = ['APPROVE' => 'APPROVED', 'RESET' => 'PENDING'][$action];
            DB::table(self::A)->where('task_id', $id)->where('approver', $approver)->update([
                'status'      => $status,
                'approved_at' => $action === 'RESET' ? null : now(),
            ]);
            $events = [[
                'type'     => ['APPROVE' => 'APPROVED', 'RESET' => 'APPROVAL_RESET'][$action],
                'approver' => $approver,
                'from'     => $current['status'],
                'to'       => $status,
            ]];
            $after = array_map(fn ($a) => $a['name'] === $approver ? ['status' => $status] + $a : $a, $t['approvers'] ?: [['name' => $approver, 'status' => $status]]);
            if (!self::allApproved($t['approvers']) && self::allApproved($after)) {
                $events[] = ['type' => 'APPROVAL_COMPLETED'];
            }
            $taskStatus = self::workflow() ? self::settle($t, $after) : $t['status']; // manual: status chỉ đổi khi sửa tay
            if ($taskStatus !== $t['status']) {
                $events[] = ['type' => 'STATUS_CHANGED', 'from' => $t['status'], 'to' => $taskStatus];
            }
            DB::table(self::T)->where('id', $id)->update(['status' => $taskStatus, 'updated_by' => $actor, 'updated_at' => now()]);
            $this->log($id, $events, $actor);
        });

        return $this->tasks->find($id);
    }

    /**
     * Worker gửi task: NOT_STARTED → PENDING_APPROVAL (hoặc COMPLETED nếu không cần ký), lưu luôn Documents
     * nhập ở ô cạnh nút Gửi (`$documents` null = giữ giá trị hiện có), Document Submission = hôm nay nếu còn trống.
     * UPDATE có điều kiện → bấm hai lần chỉ gửi một lần.
     */
    /** @param string[]|null $approverNames the Submit modal's ticked approvers (null = keep the task's) */
    public function submit(string $id, ?string $actor, ?string $documents = null, ?AuthContext $ctx = null, ?array $approverNames = null): array
    {
        if (!self::workflow()) {
            throw new ApiException('workflow_off', 'Workflow đang tắt (chế độ manual) — sửa Status trong form.', 409);
        }
        $t = $this->mustFind($id);
        self::assertOwner($t, $ctx);
        if ($t['type'] === 'Run') {
            throw new ApiException('no_submit_needed', 'Task Run không cần gửi duyệt.', 422);
        }
        if ($t['status'] !== 'NOT_STARTED') {
            throw new ApiException('already_submitted', 'Task đã được gửi.', 409);
        }
        $prevDocs = $t['documents'] ?? null;
        if ($documents !== null) {
            $t['documents'] = trim($documents) !== '' ? trim($documents) : null;
        }
        if (trim((string) ($t['documents'] ?? '')) === '') {
            throw new ApiException('documents_required', 'Cần nhập Documents trước khi gửi.', 422);
        }
        $prevApprovers = $t['approvers'];
        if ($approverNames !== null) {
            $t['approvers'] = $this->pickApprovers($t['approvers'], $approverNames, 'Doc');
        }
        $to = $t['approvers'] && !self::allApproved($t['approvers']) ? 'PENDING_APPROVAL' : 'COMPLETED';
        $date = $t['documentSubmission'] ?? \App\Support\ClientDate::today(); // the submitter's calendar day

        DB::transaction(function () use ($t, $id, $to, $date, $actor, $prevDocs, $prevApprovers) {
            $moved = DB::table(self::T)->where('id', $id)->where('status', 'NOT_STARTED')->update([
                'status' => $to, 'documents' => $t['documents'] ?? null, 'document_submission' => $date, 'updated_by' => $actor, 'updated_at' => now(),
            ]);
            if (!$moved) {
                throw new ApiException('already_submitted', 'Task đã được gửi.', 409);
            }
            if ($t['approvers'] !== $prevApprovers) {
                $this->writeApprovers($id, $t['approvers']);
            }
            $events = ($t['documents'] ?? null) !== $prevDocs ? [['type' => 'UPDATED']] : [];
            $events[] = ['type' => 'STATUS_CHANGED', 'from' => 'NOT_STARTED', 'to' => $to];
            if (empty($t['documentSubmission'])) {
                $events[] = ['type' => 'DOCUMENT_SUBMITTED', 'to' => $date];
            }
            $this->log($id, $events, $actor);
        });
        // ponytail: mail cho người duyệt sẽ gửi ở đây (sau commit, chỉ khi $to = PENDING_APPROVAL) — xem doc "Gửi mail cho người duyệt".

        return $this->tasks->find($id);
    }

    /**
     * Kéo thả một task lên/xuống trong cùng Process (Gantt). Server tự tính lại toàn bộ thứ tự theo cây
     * — FE chỉ gửi "đặt trước/sau task kia", không cần biết danh sách đầy đủ.
     */
    /**
     * Kéo một task tới trước / sau task khác. Cùng Process = chỉ đổi thứ tự (mọi WORKER / ADMIN).
     * Khác Process (kể cả khác Lines / Family) = task được CHUYỂN sang nhóm đó: đổi Family / Lines / Process
     * như một lần sửa (chỉ người sửa được task — chủ task chưa Submit / ADMIN; ghi lịch sử), rồi xếp vào chỗ thả.
     * Nhóm cũ hết task thì tự biến mất (nhóm không lưu riêng, chỉ là giá trị của task).
     */
    public function move(string $id, string $targetId, string $position, ?string $actor = null, ?AuthContext $ctx = null): array
    {
        if ($id === $targetId) {
            throw new ApiException('not_siblings', 'Không thể thả task lên chính nó.', 422);
        }
        $a = $this->mustFind($id);
        $b = $this->mustFind($targetId);
        if (self::groupKey($a) !== self::groupKey($b)) {
            // update(): permission (assertEditable), canonical spelling, history (diffEvents)
            $a = $this->update($id, ['family' => $b['family'], 'lines' => $b['lines'], 'process' => $b['process']] + $a, $actor, $ctx);
        }
        $ids = array_values(array_filter($this->tasks->hierarchyIds(), fn ($x) => $x !== $id));
        $at = array_search($targetId, $ids, true);
        array_splice($ids, $position === 'after' ? $at + 1 : $at, 0, [$id]);
        $this->reorder($ids);

        return $this->tasks->find($id);
    }

    private static function groupKey(array $t): string
    {
        return implode('|', array_map(fn ($k) => mb_strtolower((string) $t[$k]), ['family', 'lines', 'process']));
    }

    /** Import preview: bao nhiêu dòng trong file trùng task hiện có (cùng khoá merge). */
    public function countMatching(array $keys): int
    {
        $existing = [];
        foreach (DB::table(self::T)->get(['family', 'lines', 'process', 'items']) as $t) {
            $existing[self::key((array) $t)] = true;
        }

        return count(array_filter($keys, fn ($k) => isset($existing[self::key((array) $k)])));
    }

    /** Thứ tự hàng mới (danh sách id đầy đủ). Id không có trong danh sách giữ thứ tự cũ, xếp sau. */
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
            'documents'           => $i['type'] === 'Run' ? null : $opt('documents'), // Run has no document
            'must_start'          => $opt('mustStart'),
            'must_completed'      => $opt('mustCompleted'),
            'document_owner'      => $opt('documentOwner'),
            'document_submission' => $i['type'] === 'Run' ? null : $opt('documentSubmission'),
            // Run: không ngày gửi, không Documents; trạng thái chỉ "chưa xong" / COMPLETED (ô checkbox của worker)
            'status'              => $i['type'] === 'Run'
                ? (($i['status'] ?? '') === 'COMPLETED' ? 'COMPLETED' : 'NOT_STARTED')
                : (in_array($i['status'] ?? '', self::STATUSES, true) ? $i['status'] : 'NOT_STARTED'),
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
                'type'     => $a['status'] === 'APPROVED' ? 'APPROVED' : 'APPROVAL_RESET',
                'approver' => $a['name'],
                'from'     => $old['status'] ?? 'PENDING',
                'to'       => $a['status'],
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

    /** Trạng thái sau khi chữ ký đổi: chỉ Doc đã gửi mới tự chuyển PENDING_APPROVAL ⇄ COMPLETED. */
    /**
     * Gõ tay → trim + gộp khoảng trắng; trùng (không phân biệt hoa thường) với giá trị task đang dùng thì lấy
     * đúng cách viết đó ("nova " → "Nova"), để Gantt không tách thành hai nhóm.
     */
    private function canonical(string $col, string $value): string
    {
        $v = preg_replace('/\s+/u', ' ', trim($value));

        return $v === '' ? $v : (string) (DB::table(self::T)->where($col, $v)->orderBy('sort_order')->value($col) ?? $v);
    }

    /**
     * Lưu form (tạo / sửa, cả sửa trên dòng Gantt) một task Doc còn NOT_STARTED mà đã có Documents = Submit luôn:
     * → PENDING_APPROVAL (hoặc COMPLETED nếu không có người duyệt / đã ký đủ), ngày gửi = hôm nay.
     * Không cần bấm Submit riêng. Trả về [input đã cập nhật, sự kiện DOCUMENT_SUBMITTED cho create] (update: diffEvents tự ghi).
     *
     * @return array{0: array, 1: array}
     */
    private static function autoSubmit(array $input): array
    {
        if (!self::workflow() || ($input['type'] ?? 'Doc') !== 'Doc' || ($input['status'] ?? '') !== 'NOT_STARTED'
            || trim((string) ($input['documents'] ?? '')) === '') {
            return [$input, []];
        }
        $approvers = $input['approvers'] ?? [];
        $input['status'] = $approvers && !self::allApproved($approvers) ? 'PENDING_APPROVAL' : 'COMPLETED';
        $events = [];
        if (empty($input['documentSubmission'])) {
            $input['documentSubmission'] = \App\Support\ClientDate::today(); // the submitter's calendar day
            $events[] = ['type' => 'DOCUMENT_SUBMITTED', 'to' => $input['documentSubmission']];
        }
        // ponytail: mail cho người duyệt (như submit()) sẽ gửi ở đây khi làm phần mail.

        return [$input, $events];
    }

    /** config('api.workflow') — false = chế độ manual đang thử nghiệm. */
    private static function workflow(): bool
    {
        return (bool) config('api.workflow');
    }

    private static function settle(array $task, array $approvers): string
    {
        $status = $task['status'];
        if (($task['type'] ?? 'Doc') !== 'Doc' || !$approvers || !in_array($status, ['PENDING_APPROVAL', 'COMPLETED'], true)) {
            return $status;
        }

        return self::allApproved($approvers) ? 'COMPLETED' : 'PENDING_APPROVAL';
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
