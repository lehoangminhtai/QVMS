<?php

namespace App\Http\Middleware;

use App\Auth\AuthContext;
use App\Http\Traits\MatchesPublicRoutes;
use App\Services\Auth\UserService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Đăng nhập nội bộ QVMS (thay IamAuthMiddleware trong pipeline).
 *
 *   1. Kill switch `api.auth_enabled` = false → bỏ qua (test suite)
 *   2. Endpoint trong `api.public_routes` → cho qua
 *   3. `Authorization: Bearer <jwt>` ký bằng `QVMS_JWT_SECRET` (KHÁC secret IAM — token IAM không dùng được ở đây)
 *   4. Đọc lại user từ DB mỗi request: bị khoá / đổi mật khẩu → token cũ hết hiệu lực ngay;
 *      role luôn lấy từ DB, không tin role trong token
 *   5. `api.role_routes`: endpoint cần role nào (một trong các role liệt kê là đủ)
 */
class QvmsAuthMiddleware
{
    use MatchesPublicRoutes;

    public function __construct(private UserService $users) {}

    public function handle(Request $request, Closure $next): Response
    {
        if (!config('api.auth_enabled', true) || $request->attributes->get('cm_skip')) {
            return $next($request);
        }

        $c = $request->attributes->get('route_controller');
        $m = $request->attributes->get('route_method');
        if (!$c || !$m || $this->isPublicRoute($c, $m)) {
            return $next($request);
        }

        $token = $request->bearerToken();
        if (!$token) {
            return $this->fail(401, 'unauthenticated', 'Vui lòng đăng nhập.');
        }

        try {
            $u = $this->users->fromToken($token);
        } catch (\Throwable) {
            return $this->fail(401, 'session_expired', 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
        }

        $roles = UserService::roles($u);
        $ctx = new AuthContext(userId: $u->id, username: (string) $u->email, employeeId: '', fullname: $u->name, roles: $roles);
        $request->attributes->set('auth_context', $ctx);

        $required = config("api.role_routes.{$c}@{$m}") ?? config("api.role_routes.{$c}@*");
        if ($required && !array_intersect($required, $roles)) {
            return $this->fail(403, 'forbidden', 'Bạn không có quyền thực hiện thao tác này.');
        }

        return $next($request);
    }

    private function fail(int $status, string $code, string $message): Response
    {
        return response()->json(['success' => false, 'error' => $code, 'code' => $code, 'message' => $message], $status);
    }
}
