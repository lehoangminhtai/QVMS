<?php

namespace App\Http\Traits;

use App\Exceptions\ApiException;
use Illuminate\Http\Request;

/**
 * C&M routing không ràng buộc HTTP method, nên endpoint ghi phải tự chặn GET —
 * nếu không, chỉ một đường link kiểu `?c=Task&m=destroy&id=...` là đủ để ghi/xoá.
 */
trait GuardsWriteEndpoints
{
    protected function requireWriteMethod(Request $request): void
    {
        if ($request->isMethodSafe()) {
            throw new ApiException('method_not_allowed', 'Endpoint này chỉ nhận POST.', 405);
        }
    }

    /**
     * Xác nhận lần hai cho thao tác xoá: người dùng phải GÕ LẠI đúng mã của thứ
     * sắp xoá (`FF-007`, `FF-F003`, hoặc mã dự án `FF`) vào trường `confirm`.
     * Kiểm ở server để một lần bấm nhầm hay một request lỗi ở FE không xoá được gì.
     * Không phân biệt hoa thường, bỏ khoảng trắng hai đầu.
     */
    protected function requireConfirmation(Request $request, string $expected): void
    {
        $typed = $request->input('confirm');
        $typed = is_scalar($typed) ? strtoupper(trim((string) $typed)) : '';

        if ($expected === '' || $typed !== strtoupper($expected)) {
            throw new ApiException(
                'confirm_mismatch',
                "Gõ lại đúng mã {$expected} vào ô xác nhận để xoá.",
                422
            );
        }
    }

    /** Actor cho lịch sử; khi tắt IAM_AUTH (dev) không có JWT thì ghi là "system". */
    protected function writeActor(Request $request): array
    {
        $actor = $this->resolveActor($request);

        // Cột `who` và `assignee` dài 100 ký tự; tên IAM dài hơn không được làm hỏng thao tác.
        return [
            'id'   => $actor['id'] ?? null,
            'name' => ($actor['name'] ?? '') !== '' ? mb_substr($actor['name'], 0, 100) : 'system',
        ];
    }
}
