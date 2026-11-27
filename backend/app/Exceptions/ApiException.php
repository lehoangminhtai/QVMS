<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * Lỗi nghiệp vụ có mã ổn định để FE dịch: `error.<code>` trong bộ i18n của FE
 * (not_found, duplicate_key, invalid_key...). DispatchMiddleware đổi thành JSON.
 */
class ApiException extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 400,
    ) {
        parent::__construct($message);
    }

    public function toResponse(): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error'   => $this->errorCode,
            'code'    => $this->errorCode,
            'message' => $this->getMessage(),
        ], $this->status);
    }
}
