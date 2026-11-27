<?php

namespace App\Http\Middleware;

use App\Auth\AuthContext;
use App\Http\Traits\MatchesPublicRoutes;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * IamAuthMiddleware — verify JWT do IAM phát hành, dựng AuthContext cho request.
 *
 * Luồng:
 *   1. Kill switch `api.iam_auth_enabled` = false → bypass hoàn toàn
 *   2. Endpoint trong `api.public_routes` → cho qua, không cần token
 *   3. Lấy token từ `Authorization: Bearer <token>` (hoặc `?t=` — deprecated)
 *   4. Verify chữ ký HS256 + hạn dùng bằng `APP_KEY_JWT` (app/Helpers/JwtHelper.php)
 *   5. Gắn AuthContext + raw token vào request attributes
 *
 * Backend này KHÔNG BAO GIỜ tự phát hành JWT — token luôn đến từ IAM, ở đây chỉ verify.
 */
class IamAuthMiddleware
{
    use MatchesPublicRoutes;

    public function handle(Request $request, Closure $next): Response
    {
        // Kill switch — tắt từ .env (test suite, chưa nối IAM, sự cố IAM).
        if (!config('api.iam_auth_enabled', true)) {
            return $next($request);
        }

        // Route web (Blade) dùng session auth riêng — bỏ qua middleware này
        if ($request->attributes->get('cm_skip')) {
            return $next($request);
        }

        $c = $request->attributes->get('route_controller');
        $m = $request->attributes->get('route_method');

        if ($this->isPublicRoute($c, $m)) {
            return $next($request);
        }

        // Lấy token: Authorization: Bearer <token> (primary)
        //            ?t=<token> query param          (fallback, deprecated)
        $token = $request->bearerToken() ?? $request->query('t');

        if (empty($token)) {
            return response()->json([
                'success' => false,
                'error'   => 'Unauthenticated',
                'message' => 'Token is required. Pass via Authorization: Bearer <token>',
            ], 401);
        }

        try {
            // jwt_decode_full() trả array; fromPayload() nhận object → cast
            $payload = (object) jwt_decode_full($token);

            // Gắn AuthContext để controller dùng qua ResolvesActor / ResolvesAuthContext
            $request->attributes->set('auth_context', AuthContext::fromPayload($payload));

            // Lưu raw token để forward xuống IAM khi cần (vd: tra user, permission)
            $request->attributes->set('jwt_token', $token);

        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'error'   => 'Unauthenticated',
                'message' => 'Invalid or expired token: ' . $e->getMessage(),
            ], 401);
        }

        return $next($request);
    }
}
