<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;

/**
 * Xoá ảnh chụp dashboard cũ hơn `report_mail.screenshot_retention_days` —
 * chạy sau report:send-daily mỗi ngày để thư mục ảnh không phình dần.
 *
 *   php artisan report:clean-screenshots
 */
class CleanOldDashboardReports extends Command
{
    protected $signature = 'report:clean-screenshots';

    protected $description = 'Xoá ảnh chụp dashboard cũ hơn số ngày cấu hình ở report_mail.screenshot_retention_days';

    public function handle(): int
    {
        $dir = storage_path('app/' . trim((string) config('report_mail.screenshot_dir', 'public/reports'), '/'));
        $days = (int) config('report_mail.screenshot_retention_days', 7);
        $cutoff = now()->subDays($days)->getTimestamp();

        $deleted = 0;
        foreach (glob($dir . DIRECTORY_SEPARATOR . 'dashboard-*.png') ?: [] as $file) {
            if (filemtime($file) < $cutoff) {
                unlink($file);
                $deleted++;
            }
        }

        $this->info("Đã xoá $deleted ảnh cũ hơn $days ngày.");

        return self::SUCCESS;
    }
}
