<?php
/**
 * CORS — đọc bởi App\Http\Middleware\Cors (không phải package CORS của Laravel,
 * vì request C&M không đi qua nhóm middleware `api`).
 */
return [
    'paths' => ['*'],

    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    /*
     * Origin của FE. Thêm bằng .env để khỏi sửa code khi đổi máy/IP:
     *   CORS_ALLOWED_ORIGINS=http://192.168.110.2,http://192.168.110.7
     * Đặt `*` để mở hết — CHỈ dùng lúc dev.
     *
     * Mỗi origin tự nhân đôi thành bản http:// VÀ https:// (giống App VCM): server
     * phục vụ cả hai giao thức, và trình duyệt gửi `Origin` theo đúng giao thức của
     * trang — khai một lần là chạy được cả http lẫn https.
     */
    'allowed_origins' => array_values(array_unique(array_merge(...array_map(
        fn (string $origin) => preg_match('#^https?://#', $origin)
            ? [preg_replace('#^https?://#', 'http://', $origin), preg_replace('#^https?://#', 'https://', $origin)]
            : [$origin],
        array_values(array_filter(array_map('trim', explode(
            ',',
            (string) env('CORS_ALLOWED_ORIGINS', implode(',', [
                'http://localhost',
                'http://localhost:3000',
                'http://localhost:5173',
                'http://127.0.0.1',
                'http://127.0.0.1:3000',
                'http://127.0.0.1:5173',
                'http://127.0.0.1:8000',
            ]))
        )))),
    )))),

    // Regex nếu cần khớp cả dải IP, vd: '#^https?://192\.168\.110\.\d+$#'
    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    // Cache preflight (giây)
    'max_age' => 0,

    // true nếu FE gửi cookie/credential
    'supports_credentials' => (bool) env('CORS_SUPPORTS_CREDENTIALS', false),
];
