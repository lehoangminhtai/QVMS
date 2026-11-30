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
 */
class MarkController extends Controller
{
    use GuardsWriteEndpoints;
    use ResolvesActor;

    /** `?q=` — tìm theo ghi chú hoặc ngày (gõ "2026/12" hay "2026-12" đều được); xếp theo ngày. */
    public function index(Request $request): JsonResponse
    {
        $v = $request->validate(['q' => ['nullable', 'string', 'max:100']]);
        $q = trim((string) ($v['q'] ?? ''));
        $like = '%' . addcslashes($q, '%_\\') . '%';
        $rows = DB::table('gantt_marks')
            ->when($q !== '', fn ($x) => $x->where(fn ($w) => $w->where('label', 'like', $like)
                ->orWhereRaw("DATE_FORMAT(`date`, '%Y/%m/%d') LIKE ?", [$like])
                ->orWhereRaw("DATE_FORMAT(`date`, '%Y-%m-%d') LIKE ?", [$like])))
            ->orderBy('date')->orderBy('id')->limit(500)->get(['id', 'date', 'label'])
            ->map(fn ($m) => ['id' => (int) $m->id, 'date' => $m->date, 'label' => $m->label]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    /** Body: {date: Y-m-d, label?} — 409 `mark_duplicate` khi ngày đó đã được đánh dấu. */
    public function store(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $this->payload($request);
        $this->assertFreeDate($v['date']);
        $id = DB::table('gantt_marks')->insertGetId([
            'date'       => $v['date'],
            'label'      => $v['label'],
            'created_by' => $this->writeActor($request)['id'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    /** Body: {id, date, label?} — 409 `mark_duplicate` khi trùng ngày của mốc khác. */
    public function update(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $id = (int) $request->validate(['id' => ['required', 'integer']])['id'];
        $v = $this->payload($request);
        $this->assertFreeDate($v['date'], $id);
        $n = DB::table('gantt_marks')->where('id', $id)->update($v + ['updated_at' => now()]);
        if (!$n && !DB::table('gantt_marks')->where('id', $id)->exists()) {
            throw new ApiException('not_found', 'Không tìm thấy ngày đã đánh dấu.', 404);
        }

        return response()->json(['success' => true, 'data' => ['id' => $id]]);
    }

    /** Body: {id} */
    public function destroy(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate(['id' => ['required', 'integer']]);

        return response()->json(['success' => true, 'data' => ['deleted' => DB::table('gantt_marks')->where('id', $v['id'])->delete()]]);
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

    /** Một ngày chỉ một mốc (DB có unique; kiểm tra trước để trả lỗi dễ hiểu). */
    private function assertFreeDate(string $date, ?int $exceptId = null): void
    {
        if (DB::table('gantt_marks')->where('date', $date)->when($exceptId, fn ($q) => $q->where('id', '<>', $exceptId))->exists()) {
            throw new ApiException('mark_duplicate', 'Ngày này đã được đánh dấu Critical.', 409);
        }
    }
}
