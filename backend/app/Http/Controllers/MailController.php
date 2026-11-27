<?php

namespace App\Http\Controllers;

use App\Console\Commands\SendDashboardReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;

/**
 * MailController — kiểm tra và kích hoạt tay đường gửi mail.
 *
 * Endpoint:
 *   ?c=Mail&m=test&to=a@b.com          → gửi 1 mail trắng, xác nhận SMTP thông
 *   ?c=Mail&m=sendDashboard (POST)     → chạy report:send-daily ngay lập tức
 *
 * `Mail@test` nằm trong `api.public_routes` để dựng server xong là thử được
 * ngay, chưa cần IAM. Gỡ khỏi danh sách đó khi lên production — nó cho phép
 * người lạ bắt server gửi mail.
 */
class MailController extends Controller
{
    /** Gửi mail trắng để xác nhận cấu hình SMTP (.env MAIL_*) chạy được. */
    public function test(Request $request): JsonResponse
    {
        $to = $request->input('to') ?: config('report_mail.recipients');

        if (empty($to)) {
            return response()->json([
                'success' => false,
                'message' => 'Truyền ?to=email hoặc cấu hình REPORT_RECIPIENTS trong .env.',
            ], 422);
        }

        try {
            Mail::raw(
                'Mail test từ ' . config('app.name') . ' lúc ' . now()->toDateTimeString() . '.',
                fn ($m) => $m->to($to)->subject('[' . config('app.name') . '] Test mail')
            );
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'error'   => 'Mail Failed',
                'message' => $e->getMessage(),
                'mailer'  => config('mail.default'),
            ], 500);
        }

        return response()->json([
            'success' => true,
            'message' => 'Đã gửi tới ' . implode(', ', (array) $to) . '.',
            'mailer'  => config('mail.default'),
        ]);
    }

    /**
     * Chạy `report:send-daily` ngay — dùng khi cần gửi lại báo cáo của một
     * ngày cụ thể mà không cần vào SSH.
     */
    public function sendDashboard(Request $request): JsonResponse
    {
        $options = [];

        if ($date = $request->input('date')) {
            $options['--date'] = $date;
        }
        if ($to = $request->input('to')) {
            $options['--to'] = (array) $to;
        }
        if ($request->boolean('no_screenshot')) {
            $options['--no-screenshot'] = true;
        }

        $exit   = Artisan::call(SendDashboardReport::class, $options);
        $output = trim(Artisan::output());

        return response()->json([
            'success' => $exit === 0,
            'message' => $output !== '' ? $output : 'Không có output.',
        ], $exit === 0 ? 200 : 500);
    }
}
