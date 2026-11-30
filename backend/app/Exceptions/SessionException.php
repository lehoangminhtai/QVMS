<?php

namespace App\Exceptions;

use RuntimeException;

/** Phiên đăng nhập không còn dùng được — `reason` là mã FE dịch (token_expired, session_revoked, …). */
class SessionException extends RuntimeException
{
    public function __construct(public readonly string $reason)
    {
        parent::__construct($reason);
    }
}
