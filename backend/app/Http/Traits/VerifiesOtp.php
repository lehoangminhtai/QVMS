<?php

namespace App\Http\Traits;

use App\Integrations\IAM\IAM;
use Illuminate\Http\Request;

/**
 * VerifiesOtp — bắt OTP cho các hành động ghi dữ liệu quan trọng.
 * OTP lấy từ app authenticator, verify qua IAM `?c=OtpController&m=verifyUserOTP`.
 *
 * KHÁC OTP lúc login (2FA, gửi kèm trong `Auth@login`) — cái này xác nhận
 * TỪNG HÀNH ĐỘNG, mỗi lần ghi nhập một mã mới.
 *
 * Fail-close: IAM không phản hồi cũng coi như OTP sai, không cho ghi.
 * Tắt hoàn toàn bằng `OTP_ENABLED=false` (xem config/api.php) — cờ này áp cho
 * MỌI endpoint có gọi ensureOtp().
 *
 * Rule validate field `otp` nằm ở `Otp::rule()` (dùng chung với FormRequest).
 */
trait VerifiesOtp
{
    /**
     * Throw \RuntimeException nếu OTP thiếu/sai/hết hạn, hoặc không xác định
     * được user để verify. Không làm gì khi cờ `api.otp_enabled` tắt.
     *
     * Gọi SAU khi đã resolve actor — IAM cần `user_uuid` (JWT `sub`).
     */
    protected function ensureOtp(Request $request, ?array $actor): void
    {
        if (!config('api.otp_enabled', false)) {
            return;
        }

        $userUuid = $actor['id'] ?? null;
        if (empty($userUuid)) {
            throw new \RuntimeException('Không xác định được user để verify OTP.');
        }

        IAM::otp()->verify((string) $userUuid, $request->input('otp'));
    }

    /** Response chung cho OTP thiếu/sai/hết hạn — tách riêng khỏi lỗi nghiệp vụ. */
    protected function otpFailed(\RuntimeException $e)
    {
        return response()->json([
            'success' => false,
            'error'   => 'OTP Verification Failed',
            'message' => $e->getMessage(),
        ], 422);
    }
}
