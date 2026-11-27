<?php

namespace App\Http\Controllers;

use App\Auth\AuthContext;
use App\Http\Requests\Task\TaskPayloadRequest;
use App\Http\Traits\GuardsWriteEndpoints;
use App\Http\Traits\ResolvesActor;
use App\Repositories\TaskRepository;
use App\Services\Task\TaskService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Validation task. Routing: `?c=Task&m=<method>`; mọi endpoint ghi chỉ nhận POST. */
class TaskController extends Controller
{
    use GuardsWriteEndpoints;
    use ResolvesActor;

    public function __construct(
        private TaskRepository $tasks,
        private TaskService $service,
    ) {}

    /** Toàn bộ task theo sort_order, kèm approver + lịch sử (FE lọc/sắp xếp tại chỗ). */
    public function index(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->tasks->all()]);
    }

    public function store(TaskPayloadRequest $request): JsonResponse
    {
        $this->requireWriteMethod($request);

        return response()->json(['success' => true, 'data' => $this->service->create($request->validated(), $this->actorId($request), $this->ctx($request))], 201);
    }

    /** `?id=` */
    public function update(TaskPayloadRequest $request): JsonResponse
    {
        $this->requireWriteMethod($request);

        return response()->json(['success' => true, 'data' => $this->service->update($this->id($request), $request->validated(), $this->actorId($request), $this->ctx($request))]);
    }

    /** Kéo/giãn thanh Gantt. Body: {id, mustStart, mustCompleted} */
    public function updateDates(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate([
            'mustStart'     => ['required', 'date_format:Y-m-d'],
            'mustCompleted' => ['required', 'date_format:Y-m-d', 'after_or_equal:mustStart'],
        ]);

        return response()->json(['success' => true, 'data' => $this->service->updateDates($this->id($request), $v['mustStart'], $v['mustCompleted'], $this->actorId($request))]);
    }

    /** Body: {ids: string[]} */
    public function destroy(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate(['ids' => ['required', 'array', 'min:1'], 'ids.*' => ['string', 'size:36']]);

        return response()->json(['success' => true, 'data' => ['deleted' => $this->service->destroy($v['ids'])]]);
    }

    /** Body: {id, approver, action: APPROVE|REJECT|COMMENT|RESET, comment?} — mô phỏng, chưa có đăng nhập. */
    public function approval(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate([
            'approver' => ['required', 'string', 'max:50'],
            'action'   => ['required', Rule::in(['APPROVE', 'REJECT', 'COMMENT', 'RESET'])],
            'comment'  => ['nullable', 'string', 'max:1000'],
        ]);

        return response()->json(['success' => true, 'data' => $this->service->approval(
            $this->id($request), $v['approver'], $v['action'], $v['comment'] ?? null, $this->actorId($request), $this->ctx($request)
        )]);
    }

    /** Thứ tự hàng mới. Body: {ids: string[]} theo thứ tự hiển thị. */
    public function reorder(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate(['ids' => ['required', 'array'], 'ids.*' => ['string', 'size:36']]);
        $this->service->reorder($v['ids']);

        return response()->json(['success' => true]);
    }

    /** Dữ liệu FE đã parse + preview từ Excel. Body: {mode: merge|replace, tasks[], itemTypes[], approverNames[]} */
    public function import(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate([
            'mode'             => ['required', Rule::in(['merge', 'replace'])],
            'tasks'            => ['required', 'array', 'min:1'],
            'tasks.*.family'   => ['required', 'string', 'max:50'],
            'tasks.*.lines'    => ['required', 'string', 'max:100'],
            'tasks.*.process'  => ['required', 'string', 'max:50'],
            'tasks.*.items'    => ['required', 'string', 'max:100'],
            'tasks.*.type'     => ['required', Rule::in(['Doc', 'Run'])],
            'itemTypes'        => ['array'],
            'itemTypes.*.name' => ['required', 'string', 'max:100'],
            'itemTypes.*.type' => ['required', Rule::in(['Doc', 'Run'])],
            'approverNames'    => ['array'],
            'approverNames.*'  => ['string', 'max:50'],
        ]);

        // validated() chỉ giữ field có rule — lấy nguyên task (source, history, approvers) từ input
        $result = $this->service->import(
            $request->input('tasks'), $v['mode'], $v['itemTypes'] ?? [], $v['approverNames'] ?? [], $this->actorId($request)
        );

        return response()->json(['success' => true, 'data' => $result]);
    }

    /** Khôi phục dữ liệu gốc của workbook. Body: {confirm: "RESET"} */
    public function reset(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $this->requireConfirmation($request, 'RESET');
        $this->service->reset($this->actorId($request));

        return response()->json(['success' => true]);
    }

    private function id(Request $request): string
    {
        return (string) $request->input('id', '');
    }

    private function ctx(Request $request): ?AuthContext
    {
        $c = $request->attributes->get('auth_context');

        return $c instanceof AuthContext ? $c : null;
    }

    private function actorId(Request $request): ?string
    {
        return $this->writeActor($request)['id'];
    }
}
