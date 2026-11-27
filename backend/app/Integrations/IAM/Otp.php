<?php

namespace App\Integrations\IAM;

use App\Exceptions\ApiException;

/**
 * Otp — verify OTP xác nhận hành động qua IAM.
 * Khác với OTP login (2FA): đây là mã nhập lại cho TỪNG thao tác quan trọng
 * (tạo, sửa, xoá) — xem RequireOtpMiddleware và `api.otp_routes`.
 *
 * IAM endpoint: POST ?c=OtpController&m=verifyUserOTP
 * Body: { user_uuid: string, otp: string }
 * IAM chấp nhận mã của nhịp 30 giây hiện tại và một nhịp trước/sau.
 *
 * Lỗi luôn là ApiException (extends RuntimeException) với mã ổn định cho FE:
 * `otp_required`, `otp_invalid`, `iam_unavailable`. IAM không trả lời thì
 * KHÔNG cho ghi (fail-close), nhưng báo đúng là IAM lỗi chứ không đổ cho mã sai.
 */
class Otp
{
    /**
     * Rule validate cho field `otp` — dùng chung ở mọi FormRequest / inline
     * validate của các endpoint ghi dữ liệu, để bật/tắt theo cờ chỉ ở MỘT chỗ.
     * `nullable` khi OTP_ENABLED=false — xem config/api.php.
     */
    public static function rule(): string
    {
        return config('api.otp_enabled', false) ? 'required|string' : 'nullable|string';
    }

    /**
     * @param string      $userUuid  UUID của user đang thao tác (JWT sub)
     * @param string|null $otp       Mã 6 số lấy từ OTP Portal / app xác thực
     *
     * @throws ApiException
     */
    public function verify(string $userUuid, ?string $otp): void
    {
        $otp = trim((string) $otp);

        if ($otp === '') {
            throw new ApiException('otp_required', 'Thao tác này cần mã OTP.', 422);
        }

        // Sai định dạng thì khỏi hỏi IAM.
        if (!preg_match('/^\d{6}$/', $otp)) {
            throw $this->invalid();
        }

        $result = $this->request($userUuid, $otp);

        if ($result['status'] === 200 && ($result['body']['status'] ?? '') === 'success') {
            return;
        }

        // IAM trả 403 cho mã sai/hết hạn, 400 cho dữ liệu sai (uuid…).
        if (in_array($result['status'], [400, 403], true)) {
            throw $this->invalid();
        }

        throw new ApiException('iam_unavailable', 'Không kiểm tra được mã OTP với IAM.', 502);
    }

    /** Tách riêng để test thay được — api_request() là curl thô, Http::fake() không chặn được. */
    protected function request(string $userUuid, string $otp): array
    {
        return api_request(
            'POST',
            '?c=OtpController&m=verifyUserOTP',
            ['user_uuid' => $userUuid, 'otp' => $otp]
        );
    }

    private function invalid(): ApiException
    {
        return new ApiException('otp_invalid', 'Mã OTP không đúng hoặc đã hết hạn.', 422);
    }
}
