<?php

namespace App\Http\Middleware;

use App\Auth\AuthContext;
use App\Exceptions\ApiException;
use App\Http\Traits\MatchesPublicRoutes;
use App\Integrations\IAM\IAM;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * RequireOtpMiddleware — bắt mã OTP cho các thao tác lưu/xoá quan trọng.
 *
 * Danh sách endpoint nằm ở `api.otp_routes`, gom một chỗ để không thể quên ở
 * từng controller. Chạy TRƯỚC DispatchMiddleware nên OTP sai thì controller chưa
 * kịp ghi gì (không tốn số thứ tự bug, không ghi file ảnh).
 *
 * FE gửi mã trong body: `{ …, "otp": "123456" }`. Tắt bằng `OTP_ENABLED=false`.
 *
 * ⚠️ Đây là bước XÁC NHẬN thao tác, chưa phải hàng rào bảo mật: hiện IAM cho
 * lấy mã OTP của bất kỳ user nào chỉ bằng UUID (`OtpController::getUserOTP`
 * không đòi đăng nhập) — xem mục OTP trong debugging-system-api.md.
 */
class RequireOtpMiddleware
{
    use MatchesPublicRoutes;

    public function handle(Request $request, Closure $next): Response
    {
        if (!config('api.otp_enabled', false) || $request->attributes->get('cm_skip')) {
            return $next($request);
        }

        $c = $request->attributes->get('route_controller');
        $m = $request->attributes->get('route_method');

        if (!$this->matchesRouteList('api.otp_routes', $c, $m)) {
            return $next($request);
        }

        $ctx = $request->attributes->get('auth_context');

        try {
            if (!$ctx instanceof AuthContext || $ctx->userId === '') {
                // Không có JWT (IAM_AUTH tắt) thì không biết mã của ai để kiểm.
                throw new ApiException('otp_invalid', 'Không xác định được người dùng để kiểm tra OTP.', 422);
            }

            $otp = $request->input('otp');
            IAM::otp()->verify($ctx->userId, is_scalar($otp) ? (string) $otp : null);
        } catch (ApiException $e) {
            return $e->toResponse();
        }

        return $next($request);
    }
}
