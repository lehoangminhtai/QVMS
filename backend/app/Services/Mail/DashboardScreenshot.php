<?php

namespace App\Services\Mail;

use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\Process;

/**
 * Chụp một trang web thành PNG bằng Chrome headless — không cần Puppeteer/Node,
 * chỉ cần Chrome có sẵn trên máy chạy lệnh (`report_mail.chrome_path`).
 *
 * ⚠️ Trang cần chụp phải mở được KHÔNG CẦN ĐĂNG NHẬP: Chrome headless không
 * mang được Bearer token. Với dashboard nội bộ, cách làm đã dùng ở các dự án
 * trước là cho route đó vào `api.public_routes` và giữ nó CHỈ ĐỌC.
 */
class DashboardScreenshot
{
    /**
     * Chụp nhiều lần, giữ lại file LỚN NHẤT.
     *
     * Lý do (đúc kết từ dự án trước, đã verify bằng --dump-dom): biểu đồ dựng bằng CSS
     * animation có trạng thái đầu là `opacity: 0`. `--virtual-time-budget` chỉ
     * tua nhanh JS timer/network, KHÔNG tua đồng hồ animation của compositor,
     * nên Chrome lâu lâu chụp trúng lúc cột còn vô hình → ảnh thiếu biểu đồ mà
     * mọi thứ khác vẫn đúng. Ảnh lỗi luôn NHẸ HƠN hẳn ảnh đúng (ít mảng màu →
     * PNG nén nhỏ hơn), nên dùng dung lượng làm tín hiệu chọn.
     *
     * Cờ `--force-prefers-reduced-motion` GIẢM mạnh tần suất lỗi nhưng không
     * loại bỏ hoàn toàn — phải kết hợp với retry-chọn-file-lớn-nhất ở đây.
     *
     * @param  string $url       URL cần chụp
     * @param  string $slug      Phần tên file để nhận diện (vd ngày báo cáo)
     * @return ?string           Đường dẫn PNG tốt nhất, null nếu mọi lần đều hỏng
     */
    public function capture(string $url, string $slug): ?string
    {
        $dir = storage_path('app/' . trim((string) config('report_mail.screenshot_dir', 'public/reports'), '/'));

        if (!is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        $attempts = max(1, (int) config('report_mail.screenshot_capture_attempts', 3));
        $best     = null;
        $bestSize = -1;

        for ($i = 1; $i <= $attempts; $i++) {
            $path = $dir . DIRECTORY_SEPARATOR
                . 'dashboard-' . $slug . '_' . now()->format('His') . "_try{$i}.png";

            if (!$this->attempt($url, $path)) {
                continue;
            }

            $size = filesize($path);

            if ($size > $bestSize) {
                if ($best !== null) {
                    unlink($best);
                }
                $best     = $path;
                $bestSize = $size;
            } else {
                unlink($path);
            }
        }

        if ($best === null) {
            Log::error("DashboardScreenshot: chụp thất bại sau {$attempts} lần thử. URL: {$url}");
            return null;
        }

        // Bỏ hậu tố "_tryN" cho tên file gọn
        $final = preg_replace('/_try\d+(?=\.png$)/', '', $best);
        rename($best, $final);

        return $final;
    }

    private function attempt(string $url, string $imagePath): bool
    {
        $vtb = (int) config('report_mail.virtual_time_budget', 8000);

        $process = new Process([
            config('report_mail.chrome_path'),
            '--headless=new',
            '--disable-gpu',
            '--hide-scrollbars',
            '--force-device-scale-factor=' . config('report_mail.screenshot_scale_factor'),
            // Ép animation chạy gần như tức thời — xem docblock capture()
            '--force-prefers-reduced-motion',
            // Đợi mọi layer compositor vẽ xong trước khi chụp
            '--run-all-compositor-stages-before-draw',
            '--virtual-time-budget=' . $vtb,
            '--window-size=' . config('report_mail.window_size'),
            '--screenshot=' . $imagePath,
            $url,
        ]);

        $process->setTimeout(max(30, (int) ceil($vtb / 1000) + 20));
        $process->run();

        if (!$process->isSuccessful() || !file_exists($imagePath)) {
            Log::warning(
                'DashboardScreenshot: 1 lần thử thất bại. '
                . "exit={$process->getExitCode()} stderr={$process->getErrorOutput()}"
            );
            return false;
        }

        return true;
    }
}
