<?php
/**
 * Dev tools — CheckController (duyệt/sửa/tải file) và DbController ("DBeaver mini").
 *
 * ⚠️ Hai công cụ này KHÔNG qua IAM: ai vào được URL là đọc/ghi được file và dữ
 * liệu. Chỉ dùng ở môi trường nội bộ. Đặt `DEVTOOLS_ENABLED=false` trong .env
 * của production — DispatchMiddleware sẽ trả 403 cho mọi endpoint của Check và Db.
 */
return [
    // Kill switch cho CẢ HAI công cụ. Mặc định chỉ bật ngoài production.
    'enabled' => env('DEVTOOLS_ENABLED', env('APP_ENV', 'production') !== 'production'),

    'check' => [
        /*
         * Thư mục gốc được phép duyệt. null → cha của base_path(), tức toàn bộ
         * repo (backend/ + frontend + upload/…). Đặt base_path() nếu chỉ muốn
         * lộ riêng thư mục backend.
         */
        'root' => env('DEVTOOLS_CHECK_ROOT'),

        // Kích thước tối đa cho phép mở/sửa 1 file (byte).
        'max_bytes' => (int) env('DEVTOOLS_CHECK_MAX_BYTES', 2 * 1024 * 1024),
    ],

    'db' => [
        /*
         * File snapshot/hoàn tác của thêm/sửa/xoá theo dòng.
         * null → storage/logs/db-tool-audit.log. Tách ra config để test ghi vào
         * file tạm, không đụng log thật của máy dev.
         */
        'audit_path' => env('DEVTOOLS_DB_AUDIT_PATH'),

        /*
         * Bảng hạ tầng — CẤM mọi đường ghi của tool. `migrations` mà mất dòng
         * thì lần `php artisan migrate` sau chạy lại từ đầu → hỏng schema chứ
         * không chỉ mất dữ liệu.
         */
        'system_tables' => ['migrations'],

        /*
         * Cột DẪN XUẤT theo từng bảng — do service tự tính lại từ bảng khác,
         * không phải dữ liệu nhập. Sửa tay gần như luôn sai: hoặc bị lần tính
         * lại kế tiếp đè mất, hoặc lệch âm thầm. Khoá mặc định, mở bằng
         * `force_derived=1` ("sửa liều" trên UI).
         *
         * Khai báo theo dự án, vd:
         *   'orders' => ['completed_qty', 'balance_qty'],
         *
         * @var array<string, string[]>
         */
        'derived_columns' => [],
    ],
];
