<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Http\Traits\MatchesPublicRoutes;
use App\Services\Iam\AccessChecker;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * IamPermissionMiddleware — kiểm tra quyền VÀO DTS qua IAM (một quyền duy nhất).
 *
 * Luồng:
 *   1. Kill switch `api.iam_permission_enabled` = false → bypass hoàn toàn
 *   2. Endpoint trong `api.public_routes` → bỏ qua (đã bypass ở IamAuthMiddleware)
 *   3. Lấy username từ AuthContext (do IamAuthMiddleware gắn)
 *   4. Hỏi AccessChecker: username này có endpoint quyền vào DTS không
 *   5. Không có → 403 `no_access`; IAM không trả lời → 502 `iam_unavailable`
 *
 * Ai có quyền vào là dùng được mọi chức năng, giống App VCM. Muốn tách quyền
 * theo từng thao tác về sau thì đổi lại thành so endpoint `?c=&m=` của request.
 *
 * ⚠️ Endpoint quyền phải khớp BYTE-FOR-BYTE với cột `endpoint` trong bảng `apis`
 * của IAM. Sai một dấu `/` là 403 toàn tập. Chỉnh ở `api.endpoint_prefix`.
 */
class IamPermissionMiddleware
{
    use MatchesPublicRoutes;

    public function handle(Request $request, Closure $next): Response
    {
        // Kill switch — tắt từ .env khi cần (IAM down, debug, chưa khai quyền bên IAM...)
        if (!config('api.iam_permission_enabled', false)) {
            return $next($request);
        }

        // Chỉ chạy cho C&M API (web routes dùng session auth riêng)
        if ($request->attributes->get('cm_skip')) {
            return $next($request);
        }

        $c = $request->attributes->get('route_controller');
        $m = $request->attributes->get('route_method');

        if ($this->isPublicRoute($c, $m)) {
            return $next($request);
        }

        // Không có ctx → IamAuthMiddleware đã chặn từ trước (hoặc auth đang tắt)
        // → không phải việc của middleware này.
        $ctx = $request->attributes->get('auth_context');
        if (!$ctx) {
            return $next($request);
        }

        try {
            $allowed = app(AccessChecker::class)->allows($ctx->username);
        } catch (ApiException $e) {
            return $e->toResponse();
        }

        return $allowed ? $next($request) : self::denied();
    }

    /** FE gặp `no_access` thì xoá token và đưa về trang đăng nhập kèm thông báo. */
    public static function denied(): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error'   => 'Forbidden',
            'code'    => 'no_access',
            'message' => 'Tài khoản chưa được cấp quyền vào hệ thống DTS.',
        ], 403);
    }
}
