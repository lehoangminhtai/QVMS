<?php

namespace App\Integrations\IAM;

class Auth
{
    /**
     * Đăng nhập qua IAM, nhận JWT token.
     * Endpoint: POST ?c=AuthController&m=login
     *
     * @return array { status, body: { accessToken, expires_in } | { error } }
     */
    public function login(string $username, string $password, ?string $otp = null): array
    {
        return api_request(
            'POST',
            '?c=AuthController&m=login',
            compact('username', 'password', 'otp')
        );
    }

    /**
     * Đổi lỗi đăng nhập của IAM thành mã ổn định cho FE.
     *
     * IAM chỉ trả câu chữ (`invalid username or password`, `OTP error!`) và
     * không có mã riêng cho "cần OTP", nên việc so chuỗi gom về đúng một chỗ ở
     * đây. IAM đổi câu chữ thì chỉ sửa hàm này, FE không phải build lại.
     */
    public static function loginErrorCode(int $status, string $message, bool $otpSent): string
    {
        if ($status === 401 && strcasecmp(trim($message), 'OTP error!') === 0) {
            return $otpSent ? 'otp_invalid' : 'otp_required';
        }

        return match ($status) {
            401     => 'invalid_credentials',
            403     => 'login_forbidden',
            default => 'login_failed',
        };
    }

    /**
     * Verify OTP 2FA sau khi login.
     * Endpoint: POST ?c=OtpController&m=verifyUserOTP
     *
     * @return array { status, body }
     */
    public function verifyUserOTP(string $user_uuid, string $otp): array
    {
        return api_request(
            'POST',
            '?c=OtpController&m=verifyUserOTP',
            compact('user_uuid', 'otp')
        );
    }
}
