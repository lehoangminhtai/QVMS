<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Cors — xử lý preflight + header CORS cho API C&M.
 *
 * Tự viết thay vì dùng package `fruitcake/laravel-cors` vì request C&M không đi
 * qua nhóm middleware `api` của Laravel (DispatchMiddleware gọi thẳng controller).
 *
 * Danh sách origin lấy từ `config/cors.php` → sửa origin KHÔNG cần sửa file này.
 * Đặt `CORS_ALLOWED_ORIGINS=*` trong .env để mở hết (chỉ nên dùng khi dev).
 */
class Cors
{
    public function handle(Request $request, Closure $next)
    {
        $origin  = $request->headers->get('Origin');
        $allowed = $this->isAllowed($origin);

        // Preflight — trả lời ngay, không cho đi tiếp vào pipeline.
        if ($request->getMethod() === 'OPTIONS') {
            if ($origin && $allowed) {
                return response()->noContent(204)->withHeaders($this->headers($origin));
            }

            return response()->noContent(204);
        }

        if ($origin && !$allowed) {
            return response('CORS not allowed', 403);
        }

        $response = $next($request);

        foreach ($this->headers($origin) as $key => $value) {
            $response->headers->set($key, $value);
        }

        return $response;
    }

    /** Origin rỗng (curl, server-to-server, cùng origin) luôn cho qua. */
    private function isAllowed(?string $origin): bool
    {
        if (!$origin) {
            return true;
        }

        $allowedOrigins = (array) config('cors.allowed_origins', []);

        if (in_array('*', $allowedOrigins, true)) {
            return true;
        }

        if (in_array($origin, $allowedOrigins, true)) {
            return true;
        }

        foreach ((array) config('cors.allowed_origins_patterns', []) as $pattern) {
            if (preg_match($pattern, $origin)) {
                return true;
            }
        }

        return false;
    }

    /** @return array<string,string> */
    private function headers(?string $origin): array
    {
        $headers = [
            'Access-Control-Allow-Methods' => implode(', ', (array) config('cors.allowed_methods', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])),
            'Access-Control-Allow-Headers' => 'Content-Type, Authorization, X-Requested-With, Accept, X-Client-Date', // X-Client-Date: the user's local date (App\Support\ClientDate)
            'Access-Control-Max-Age'       => (string) config('cors.max_age', 0),
        ];

        if ($exposed = (array) config('cors.exposed_headers', [])) {
            $headers['Access-Control-Expose-Headers'] = implode(', ', $exposed);
        }

        if ($origin) {
            $headers['Access-Control-Allow-Origin'] = $origin;

            if (config('cors.supports_credentials', false)) {
                $headers['Access-Control-Allow-Credentials'] = 'true';
            }
        }

        return $headers;
    }
}
