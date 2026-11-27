<?php
/**
 * Báo cáo gửi qua email — dùng bởi:
 *   - App\Console\Commands\SendDashboardReport   (chụp dashboard + gửi mail)
 *   - App\Console\Commands\CleanOldDashboardReports (dọn ảnh cũ)
 *   - App\Http\Controllers\MailController         (gửi tay / test SMTP)
 *
 * Cấu hình SMTP nằm ở config/mail.php (.env: MAIL_*). File này chỉ lo phần
 * "báo cáo nào, chụp trang nào, gửi cho ai".
 */
return [
    // Tiêu đề mail — "{date}" được thay bằng ngày báo cáo
    'subject' => env('REPORT_SUBJECT', 'Daily Report - {date}'),

    // URL gốc của FE — đổi theo môi trường (server/IP có thể thay đổi)
    'dashboard_base_url' => env('DASHBOARD_BASE_URL', 'http://localhost'),

    // Route trên FE cần chụp — nối vào sau dashboard_base_url
    'dashboard_route' => env('DASHBOARD_ROUTE', '/'),

    /*
     * Lớp cung cấp số liệu tóm tắt in trong mail. Phải implement
     * App\Contracts\ReportKpiProvider. null → mail chỉ có ảnh chụp, không có bảng số.
     *
     * vd: 'kpi_provider' => App\Services\Report\DailyKpi::class,
     */
    'kpi_provider' => null,

    // Danh sách email nhận, phân tách bởi dấu phẩy trong .env
    'recipients' => array_values(array_filter(array_map(
        'trim',
        explode(',', (string) env('REPORT_RECIPIENTS', ''))
    ))),

    // ----- Chụp màn hình bằng Chrome headless -----

    // Đường dẫn Chrome trên máy chạy lệnh
    'chrome_path' => env('REPORT_CHROME_PATH', 'C:\Program Files\Google\Chrome\Application\chrome.exe'),

    // Thời gian (ms) Chrome đợi trang render trước khi chụp
    'virtual_time_budget' => (int) env('REPORT_VTB_MS', 8000),

    // Kích thước cửa sổ chụp, "width,height"
    'window_size' => env('REPORT_WINDOW_SIZE', '1920,1400'),

    // Zoom lúc chụp — 1 = mặc định, 1.5 = phóng to 150%
    'screenshot_scale_factor' => (float) env('REPORT_SCREENSHOT_SCALE', 1.5),

    // Số lần thử chụp, giữ file LỚN NHẤT — xem docblock DashboardScreenshot
    'screenshot_capture_attempts' => (int) env('REPORT_SCREENSHOT_ATTEMPTS', 3),

    // Thư mục lưu ảnh, tương đối so với storage/app
    'screenshot_dir' => env('REPORT_SCREENSHOT_DIR', 'public/reports'),

    // Xoá ảnh cũ hơn N ngày (lệnh report:clean-screenshots)
    'screenshot_retention_days' => (int) env('REPORT_SCREENSHOT_RETENTION_DAYS', 7),
];
