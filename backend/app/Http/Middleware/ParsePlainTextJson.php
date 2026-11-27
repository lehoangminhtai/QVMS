<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class ParsePlainTextJson
{
    public function handle(Request $request, Closure $next)
    {
        if (str_contains($request->header('Content-Type'), 'text/plain')) {
            $decoded = json_decode($request->getContent(), true);

            if (is_array($decoded)) {
                // Merge vào request data để FormRequest có thể đọc được
                $request->merge($decoded);
                
                // (Tùy chọn) Ép kiểu về JSON để Laravel xử lý chuẩn
                $request->headers->set('Content-Type', 'application/json'); 
            }
        }

        return $next($request);
    }
}