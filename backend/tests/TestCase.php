<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

/**
 * Base test case — tự gắn một JWT hợp lệ cho MỌI request trong suite.
 *
 * IamAuthMiddleware verify chữ ký bằng `APP_KEY_JWT`, nên test tự ký token
 * bằng đúng secret đó (`jwt_encode_manual`, xem app/Helpers/JwtHelper.php).
 * Production KHÔNG BAO GIỜ tự phát hành JWT — token thật luôn đến từ IAM.
 */
abstract class TestCase extends BaseTestCase
{
    /**
     * UUID của actor mặc định — chính là giá trị vào `created_by`/`updated_by`.
     * Phải ĐÚNG DẠNG UUID vì UserDirectory chỉ tra IAM cho chuỗi khớp
     * 8-4-4-4-12; chuỗi khác được trả lại nguyên văn.
     */
    public const ACTOR_UUID = '11111111-2222-3333-4444-555555555555';

    /** @return array<string,mixed> */
    protected function defaultJwtPayload(): array
    {
        return [
            'sub'         => self::ACTOR_UUID,
            'username'    => 'tester',
            'employee_id' => 'EMP001',
            'fullname'    => 'Người Test',
            'role'        => [['uuid' => 'role-uuid-0000', 'name' => 'admin', 'description' => 'Admin']],
            'iat'         => time(),
            'exp'         => time() + 3600,
        ];
    }

    /** Ký JWT giả bằng đúng secret + thuật toán IAM dùng. */
    protected function fakeJwt(array $overrides = []): string
    {
        return jwt_encode_manual(array_merge($this->defaultJwtPayload(), $overrides), config('app.key_jwt'));
    }

    /**
     * Gắn `Authorization: Bearer <fake JWT>` cho MỌI request test (get/post/
     * getJson/postJson/...) — tất cả đều đi qua call() ở tầng dưới cùng, nên
     * chặn ở đây là đủ, không phải sửa từng lời gọi.
     *
     * Test nào cần actor khác (hoặc cố tình bỏ token) thì tự truyền header
     * Authorization riêng — `+=` không ghi đè key đã có.
     */
    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $server += ['HTTP_AUTHORIZATION' => 'Bearer ' . $this->fakeJwt()];

        return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
    }
}
