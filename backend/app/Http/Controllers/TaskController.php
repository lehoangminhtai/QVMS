<?php

namespace App\Http\Controllers;

use App\Auth\AuthContext;
use App\Http\Requests\Task\TaskPayloadRequest;
use App\Http\Traits\GuardsWriteEndpoints;
use App\Http\Traits\ResolvesActor;
use App\Repositories\TaskRepository;
use App\Services\Task\DashboardService;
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

    /**
     * Task kèm approver + lịch sử, tìm kiếm / lọc / sắp xếp ở server. Query (đều tuỳ chọn):
     * `q`, `family[]`, `lines[]`, `process[]`, `items[]`, `type[]`, `owner[]`, `status[]` (NOT_STARTED|PENDING_APPROVAL|COMPLETED),
     * `approval[]` (NONE|IN_REVIEW|APPROVED), `from`/`to` (khoảng kế hoạch giao nhau),
     * `dates[mustStart|mustCompleted|documentSubmission][from|to]`, `sortBy`, `sortDir`.
     */
    public function index(Request $request): JsonResponse
    {
        $f = $this->filters($request);
        $all = $request->boolean('all'); // export: every matching row in one go
        $size = max(1, min(500, (int) $request->query('pageSize', 25)));
        $page = max(1, (int) $request->query('page', 1));

        return response()->json(['success' => true, 'data' => [
            'rows'     => $this->tasks->query(
                $f,
                $request->query('sortBy') !== null ? (string) $request->query('sortBy') : null,
                (string) $request->query('sortDir', 'asc'),
                $all ? null : ($page - 1) * $size,
                $all ? null : $size,
            ),
            'total'    => $this->tasks->count($f),
            'totalAll' => $this->tasks->countAll(),
            // approver columns of the table (active APPROVER users, in column order)
            'approverColumns' => app(\App\Services\Auth\UserService::class)->approverNames(),
            'page'     => $page,
            'pageSize' => $size,
        ]]);
    }

    /** `?field=family|lines|process|items|owner|status|approval|type&q=` — lựa chọn cho ô chọn (lọc ở server). */
    public function options(Request $request): JsonResponse
    {
        $v = $request->validate([
            'field' => ['required', Rule::in(['family', 'lines', 'process', 'items', 'owner', 'status', 'approval', 'type'])],
            'q'     => ['nullable', 'string', 'max:100'],
        ]);

        return response()->json(['success' => true, 'data' => $this->tasks->options($v['field'], (string) ($v['q'] ?? ''), 200)]);
    }

    /** `?id=` — một task (mở chi tiết từ link / tải lại sau khi sửa). */
    public function show(Request $request): JsonResponse
    {
        $task = $this->tasks->find((string) $request->query('id', ''));

        return $task
            ? response()->json(['success' => true, 'data' => $task])
            : response()->json(['success' => false, 'code' => 'not_found', 'message' => 'Không tìm thấy task.'], 404);
    }

    /** Gantt: một đoạn (`offset`, `limit` ≤ 500) theo thứ tự cây + số liệu nhóm + khoảng ngày. Cùng tham số lọc như index. */
    public function gantt(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->tasks->gantt(
            $this->filters($request),
            max(0, (int) $request->query('offset', 0)),
            max(1, min(500, (int) $request->query('limit', 100))),
            $request->boolean('flat'),
        ) + ['approverColumns' => app(\App\Services\Auth\UserService::class)->approverNames()]]);
    }

    /** Body: {id, targetId, position: before|after} — đổi chỗ; khác Process thì chuyển task sang Process đó. */
    public function move(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate([
            'id'       => ['required', 'string', 'size:36'],
            'targetId' => ['required', 'string', 'size:36', 'different:id'],
            'position' => ['required', Rule::in(['before', 'after'])],
        ]);
        // another Process → the task moves into it (Family / Lines / Process change: edit permission)
        return response()->json(['success' => true, 'data' => $this->service->move($v['id'], $v['targetId'], $v['position'], $this->actorId($request), $this->ctx($request))]);
    }

    /** Body: {keys: [{family, lines, process, items}]} → số dòng trùng task hiện có (preview import). */
    public function importCheck(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate(['keys' => ['present', 'array'], 'keys.*' => ['array']]);

        return response()->json(['success' => true, 'data' => ['matching' => $this->service->countMatching($v['keys'])]]);
    }

    /** Số liệu Dashboard trên tập đã lọc (cùng tham số lọc như index). */
    public function dashboard(Request $request, DashboardService $dashboard): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $dashboard->build($this->filters($request))]);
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
            'mustCompleted' => ['required', 'date_format:Y-m-d', 'after_or_equal:mustStart'], // same day = a one-day task
        ]);

        return response()->json(['success' => true, 'data' => $this->service->updateDates($this->id($request), $v['mustStart'], $v['mustCompleted'], $this->actorId($request), $this->ctx($request))]);
    }

    /** Body: {ids: string[]} */
    public function destroy(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate(['ids' => ['required', 'array', 'min:1'], 'ids.*' => ['string', 'size:36']]);

        return response()->json(['success' => true, 'data' => ['deleted' => $this->service->destroy($v['ids'], $this->ctx($request))]]);
    }

    /** Body: {id, documents?, approvers?: string[]} — worker gửi task đi duyệt (NOT_STARTED → PENDING_APPROVAL / COMPLETED), lưu luôn Documents. */
    public function submit(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate([
            'documents'   => ['nullable', 'string', 'max:100'],
            'approvers'   => ['sometimes', 'array'], // the ticked approver names (Submit modal); omitted = keep the task's
            'approvers.*' => ['string', 'max:50'],
        ]);

        return response()->json(['success' => true, 'data' => $this->service->submit(
            $this->id($request), $this->actorId($request), $v['documents'] ?? null, $this->ctx($request), $v['approvers'] ?? null,
        )]);
    }

    /** Body: {id, approver, action: APPROVE|RESET} — người duyệt chỉ ký hoặc chưa ký, không có từ chối / nhận xét. */
    public function approval(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate([
            'approver' => ['required', 'string', 'max:50'],
            'action'   => ['required', Rule::in(['APPROVE', 'RESET'])],
        ]);

        return response()->json(['success' => true, 'data' => $this->service->approval(
            $this->id($request), $v['approver'], $v['action'], $this->actorId($request), $this->ctx($request)
        )]);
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

    private function filters(Request $request): array
    {
        $list = fn (string $k) => array_values(array_filter((array) $request->query($k, []), 'is_string'));

        return [
            'q'        => (string) $request->query('q', ''),
            'family'   => $list('family'),
            'lines'    => $list('lines'),
            'process'  => $list('process'),
            'items'    => $list('items'),
            'type'     => $list('type'),
            'owner'    => $list('owner'),
            'status'   => $list('status'),
            'approval' => $list('approval'),
            'from'     => $request->query('from'),
            'to'       => $request->query('to'),
            'dates'    => (array) $request->query('dates', []),
        ];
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
