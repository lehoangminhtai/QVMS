<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use App\Http\Middleware\Cors;
use App\Http\Middleware\QueryRouteMiddleware;
use App\Http\Middleware\QvmsAuthMiddleware;
use App\Http\Middleware\IamPermissionMiddleware;
use App\Http\Middleware\RequireOtpMiddleware;
use App\Http\Middleware\DispatchMiddleware;

/*
|--------------------------------------------------------------------------
| Pipeline của backend C&M
|--------------------------------------------------------------------------
| Cả 6 middleware đều là GLOBAL và chạy THEO ĐÚNG THỨ TỰ này, trước khi router
| kịp match — vì DispatchMiddleware trả response luôn, không đi tiếp tới route.
|
|   Cors                    → preflight + header CORS (config/cors.php)
|   QueryRouteMiddleware    → đọc ?c= &m= vào request attributes
|   QvmsAuthMiddleware      → verify JWT của QVMS, đọc user + role từ DB, chặn theo api.role_routes
|   IamPermissionMiddleware → hỏi IAM: user này có quyền vào QVMS không
|   RequireOtpMiddleware    → bắt mã OTP cho thao tác lưu/xoá (api.otp_routes)
|   DispatchMiddleware      → đối chiếu ALLOWLIST rồi gọi Controller@method
|
| Cả hai middleware IAM đều có kill switch riêng ở config/api.php nên KHÔNG cần
| comment out ở đây: `IAM_PERMISSION_ENABLED=false` (mặc định) là đủ để bypass
| khi bảng `apis` bên IAM chưa seed endpoint của dự án.
*/

return Application::configure(basePath: dirname(__DIR__))

    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // Đứng sau reverse proxy kết thúc HTTPS (vd: proxy của NAS) thì PHP chỉ thấy
        // http — tin header X-Forwarded-Proto để request()->isSecure() vẫn đúng.
        $middleware->trustProxies(at: '*', headers: Request::HEADER_X_FORWARDED_PROTO);

        // Dữ liệu QVMS giữ nguyên chuỗi gốc của Excel (vd "VAL-VN-26022 ", "DD 60,  4ct"):
        // không trim input của các endpoint nghiệp vụ.
        \Illuminate\Foundation\Http\Middleware\TrimStrings::skipWhen(
            fn (Request $request) => in_array($request->query('c'), ['Task', 'Master'], true)
        );

        $middleware->append(Cors::class);
        $middleware->append(QueryRouteMiddleware::class);
        $middleware->append(QvmsAuthMiddleware::class); // đăng nhập nội bộ QVMS (thay IAM)
        $middleware->append(IamPermissionMiddleware::class);
        $middleware->append(RequireOtpMiddleware::class);
        $middleware->append(DispatchMiddleware::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        //
    })->create();
