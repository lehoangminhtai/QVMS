<?php

namespace App\Console\Commands;

use App\Contracts\ReportKpiProvider;
use App\Mail\DashboardReport;
use App\Services\Mail\DashboardScreenshot;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Chụp màn hình dashboard rồi gửi mail báo cáo cho danh sách người nhận cấu
 * hình ở config/report_mail.php.
 *
 *   php artisan report:send-daily
 *   php artisan report:send-daily --date=2026-08-09
 *   php artisan report:send-daily --no-screenshot     (chỉ gửi bảng số)
 *
 * Đặt lịch chạy trong routes/console.php:
 *   Schedule::command('report:send-daily')->dailyAt('06:00');
 */
class SendDashboardReport extends Command
{
    protected $signature = 'report:send-daily
                            {--date= : Ngày báo cáo Y-m-d, mặc định hôm qua}
                            {--to=* : Ghi đè danh sách người nhận}
                            {--no-screenshot : Bỏ qua bước chụp màn hình}';

    protected $description = 'Chụp dashboard và gửi mail báo cáo';

    public function handle(DashboardScreenshot $screenshot): int
    {
        $date = $this->option('date') ?: Carbon::yesterday()->toDateString();

        $recipients = $this->option('to') ?: config('report_mail.recipients');
        if (empty($recipients)) {
            $this->error('Chưa cấu hình REPORT_RECIPIENTS — không có ai để gửi.');
            Log::error("report:send-daily [$date] bỏ qua: chưa cấu hình recipients.");
            return self::FAILURE;
        }

        $dashboardUrl = rtrim((string) config('report_mail.dashboard_base_url'), '/')
            . config('report_mail.dashboard_route');

        // ----- Ảnh chụp -----
        $imagePath = null;
        if (!$this->option('no-screenshot')) {
            $imagePath = $screenshot->capture($dashboardUrl, $date);

            if ($imagePath === null) {
                $this->error('Chụp màn hình thất bại — xem storage/logs.');
                return self::FAILURE;
            }
        }

        // ----- Số liệu tóm tắt (tuỳ dự án, có thể không có) -----
        try {
            $kpi = $this->resolveKpi($date);
        } catch (\Throwable $e) {
            $this->error('Lấy số liệu thất bại: ' . $e->getMessage());
            Log::error("report:send-daily [$date] lấy số liệu thất bại: {$e->getMessage()}");
            return self::FAILURE;
        }

        // ----- Gửi -----
        try {
            Mail::to($recipients)->send(new DashboardReport($date, $imagePath, $kpi, $dashboardUrl));
        } catch (\Throwable $e) {
            $this->error('Gửi mail thất bại: ' . $e->getMessage());
            Log::error("report:send-daily [$date] gửi mail thất bại: {$e->getMessage()}");
            return self::FAILURE;
        }

        $this->info("Đã gửi báo cáo ngày $date tới " . implode(', ', (array) $recipients));
        Log::info("report:send-daily [$date] gửi thành công tới " . implode(', ', (array) $recipients));

        return self::SUCCESS;
    }

    /** @return array<string,string|int|float> */
    private function resolveKpi(string $date): array
    {
        $class = config('report_mail.kpi_provider');

        if (!$class) {
            return [];
        }

        $provider = app($class);

        if (!$provider instanceof ReportKpiProvider) {
            throw new \RuntimeException($class . ' phải implement ' . ReportKpiProvider::class);
        }

        return $provider->kpi($date);
    }
}
