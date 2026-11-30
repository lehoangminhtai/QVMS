<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * DispatchMiddleware — điểm vào duy nhất của API.
 *
 * Đọc `?c=Controller&m=method` (do QueryRouteMiddleware đặt vào request
 * attributes), đối chiếu ALLOWLIST, rồi gọi thẳng
 * `App\Http\Controllers\{c}Controller@{m}` qua container. KHÔNG dùng
 * Laravel router → không cần khai báo route cho từng endpoint.
 *
 * ⚠️ ALLOWLIST là hàng rào bảo mật, không phải bảng mục lục cho vui: method
 * nào KHÔNG có ở đây thì gọi không tới, kể cả khi controller có method đó.
 * Thêm endpoint mới = thêm 1 dòng ở đây.
 */
class DispatchMiddleware
{
    /**
     * Security Allowlist
     * Map tên Controller → danh sách method được phép gọi.
     *
     * @var array<string, string[]>
     */
    private const ALLOWLIST = [
        // Đăng nhập nội bộ QVMS (email + mật khẩu), xem AuthController
        'Auth' => ['login', 'me', 'changePassword'],

        // Endpoint kiểm tra pipeline (không chạm DB) — các test hạ tầng dùng
        'Ping' => ['index'],

        // Gửi mail — kiểm tra cấu hình SMTP + gửi báo cáo dashboard thủ công
        'Mail' => ['test', 'sendDashboard'],

        // --- Dev tool: duyệt/sửa/tải file qua web (public, KHÔNG qua IAM) ---
        'Check' => ['index', 'tree', 'file', 'save', 'download'],

        // --- Dev tool: xem/thêm/sửa/xoá dữ liệu DB qua web (public, KHÔNG qua IAM) ---
        'Db' => [
            'index', 'tables', 'structure', 'ddl', 'data', 'exportCsv', 'dumpSql',
            'query', 'countRows', 'truncate', 'deleteRows',
            'rowByKey', 'insertRow', 'updateRow', 'deleteRow', 'undo',
        ],

        // ▼▼▼ Endpoint nghiệp vụ QVMS ▼▼▼
        'App'    => ['bootstrap'], // user + master data in one call
        'Task'   => ['index', 'options', 'show', 'gantt', 'dashboard', 'store', 'update', 'updateDates', 'destroy', 'submit', 'approval', 'move', 'import', 'importCheck', 'reset'],
        'Master' => ['index', 'counts', 'list', 'store', 'rename', 'destroy', 'setItemType'],
        'Mark'   => ['index', 'store', 'update', 'destroy'], // ngày quan trọng (Critical) trên Gantt
        'User'   => ['index', 'store', 'update', 'destroy'], // quản lý tài khoản (ADMIN)
    ];

    /** Controller thuộc nhóm dev tool — tắt cả cụm bằng `devtools.enabled`. */
    private const DEVTOOL_CONTROLLERS = ['Check', 'Db'];

    public function handle(Request $request, Closure $next): Response
    {
        $c = $request->attributes->get('route_controller');
        $m = $request->attributes->get('route_method');

        if (!$c || !$m) {
            return $next($request);
        }

        // Kill switch dev tool — tắt ở production, xem config/devtools.php
        if (in_array($c, self::DEVTOOL_CONTROLLERS, true) && !config('devtools.enabled')) {
            return response()->json([
                'success' => false,
                'error'   => 'Forbidden',
                'message' => 'Dev tools đã tắt ở môi trường này (DEVTOOLS_ENABLED=false).',
            ], 403);
        }

        // Security: allowlist check
        $allowedMethods = self::ALLOWLIST[$c] ?? [];
        if (!in_array($m, $allowedMethods, true)) {
            return response()->json([
                'success' => false,
                'error'   => 'Forbidden',
                'message' => "The method {$c}@{$m} is not in the allowlist.",
            ], 403);
        }

        // Block magic methods
        if (str_starts_with($m, '__')) {
            return response()->json([
                'success' => false,
                'error'   => 'Forbidden',
                'message' => 'Access to magic methods is prohibited.',
            ], 403);
        }

        // Resolve and dispatch
        $controllerClass = "App\\Http\\Controllers\\{$c}Controller";

        if (!class_exists($controllerClass) || !method_exists($controllerClass, $m)) {
            return response()->json([
                'success' => false,
                'error'   => 'Not Found',
                'message' => "The endpoint {$c}@{$m} could not be resolved.",
            ], 404);
        }

        try {
            $response = app()->call("{$controllerClass}@{$m}");

            if ($response instanceof \Symfony\Component\HttpFoundation\Response) {
                return $response;
            }
            if (method_exists($response, 'response')) {
                return $response->response();
            }
            return response()->json($response);

        } catch (\App\Exceptions\ApiException $e) {
            return $e->toResponse();

        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'error'   => 'Validation Error',
                'errors'  => $e->errors(),
            ], 422);

        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'error'   => 'Internal Server Error',
                'message' => $e->getMessage(),
                'trace'   => config('app.debug') ? $e->getTraceAsString() : null,
            ], 500);
        }
    }
}
