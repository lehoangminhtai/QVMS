<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Http\Requests\Auth\LoginRequest;
use App\Http\Traits\GuardsWriteEndpoints;
use App\Services\Auth\UserService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Đăng nhập nội bộ QVMS — email + mật khẩu → JWT (ký bằng QVMS_JWT_SECRET).
 * `Auth@login` nằm trong `api.public_routes`; `me` / `changePassword` cần token.
 */
class AuthController extends Controller
{
    use GuardsWriteEndpoints;

    private const MAX_ATTEMPTS = 5; // mỗi phút, theo email + IP

    public function __construct(private UserService $users) {}

    public function login(LoginRequest $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validated();
        $key = 'login:' . mb_strtolower($v['email']) . '|' . $request->ip();

        if (RateLimiter::tooManyAttempts($key, self::MAX_ATTEMPTS)) {
            throw new ApiException('too_many_attempts', 'Đăng nhập sai quá nhiều lần, thử lại sau ' . RateLimiter::availableIn($key) . ' giây.', 429);
        }
        try {
            $session = $this->users->login($v['email'], $v['password']);
        } catch (ApiException $e) {
            RateLimiter::hit($key, 60);
            throw $e;
        }
        RateLimiter::clear($key);

        return response()->json(['success' => true, 'data' => $session]);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->users->present($this->currentUser($request))]);
    }

    /** Body: {currentPassword, newPassword} → token mới (các phiên khác bị đăng xuất). */
    public function changePassword(Request $request): JsonResponse
    {
        $this->requireWriteMethod($request);
        $v = $request->validate([
            'currentPassword' => ['required', 'string'],
            'newPassword'     => ['required', 'string', 'min:8', 'max:200', 'different:currentPassword'],
        ]);

        return response()->json(['success' => true, 'data' => $this->users->changePassword(
            $this->currentUser($request)->id, $v['currentPassword'], $v['newPassword']
        )]);
    }

    private function currentUser(Request $request): object
    {
        $id = $request->attributes->get('auth_context')?->userId;

        return ($id ? $this->users->find($id) : null) ?? throw new ApiException('unauthenticated', 'Vui lòng đăng nhập.', 401);
    }
}
