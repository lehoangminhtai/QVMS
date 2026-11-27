<?php

namespace App\Http\Controllers;

use App\Http\Traits\GuardsWriteEndpoints;
use App\Services\Auth\UserService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Quản lý tài khoản — chỉ ADMIN (api.role_routes `User@*`). Routing: `?c=User&m=<method>`. */
class UserController extends Controller
{
    use GuardsWriteEndpoints;

    public function __construct(private UserService $users) {}

    public function index(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->users->all()]);
    }

    /** Body: {name, email?, password?, roles[], active} */
    public function store(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);

        return response()->json(['success' => true, 'data' => $this->users->create($this->payload($request, creating: true))], 201);
    }

    /** Body: {id, name, email?, password? (bỏ trống = giữ nguyên), roles[], active} */
    public function update(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);

        return response()->json(['success' => true, 'data' => $this->users->update(
            (string) $request->input('id', ''), $this->payload($request, creating: false), $this->selfId($request)
        )]);
    }

    /** Body: {id, cascade?} — cascade gỡ người này khỏi các task đang có chữ ký của họ. */
    public function destroy(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate(['id' => ['required', 'string', 'size:36'], 'cascade' => ['sometimes', 'boolean']]);
        $affected = $this->users->destroy($v['id'], (bool) ($v['cascade'] ?? false), $this->selfId($request));

        return response()->json(['success' => true, 'data' => ['affected' => $affected]]);
    }

    private function payload(Request $request, bool $creating): array
    {
        return $request->validate([
            'name'     => ['required', 'string', 'max:50'],
            'email'    => ['nullable', 'string', 'email', 'max:190', Rule::requiredIf(fn () => filled($request->input('password')))],
            'password' => ['nullable', 'string', 'min:8', 'max:200'],
            'roles'    => ['present', 'array'],
            'roles.*'  => [Rule::in(UserService::ROLES)],
            'active'   => ['sometimes', 'boolean'],
        ]);
    }

    private function selfId(Request $request): ?string
    {
        return $request->attributes->get('auth_context')?->userId;
    }
}
