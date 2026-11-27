<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

/**
 * Mail báo cáo dashboard — ảnh chụp màn hình + bảng số liệu tóm tắt.
 * Xem App\Console\Commands\SendDashboardReport.
 *
 * `$kpi` là mảng `nhãn => giá trị` do `report_mail.kpi_provider` sinh ra
 * (xem App\Contracts\ReportKpiProvider). Rỗng thì view tự bỏ bảng số.
 */
class DashboardReport extends Mailable
{
    use Queueable, SerializesModels;

    /**
     * @param string                          $date            Ngày báo cáo (Y-m-d)
     * @param ?string                         $screenshotPath  Đường dẫn PNG, null nếu không chụp
     * @param array<string,string|int|float>  $kpi             Nhãn => giá trị
     * @param string                          $dashboardUrl    Link mở dashboard thật
     */
    public function __construct(
        public string $date,
        public ?string $screenshotPath,
        public array $kpi,
        public string $dashboardUrl,
    ) {
    }

    public function build(): self
    {
        $subject = str_replace(
            '{date}',
            $this->date,
            (string) config('report_mail.subject', 'Daily Report - {date}')
        );

        // Ảnh được nhúng NGAY TRONG VIEW qua $message->embed() — không gọi
        // $this->embed() ở đây vì Mailable::embed() không tự inline vào <img>.
        return $this->subject($subject)
            ->view('emails.dashboard-report')
            ->with([
                'date'           => $this->date,
                'screenshotPath' => $this->screenshotPath,
                'kpi'            => $this->kpi,
                'dashboardUrl'   => $this->dashboardUrl,
            ]);
    }
}
