<?php
namespace App\Integrations\IAM;

use App\Integrations\IAM\Auth;
use App\Integrations\IAM\User;
use App\Integrations\IAM\Permission;
use App\Integrations\IAM\Otp;

class IAM
{
    /** Qua container để test thay được bằng bản giả (api_request là curl thô, không fake được). */
    public static function auth(): Auth
    {
        return app(Auth::class);
    }

    public static function user(): User
    {
        return new User();
    }

    public static function permission(): Permission
    {
        return new Permission();
    }

    public static function otp(): Otp
    {
        return app(Otp::class);
    }
}
