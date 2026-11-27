<?php

namespace Tests\Unit;

use App\Integrations\IAM\Auth;
use PHPUnit\Framework\TestCase;

/** Bảng đổi lỗi đăng nhập IAM → mã cho FE. Câu chữ lấy đúng từ IAM AuthController::login. */
class IamLoginErrorCodeTest extends TestCase
{
    public function test_wrong_password(): void
    {
        $this->assertSame('invalid_credentials', Auth::loginErrorCode(401, 'invalid username or password', false));
        $this->assertSame('invalid_credentials', Auth::loginErrorCode(401, 'invalid username or password', true));
    }

    public function test_otp_missing_versus_wrong(): void
    {
        $this->assertSame('otp_required', Auth::loginErrorCode(401, 'OTP error!', false));
        $this->assertSame('otp_invalid', Auth::loginErrorCode(401, 'OTP error!', true));
    }

    public function test_blocked_and_other_failures(): void
    {
        $this->assertSame('login_forbidden', Auth::loginErrorCode(403, 'Bạn không được phép đăng nhập vào hệ thống này', false));
        $this->assertSame('login_failed', Auth::loginErrorCode(422, 'username & password & OTP are required', false));
        $this->assertSame('login_failed', Auth::loginErrorCode(500, 'boom', false));
    }
}
