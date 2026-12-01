<?php

namespace App\Repositories;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Đọc validation task kèm approver + lịch sử, trả đúng shape `ValidationTask` của FE
 * (camelCase) để FE không phải map lại. Mọi tìm kiếm / lọc / sắp xếp / phân trang / dựng cây Gantt ở đây.
 */
class TaskRepository
{
    public const TABLE = 'validation_tasks';
    public const APPROVALS = 'task_approvals';
    public const HISTORY = 'task_history';

    /** Tổng hợp phê duyệt của task từ các dòng task_approvals. */
    private const SUMMARY_SQL = "CASE WHEN COALESCE(a.a_total,0) > 0 AND a.a_ok = a.a_total THEN 'APPROVED'"
        . " WHEN COALESCE(a.a_ok,0) > 0 THEN 'IN_REVIEW' ELSE 'NONE' END";

    /** filter key (FE) → cột của subquery `x` */
    private const LIST_FILTERS = [
        'family'   => 'family',
        'lines'    => 'lines',
        'process'  => 'process',
        'items'    => 'items',
        'type'     => 'type',
        'owner'    => 'document_owner',
        'status'   => 'status',
        'approval' => 'approval_summary',
    ];
    private const DATE_COLUMNS = ['mustStart' => 'must_start', 'mustCompleted' => 'must_completed', 'documentSubmission' => 'document_submission'];
    /** sort key (FE column id) → cột; allowlist, không bao giờ đưa thẳng input vào ORDER BY */
    private const SORTS = [
        'family' => 'family', 'lines' => 'lines', 'process' => 'process', 'items' => 'items', 'type' => 'type',
        'documents' => 'documents', 'mustStart' => 'must_start', 'mustCompleted' => 'must_completed',
        'documentOwner' => 'document_owner', 'documentSubmission' => 'document_submission', 'status' => 'status',
    ];
    public const APPROVER_SORT_PREFIX = 'appr:';

    /** @return array<int,array<string,mixed>> theo sort_order */
    public function all(): array
    {
        return $this->query();
    }

    /**
     * Tìm kiếm + lọc + sắp xếp (+ phân trang) ở server.
     *
     * @param array{q?:string,family?:string[],lines?:string[],process?:string[],items?:string[],type?:string[],owner?:string[],
     *              status?:string[],approval?:string[],from?:string,to?:string,dates?:array<string,array{from?:string,to?:string}>} $f
     */
    public function query(array $f = [], ?string $sortBy = null, string $sortDir = 'asc', ?int $offset = null, ?int $limit = null): array
    {
        $q = $this->filtered($f);
        $this->applySort($q, $sortBy, $sortDir);
        if ($limit !== null) {
            $q->offset(max(0, (int) $offset))->limit($limit);
        }

        return $this->hydrate($q->get()->all());
    }

    public function count(array $f = []): int
    {
        return $this->filtered($f)->count();
    }

    public function countAll(): int
    {
        return DB::table(self::TABLE)->count();
    }

    public function find(string $id): ?array
    {
        $row = DB::query()->fromSub($this->base(), 'x')->where('x.id', $id)->first();

        return $row ? $this->hydrate([$row])[0] : null;
    }

    public function exists(string $id): bool
    {
        return DB::table(self::TABLE)->where('id', $id)->exists();
    }

    public function maxSortOrder(): int
    {
        return (int) DB::table(self::TABLE)->max('sort_order');
    }

    /**
     * Gantt: một đoạn task theo thứ tự cây, đã dựng sẵn thành dòng hiển thị (dòng nhóm + dòng task) kèm số liệu
     * đầy đủ của từng nhóm và khoảng timeline — FE chỉ việc vẽ.
     *
     * @return array{items:array,loaded:int,total:int,offset:int,range:array{start:string,days:int}}
     */
    public function gantt(array $f, int $offset, int $limit, bool $flat = false): array
    {
        if ($flat) {
            // list view: newest first, no group headers
            $rows = $this->filtered($f)->orderByDesc('x.created_at')->orderByDesc('x.id')
                ->offset($offset)->limit($limit)->get()->all();
            $prev = null;
        } else {
            // one extra row before the chunk tells which group headers were already sent with the previous chunk
            $from = max(0, $offset - 1);
            $rows = DB::query()->fromSub($this->hierarchyOrdered($this->filtered($f)), 'h')
                ->offset($from)->limit($limit + ($offset - $from))->get()->all();
            $prev = $offset > 0 ? array_shift($rows) : null;
        }

        // nhóm: đếm + khoảng ngày trên TOÀN BỘ tập đã lọc (không chỉ đoạn đang tải)
        $groups = [];
        $agg = DB::query()->fromSub($this->filtered($f), 'g')
            ->select('family', 'lines', 'process')
            ->selectRaw('COUNT(*) AS n, MIN(COALESCE(must_start, must_completed)) AS s, MAX(COALESCE(must_completed, must_start)) AS e')
            ->groupBy('family', 'lines', 'process')->get();
        $total = 0;
        foreach ($agg as $g) {
            $total += (int) $g->n;
            $key = '';
            foreach ([$g->family, $g->lines, $g->process] as $part) {
                $key .= "\u{1}" . $part;
                $cur = $groups[$key] ?? ['count' => 0, 'start' => null, 'end' => null];
                $cur['count'] += (int) $g->n;
                if ($g->s && (!$cur['start'] || $g->s < $cur['start'])) $cur['start'] = $g->s;
                if ($g->e && (!$cur['end'] || $g->e > $cur['end'])) $cur['end'] = $g->e;
                $groups[$key] = $cur;
            }
        }

        // display rows: a group header wherever Family / Lines / Process changes, then the task (DFS order)
        $items = [];
        $last = $prev ? [$prev->family, $prev->lines, $prev->process] : [null, null, null];
        foreach ($this->hydrate($rows) as $task) {
            if ($flat) {
                $items[] = ['kind' => 'task', 'parentKey' => '', 'task' => $task];
                continue;
            }
            $path = [$task['family'], $task['lines'], $task['process']];
            $key = '';
            $changed = false;
            foreach ($path as $level => $label) {
                $key .= "\u{1}" . $label;
                $changed = $changed || $label !== $last[$level];
                if ($changed) {
                    $g = $groups[$key] ?? ['count' => 0, 'start' => null, 'end' => null];
                    $items[] = ['kind' => 'group', 'key' => $key, 'level' => $level, 'label' => $label] + $g;
                }
            }
            $items[] = ['kind' => 'task', 'parentKey' => $key, 'task' => $task];
            $last = $path;
        }

        $r = DB::table(self::TABLE)
            ->selectRaw('LEAST(COALESCE(MIN(must_start), MIN(must_completed)), COALESCE(MIN(must_completed), MIN(must_start))) AS mn')
            ->selectRaw('GREATEST(COALESCE(MAX(must_completed), MAX(must_start)), COALESCE(MAX(must_start), MAX(must_completed))) AS mx')
            ->first();
        // important dates (red lines) are shared, unfiltered — and the timeline stretches to show them
        // (task marks — taskId set — are drawn on their task's row only)
        $marks = DB::table('gantt_marks')->orderBy('date')->orderBy('id')->get(['id', 'task_id', 'date', 'label'])
            ->map([\App\Http\Controllers\MarkController::class, 'row'])->all();
        $dates = array_column($marks, 'date');
        $lo = array_filter([$r?->mn, $dates[0] ?? null]); // min([]) throws → guard the empty case
        $hi = array_filter([$r?->mx, $dates ? end($dates) : null]);
        $mn = $lo ? min($lo) : null;
        $mx = $hi ? max($hi) : null;

        return [
            'items'  => $items,
            'loaded' => count($rows), // tasks in this chunk
            'total'  => $total,
            'offset' => $offset,
            'range'  => self::timelineRange($mn, $mx),
            'marks'  => $marks,
        ];
    }

    /**
     * Timeline span: from the Monday before the start of the month of (earliest date − 7 days) to the end of the
     * month of (latest date + 21 days); today is always inside.
     *
     * @return array{start:string,days:int}
     */
    public static function timelineRange(?string $min, ?string $max): array
    {
        $today = \App\Support\ClientDate::today(); // the viewer's today (timeline padding around it)
        $lo = Carbon::parse($min && $min < $today ? $min : $today)->subDays(7)->startOfMonth()->startOfWeek(Carbon::MONDAY);
        $hi = Carbon::parse($max && $max > $today ? $max : $today)->addDays(21)->endOfMonth()->startOfDay();

        return ['start' => $lo->toDateString(), 'days' => (int) $lo->diffInDays($hi) + 1];
    }

    /**
     * Lựa chọn cho một ô chọn: giá trị + số task đang dùng; `q` tìm ở server.
     * items lấy từ danh mục (giá trị chưa dùng cũng hiện); family / lines / process = giá trị task đang dùng
     * (nhập tay); owner = user đang hoạt động,
     * status / approval / type = danh sách cố định (FE chỉ dịch nhãn).
     *
     * @return array<int,array{value:string,count:int,type?:string}>
     */
    public function options(string $field, string $q, int $limit): array
    {
        $like = '%' . addcslashes(trim($q), '%_\\') . '%';
        $col = ['family' => 'family', 'lines' => 'lines', 'process' => 'process', 'items' => 'items', 'owner' => 'document_owner', 'type' => 'type'][$field] ?? null;

        if ($field === 'status' || $field === 'approval') {
            $alias = $field === 'status' ? 'status' : 'approval_summary';
            $counts = DB::query()->fromSub($this->base(), 'x')->where('x.type', 'Doc')->select($alias)->selectRaw('COUNT(*) AS n')->groupBy($alias)->pluck('n', $alias);
            $all = $field === 'status'
                ? \App\Services\Task\TaskService::STATUSES
                : ['NONE', 'IN_REVIEW', 'APPROVED'];

            return array_map(fn ($v) => ['value' => $v, 'count' => (int) ($counts[$v] ?? 0)], $all);
        }
        if ($col === null) {
            return [];
        }
        $counts = DB::table(self::TABLE)->select($col)->selectRaw('COUNT(*) AS n')->groupBy($col)->pluck('n', $col)
            ->mapWithKeys(fn ($n, $v) => [mb_strtolower((string) $v) => (int) $n]);
        $count = fn (string $v) => $counts[mb_strtolower($v)] ?? 0;

        if ($field === 'type') {
            return array_map(fn ($v) => ['value' => $v, 'count' => $count($v)], ['Doc', 'Run']);
        }
        if ($field === 'owner') {
            $names = DB::table('users')->where('active', true)->when(trim($q) !== '', fn ($x) => $x->where('name', 'like', $like))
                ->orderBy('name')->limit($limit)->pluck('name');

            return $names->map(fn ($n) => ['value' => $n, 'count' => $count($n)])->all();
        }
        if ($field !== 'items') {
            // Family / Lines / Process = free text: the choices are what tasks use, in Gantt order (first appearance)
            return DB::table(self::TABLE)->where($col, '<>', '')->whereNotNull($col)
                ->when(trim($q) !== '', fn ($x) => $x->where($col, 'like', $like))
                ->select($col)->selectRaw('MIN(sort_order) AS o')->groupBy($col)->orderBy('o')->limit($limit)->pluck($col)
                ->map(fn ($v) => ['value' => $v, 'count' => $count($v)])->all();
        }

        return DB::table('master_values')->where('kind', 'items')
            ->when(trim($q) !== '', fn ($x) => $x->where('value', 'like', $like))
            ->orderBy('sort_order')->orderBy('id')->limit($limit)->get()
            ->map(fn ($r) => array_filter(['value' => $r->value, 'count' => $count($r->value), 'type' => $field === 'items' ? ($r->task_type ?? 'Doc') : null], fn ($v) => $v !== null))
            ->all();
    }

    /** Thứ tự cây của mọi task (không lọc) — dùng khi kéo thả đổi chỗ. */
    public function hierarchyIds(): array
    {
        return DB::query()->fromSub($this->hierarchyOrdered($this->filtered([])), 'h')->pluck('id')->all();
    }

    /** Sắp theo cây: nhóm theo sort_order nhỏ nhất của nhóm (window function), rồi tới task. */
    private function hierarchyOrdered($filtered)
    {
        return DB::query()->fromSub($filtered, 'y')
            ->select('y.*')
            ->selectRaw('MIN(y.sort_order) OVER (PARTITION BY y.family) AS o1')
            ->selectRaw('MIN(y.sort_order) OVER (PARTITION BY y.family, y.lines) AS o2')
            ->selectRaw('MIN(y.sort_order) OVER (PARTITION BY y.family, y.lines, y.process) AS o3')
            ->orderBy('o1')->orderBy('y.family')->orderBy('o2')->orderBy('y.lines')->orderBy('o3')->orderBy('y.process')
            ->orderBy('y.sort_order')->orderBy('y.created_at');
    }

    /** base + mọi điều kiện lọc / tìm kiếm (chưa sắp xếp). */
    private function filtered(array $f)
    {
        $q = DB::query()->fromSub($this->base(), 'x');

        foreach (self::LIST_FILTERS as $key => $col) {
            $vals = array_values(array_filter((array) ($f[$key] ?? []), fn ($v) => is_string($v) && $v !== ''));
            if ($vals) {
                $q->whereIn("x.{$col}", $vals);
            }
        }
        // Run không có trạng thái / phê duyệt → lọc theo hai thứ này chỉ ra task Doc
        if (array_filter((array) ($f['status'] ?? [])) || array_filter((array) ($f['approval'] ?? []))) {
            $q->where('x.type', 'Doc');
        }

        $term = trim((string) ($f['q'] ?? ''));
        if ($term !== '') {
            $like = '%' . addcslashes($term, '%_\\') . '%';
            $q->where(function ($w) use ($like) {
                foreach (['family', 'lines', 'process', 'items', 'type', 'documents', 'document_owner'] as $c) {
                    $w->orWhere("x.{$c}", 'like', $like);
                }
                $w->orWhereExists(fn ($e) => $e->from(self::APPROVALS)->whereColumn('task_id', 'x.id')->where('approver', 'like', $like));
            });
        }

        // khoảng ngày theo từng cột (header bảng): thiếu ngày thì không khớp
        foreach (self::DATE_COLUMNS as $key => $col) {
            $from = self::date($f['dates'][$key]['from'] ?? null);
            $to = self::date($f['dates'][$key]['to'] ?? null);
            if ($from) $q->where("x.{$col}", '>=', $from);
            if ($to) $q->where("x.{$col}", '<=', $to);
        }

        // khoảng ngày kế hoạch (Dashboard / Gantt): khoảng Must Start–Must Completed giao với khoảng chọn
        $from = self::date($f['from'] ?? null);
        $to = self::date($f['to'] ?? null);
        if ($from || $to) {
            $q->whereRaw('COALESCE(x.must_start, x.must_completed) IS NOT NULL');
            if ($to) $q->whereRaw('COALESCE(x.must_start, x.must_completed) <= ?', [$to]);
            if ($from) $q->whereRaw('COALESCE(x.must_completed, x.must_start) >= ?', [$from]);
        }

        return $q;
    }

    private function applySort($q, ?string $sortBy, string $sortDir): void
    {
        $dir = strtolower($sortDir) === 'desc' ? 'desc' : 'asc';
        if ($sortBy !== null && isset(self::SORTS[$sortBy])) {
            $col = 'x.' . self::SORTS[$sortBy];
            $q->orderByRaw("{$col} IS NULL")->orderBy($col, $dir); // trống luôn xếp cuối
        } elseif ($sortBy !== null && str_starts_with($sortBy, self::APPROVER_SORT_PREFIX)) {
            $q->orderByRaw(
                "COALESCE((SELECT CASE status WHEN 'APPROVED' THEN 1 ELSE 0 END"
                . ' FROM ' . self::APPROVALS . " WHERE task_id = x.id AND approver = ?), 0) {$dir}",
                [substr($sortBy, strlen(self::APPROVER_SORT_PREFIX))]
            );
        }
        $q->orderBy('x.sort_order')->orderBy('x.created_at');
    }

    /** validation_tasks + tổng hợp / tiến độ phê duyệt (tính trong SQL). */
    private function base()
    {
        $agg = DB::table(self::APPROVALS)
            ->select('task_id')
            ->selectRaw('COUNT(*) AS a_total')
            ->selectRaw("SUM(status = 'APPROVED') AS a_ok")
            ->groupBy('task_id');

        return DB::table(self::TABLE . ' as t')
            ->leftJoinSub($agg, 'a', 'a.task_id', '=', 't.id')
            ->select('t.*')
            ->selectRaw(self::SUMMARY_SQL . ' AS approval_summary')
            ->selectRaw('COALESCE(a.a_total, 0) AS a_total, COALESCE(a.a_ok, 0) AS a_ok');
    }

    private static function date(mixed $v): ?string
    {
        return is_string($v) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : null;
    }

    /** @param array<int,object> $rows */
    private function hydrate(array $rows): array
    {
        if (!$rows) {
            return [];
        }
        $ids = array_column($rows, 'id');

        $approvals = [];
        foreach (DB::table(self::APPROVALS)->whereIn('task_id', $ids)->orderBy('position')->get() as $a) {
            $approvals[$a->task_id][] = array_filter([
                'name'       => $a->approver,
                'status'     => $a->status,
                'approvedAt' => self::iso($a->approved_at),
            ], fn ($v) => $v !== null);
        }

        $history = [];
        $hist = DB::table(self::HISTORY)->whereIn('task_id', $ids)->orderByDesc('created_at')->get();
        $names = DB::table('users')->whereIn('id', $hist->pluck('actor')->filter()->unique()->all())->pluck('name', 'id');
        foreach ($hist as $h) {
            $history[$h->task_id][] = array_filter([
                'id'        => $h->id,
                'at'        => self::iso($h->created_at),
                'type'      => $h->type,
                'approver'  => $h->approver,
                'comment'   => $h->comment,
                'from'      => $h->from_value,
                'to'        => $h->to_value,
                'actor'     => $h->actor,
                'actorName' => $h->actor !== null ? ($names[$h->actor] ?? null) : null,
            ], fn ($v) => $v !== null);
        }

        return array_map(fn (object $r) => array_filter([
            'id'                 => $r->id,
            'family'             => $r->family,
            'lines'              => $r->lines,
            'process'            => $r->process,
            'items'              => $r->items,
            'type'               => $r->type,
            'documents'          => $r->documents,
            'mustStart'          => $r->must_start,
            'mustCompleted'      => $r->must_completed,
            'documentOwner'      => $r->document_owner,
            'documentSubmission' => $r->document_submission,
            'approvers'          => $approvals[$r->id] ?? [],
            'status'             => $r->status,
            'approvalSummary'    => $r->approval_summary ?? null,
            'approvalProgress'   => isset($r->a_total) ? [
                'total'       => (int) $r->a_total,
                'approved'    => (int) $r->a_ok,
            ] : null,
            'history'            => $history[$r->id] ?? [],
            // stdClass giữ `{}` khi encode lại — FE đọc source.cells như object
            'source'             => $r->source !== null ? json_decode($r->source) : null,
            'createdAt'          => self::iso($r->created_at),
            'updatedAt'          => self::iso($r->updated_at),
        ], fn ($v) => $v !== null), $rows);
    }

    public static function iso(?string $dt): ?string
    {
        return $dt === null ? null : Carbon::parse($dt, config('app.timezone'))->toIso8601String();
    }
}
