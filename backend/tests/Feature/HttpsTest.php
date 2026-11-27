<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * Server phục vụ QVMS qua cả http lẫn https. Trình duyệt gửi `Origin` theo giao
 * thức của trang, nên CORS phải nhận cả hai.
 */
class HttpsTest extends TestCase
{
    public function test_each_configured_origin_is_allowed_over_http_and_https(): void
    {
        $origins = config('cors.allowed_origins');

        // `http://localhost` có trong cả mặc định của config lẫn CORS_ALLOWED_ORIGINS của .env
        $this->assertContains('http://localhost', $origins);
        $this->assertContains('https://localhost', $origins);
    }

    public function test_https_page_can_post_and_preflight(): void
    {
        $this->withHeaders(['Origin' => 'https://localhost'])
            ->postJson('https://localhost/?c=Auth&m=login', [])
            ->assertStatus(422)   // tới được controller (thiếu username) — không bị chặn CORS
            ->assertHeader('Access-Control-Allow-Origin', 'https://localhost');

        $this->call('OPTIONS', 'https://localhost/?c=Task&m=store', [], [], [], [
            'HTTP_ORIGIN'                        => 'https://localhost',
            'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
        ])->assertStatus(204)->assertHeader('Access-Control-Allow-Origin', 'https://localhost');
    }

    public function test_unknown_origin_is_still_blocked_on_both_protocols(): void
    {
        foreach (['http://evil.example', 'https://evil.example'] as $origin) {
            $this->withHeaders(['Origin' => $origin])->postJson('/?c=Auth&m=login', [])->assertStatus(403);
        }
    }

}
