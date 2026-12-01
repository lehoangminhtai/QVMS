<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Http\Traits\GuardsWriteEndpoints;
use App\Http\Traits\ResolvesActor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Ngày quan trọng trên Gantt (vạch đỏ, "Critical"). Routing: `?c=Mark&m=<method>`.
 * Vạch vẽ theo danh sách đi kèm Task@gantt; `index` = danh sách có tìm kiếm cho modal Critical.
 * `task_id` NULL = mốc chung (vạch cả Gantt); có task_id = mốc của task đó (vạch chỉ trên dòng của nó).
 */
class MarkController extends Controller
{
    use GuardsWriteEndpoints;
    use ResolvesActor;

    /**
     * Mọi mốc (chung + của từng task, kèm tên task, người tạo, lúc tạo), xếp theo ngày, phân trang `?offset=&limit=`.
     * `?q=` — tìm theo ghi chú, tên task hoặc ngày (gõ "2026/12" hay "2026-12" đều được).
     * @return {rows, total}
     */
    public function index(Request $request): JsonResponse
    {
        $v = $request->validate([
            'q'      => ['nullable', 'string', 'max:100'],
            'offset' => ['nullable', 'integer', 'min:0'],
            'limit'  => ['nullable', 'integer', 'min:1', 'max:500'],
        ]);
        $q = trim((string) ($v['q'] ?? ''));
        $like = '%' . addcslashes($q, '%_\\') . '%';
        $base = DB::table('gantt_marks as m')
            ->leftJoin('validation_tasks as t', 't.id', '=', 'm.task_id')
            ->leftJoin('users as u', 'u.id', '=', 'm.created_by')
            ->when($q !== '', fn ($x) => $x->where(fn ($w) => $w->where('m.label', 'like', $like)
                ->orWhere('t.items', 'like', $like)
                ->orWhereRaw("DATE_FORMAT(m.`date`, '%Y/%m/%d') LIKE ?", [$like])
                ->orWhereRaw("DATE_FORMAT(m.`date`, '%Y-%m-%d') LIKE ?", [$like])));
        $total = (clone $base)->count();
        $rows = $base->orderBy('m.date')->orderBy('m.id')
            ->offset((int) ($v['offset'] ?? 0))->limit((int) ($v['limit'] ?? 30))
            ->get(['m.id', 'm.task_id', 'm.date', 'm.label', 't.items as task_items', 'u.name as creator', 'm.created_at'])
            ->map(fn ($m) => self::row($m) + [
                'taskItems' => $m->task_items,
                'createdBy' => $m->creator,
                'createdAt' => \App\Repositories\TaskRepository::iso($m->created_at),
            ]);

        return response()->json(['success' => true, 'data' => ['rows' => $rows, 'total' => $total]]);
    }

    /** Body: {date: Y-m-d, label?, taskId?} — 409 `mark_duplicate` khi ngày đó đã được đánh dấu (cùng phạm vi). */
    public function store(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $this->payload($request);
        $taskId = $request->validate(['taskId' => ['nullable', 'string', 'exists:validation_tasks,id']])['taskId'] ?? null;
        $this->assertFreeDate($v['date'], $taskId);
        $id = DB::table('gantt_marks')->insertGetId([
            'task_id'    => $taskId,
            'date'       => $v['date'],
            'label'      => $v['label'],
            'created_by' => $this->writeActor($request)['id'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    /** Body: {id, date, label?} — 409 `mark_duplicate` khi trùng ngày của mốc khác (cùng phạm vi). Phạm vi (task) không đổi. */
    public function update(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $id = (int) $request->validate(['id' => ['required', 'integer']])['id'];
        $v = $this->payload($request);
        $mark = DB::table('gantt_marks')->where('id', $id)->first(['task_id']);
        if (!$mark) {
            throw new ApiException('not_found', 'Không tìm thấy ngày đã đánh dấu.', 404);
        }
        $this->assertFreeDate($v['date'], $mark->task_id, $id);
        DB::table('gantt_marks')->where('id', $id)->update($v + ['updated_at' => now()]);

        return response()->json(['success' => true, 'data' => ['id' => $id]]);
    }

    /** Body: {id} */
    public function destroy(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate(['id' => ['required', 'integer']]);

        return response()->json(['success' => true, 'data' => ['deleted' => DB::table('gantt_marks')->where('id', $v['id'])->delete()]]);
    }

    /** API shape of one row (also used by Task@gantt). */
    public static function row(object $m): array
    {
        return ['id' => (int) $m->id, 'taskId' => $m->task_id, 'date' => $m->date, 'label' => $m->label];
    }

    /** @return array{date:string,label:?string} */
    private function payload(Request $request): array
    {
        $v = $request->validate([
            'date'  => ['required', 'date_format:Y-m-d'],
            'label' => ['nullable', 'string', 'max:100'],
        ]);
        $label = trim((string) ($v['label'] ?? ''));

        return ['date' => $v['date'], 'label' => $label !== '' ? $label : null];
    }

    private function scope(?string $taskId)
    {
        $q = DB::table('gantt_marks');

        return $taskId ? $q->where('task_id', $taskId) : $q->whereNull('task_id');
    }

    /** Một ngày chỉ một mốc trong cùng phạm vi (DB unique theo task; mốc chung chỉ kiểm tra ở đây). */
    private function assertFreeDate(string $date, ?string $taskId, ?int $exceptId = null): void
    {
        if ($this->scope($taskId)->where('date', $date)->when($exceptId, fn ($q) => $q->where('id', '<>', $exceptId))->exists()) {
            throw new ApiException('mark_duplicate', 'Ngày này đã được đánh dấu Critical.', 409);
        }
    }
}
