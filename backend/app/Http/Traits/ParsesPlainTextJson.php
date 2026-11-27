<?php

namespace App\Http\Traits;

/**
 * Dùng trong FormRequest khi client gửi JSON dưới `Content-Type: text/plain`
 * (một số FE/thiết bị quét mã đặt sai header, hoặc cố tình đặt vậy để né
 * preflight CORS) — Laravel không tự parse body trong trường hợp đó.
 *
 * Kèm luôn việc gộp tham số trên QUERY STRING vào dữ liệu validate: với C&M
 * routing, `id` thường nằm ở URL (`?c=Foo&m=update&id=7`) còn phần còn lại
 * nằm trong body. Khai báo tên tham số ở `$urlParams` của từng FormRequest:
 *
 *     class UpdateFooRequest extends FormRequest
 *     {
 *         use ParsesPlainTextJson;
 *
 *         protected array $urlParams = ['id'];
 *     }
 *
 * Giá trị trong body luôn THẮNG giá trị trên URL (chỉ lấy từ URL khi body thiếu).
 */
trait ParsesPlainTextJson
{
    protected function prepareForValidation(): void
    {
        $merge = [];

        // 1. Body là JSON nhưng Content-Type không phải application/json
        if (empty($this->all())) {
            $contentType = (string) $this->header('Content-Type');

            if (str_contains($contentType, 'json') || str_contains($contentType, 'text/plain')) {
                $decoded = json_decode($this->getContent(), true);

                if (is_array($decoded)) {
                    $merge = $decoded;
                }
            }
        }

        // 2. Tham số trên query string mà body chưa có
        foreach ($this->urlParams() as $param) {
            if (!$this->has($param) && $this->query($param) !== null) {
                $merge[$param] = $this->query($param);
            }
        }

        if (!empty($merge)) {
            $this->merge($merge);
        }
    }

    /** @return string[] */
    protected function urlParams(): array
    {
        return property_exists($this, 'urlParams') ? (array) $this->urlParams : [];
    }
}
