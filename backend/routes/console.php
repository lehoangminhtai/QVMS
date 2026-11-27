<?php

use Illuminate\Support\Facades\Schedule;

/*
|--------------------------------------------------------------------------
| Lịch chạy nền
|--------------------------------------------------------------------------
| Cần MỘT cron duy nhất trên server trỏ vào scheduler của Laravel:
|
|   * * * * * cd /path/to/backend && php artisan schedule:run >> /dev/null 2>&1
|
| Trên Windows: Task Scheduler chạy mỗi phút `php artisan schedule:run`.
|
| Bỏ comment khi dự án cần gửi báo cáo hằng ngày (xem config/report_mail.php).
*/

// Schedule::command('report:send-daily')->dailyAt('06:00');
// Schedule::command('report:clean-screenshots')->dailyAt('06:30');
