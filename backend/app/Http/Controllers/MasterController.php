<?php

namespace App\Http\Controllers;

use App\Http\Traits\GuardsWriteEndpoints;
use App\Http\Traits\ResolvesActor;
use App\Services\Task\MasterDataService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Danh mục (Settings › Master data). Routing: `?c=Master&m=<method>`. */
class MasterController extends Controller
{
    use GuardsWriteEndpoints;
    use ResolvesActor;

    public function __construct(private MasterDataService $master) {}

    public function index(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->master->get()]);
    }

    /** Số giá trị mỗi danh mục (ADMIN). */
    public function counts(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->master->counts()]);
    }

    /** `?kind=lines&q=DD` — danh mục kèm số task đang dùng, tìm ở server (ADMIN). */
    public function list(Request $request): JsonResponse
    {
        $v = $request->validate($this->kindRules() + ['q' => ['nullable', 'string', 'max:100']]);

        return response()->json(['success' => true, 'data' => $this->master->list($v['kind'], (string) ($v['q'] ?? ''))]);
    }

    /** Body: {kind, value, type?} */
    public function store(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate($this->kindRules() + [
            'value' => ['required', 'string', 'max:100'],
            'type'  => ['nullable', Rule::in(['Doc', 'Run'])],
        ]);
        $this->master->store($v['kind'], $v['value'], $v['type'] ?? null);

        return $this->index();
    }

    /** Body: {kind, from, to} — cập nhật luôn các task đang dùng giá trị cũ. */
    public function rename(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate($this->kindRules() + [
            'from' => ['required', 'string', 'max:100'],
            'to'   => ['required', 'string', 'max:100'],
        ]);
        $this->master->rename($v['kind'], $v['from'], $v['to']);

        return $this->index();
    }

    /**
     * Body: {kind, value, cascade?} — 409 nếu đang được task dùng, trừ khi cascade=true
     * (xoá luôn các task dùng giá trị đó; với approvers: gỡ người duyệt khỏi các task).
     */
    public function destroy(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate($this->kindRules() + [
            'value'   => ['required', 'string', 'max:100'],
            'cascade' => ['sometimes', 'boolean'],
        ]);
        $affected = $this->master->destroy($v['kind'], $v['value'], (bool) ($v['cascade'] ?? false));

        return response()->json(['success' => true, 'data' => $this->master->get(), 'affected' => $affected]);
    }

    /** Body: {name, type} */
    public function setItemType(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'type' => ['required', Rule::in(['Doc', 'Run'])],
        ]);
        $this->master->setItemType($v['name'], $v['type']);

        return $this->index();
    }

    private function kindRules(): array
    {
        return ['kind' => ['required', Rule::in(MasterDataService::KINDS)]];
    }
}
