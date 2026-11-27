<?php
/**
 * Cấu hình tích hợp IAM + các kill switch của tầng auth.
 *
 * Mọi cờ ở đây đều đọc được từ .env để bật/tắt KHÔNG cần sửa code, nhưng vẫn có
 * mặc định an toàn ngay trong file này để chạy được khi .env thiếu.
 */
return [
    /*
    |--------------------------------------------------------------------------
    | Đăng nhập nội bộ QVMS (QvmsAuthMiddleware) — email + mật khẩu, nhiều role
    |--------------------------------------------------------------------------
    */
    'auth_enabled'    => env('QVMS_AUTH_ENABLED', true),
    // Secret ký JWT của QVMS — KHÔNG dùng chung APP_KEY_JWT của IAM (token IAM không được chấp nhận)
    'jwt_secret'      => env('QVMS_JWT_SECRET'),
    'token_ttl_hours' => (int) env('QVMS_TOKEN_TTL_HOURS', 12),

    /*
     * Endpoint → role được phép (chỉ cần một). Không có trong danh sách = mọi user đã đăng nhập
     * (VIEWER trở lên) đều gọi được — vd Task@index, Master@index, Auth@me.
     * Task@approval: thêm kiểm tra ở TaskService — APPROVER chỉ ký được dòng của chính mình.
     */
    'role_routes' => [
        'Task@store'         => ['WORKER', 'ADMIN'],
        'Task@update'        => ['WORKER', 'ADMIN'],
        'Task@updateDates'   => ['WORKER', 'ADMIN'],
        'Task@reorder'       => ['WORKER', 'ADMIN'],
        'Task@approval'      => ['APPROVER', 'ADMIN'],
        'Task@destroy'       => ['ADMIN'],
        'Task@import'        => ['ADMIN'],
        'Task@reset'         => ['ADMIN'],
        'Master@store'       => ['ADMIN'],
        'Master@rename'      => ['ADMIN'],
        'Master@destroy'     => ['ADMIN'],
        'Master@setItemType' => ['ADMIN'],
        'User@*'             => ['ADMIN'],
    ],

    // IAM base URL — đổi theo môi trường
    'api_base_url' => env('API_BASE_URL', 'http://localhost/iam/cip3'),

    // IAM Auth: bật/tắt verify JWT (kill switch)
    // false → bypass hoàn toàn (test suite, chưa nối IAM). Mặc định true.
    'iam_auth_enabled' => env('IAM_AUTH_ENABLED', true),

    // IAM Permission: bật/tắt không cần deploy lại (kill switch)
    // false → bypass hoàn toàn, mọi request pass thẳng vào controller.
    // Mặc định FALSE cho dự án mới: bảng `apis` bên IAM chưa seed endpoint nào
    // thì bật lên là 403 sạch. Bật khi đã seed xong.
    'iam_permission_enabled' => env('IAM_PERMISSION_ENABLED', false),

    // Prefix cho endpoint string khi so sánh với bảng `apis` của IAM.
    // Phải khớp BYTE-FOR-BYTE với endpoint đã khai bên IAM, vd:
    //   /qvms/backend/?c=User&m=access
    'endpoint_prefix' => env('IAM_ENDPOINT_PREFIX', '/qvms/backend/'),

    /*
     * QVMS chỉ có MỘT quyền: được vào hệ thống (giống App VCM). Role nào có
     * endpoint này trong bảng `apis` của IAM thì dùng được mọi chức năng — xem
     * IamPermissionMiddleware. Chuỗi đầy đủ lưu ở IAM: {endpoint_prefix}?c=User&m=access
     */
    'access_endpoint' => '?c=User&m=access',

    // Nhớ kết quả "được vào" bao nhiêu giây để không hỏi IAM ở mọi request.
    // Gỡ quyền bên IAM có hiệu lực chậm nhất sau chừng này giây. 0 = không nhớ.
    'access_cache_seconds' => (int) env('IAM_ACCESS_CACHE_SECONDS', 60),

    // OTP xác nhận thao tác quan trọng (verify qua IAM ?c=OtpController&m=verifyUserOTP).
    // true  → field `otp` bắt buộc ở mọi endpoint trong `otp_routes` (RequireOtpMiddleware)
    // false → bỏ qua hoàn toàn. Để false ở phpunit.xml; test OTP tự bật bằng config().
    'otp_enabled' => env('OTP_ENABLED', false),

    /*
     * Endpoint bắt OTP khi OTP_ENABLED=true. QVMS giai đoạn này chưa đăng nhập
     * nên để trống; khi bật IAM thì cân nhắc 'Task@destroy', 'Task@import', 'Task@reset'.
     */
    'otp_routes' => [],

    /*
     * Endpoint KHÔNG cần token và KHÔNG cần permission — dùng chung cho cả
     * IamAuthMiddleware lẫn IamPermissionMiddleware để không phải sửa hai chỗ.
     *
     * Format "Controller@method", so sánh không phân biệt hoa/thường.
     * `*` ở vế method = mọi method của controller đó ("Check@*").
     *
     * ⚠️ Mỗi dòng thêm vào đây là một endpoint AI CŨNG GỌI ĐƯỢC. Chỉ nên có:
     *   - Auth@* (đương nhiên — chưa đăng nhập thì lấy đâu ra token)
     *   - Dev tool (đã có kill switch riêng `devtools.enabled`)
     *   - Trang Blade server-side render mà trình duyệt mở thẳng, CHỈ ĐỌC.
     */
    'public_routes' => [
        'Auth@login',
        'Auth@verifyUserOTP',
        'Check@*',
        'Db@*',
        'Mail@test',
    ],

    // Tra UUID → tên hiển thị qua IAM cho `created_by`/`updated_by` lúc ĐỌC.
    // false → UserDirectory trả lại nguyên chuỗi uuid, KHÔNG gọi IAM lần nào.
    // Để false ở phpunit.xml: IAM\User::getByIds() đi qua curl thô nên test
    // không mock được và sẽ treo chờ timeout.
    'iam_user_lookup_enabled' => env('IAM_USER_LOOKUP_ENABLED', true),
];
