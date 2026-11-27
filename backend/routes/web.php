<?php

use Illuminate\Support\Facades\Route;

/*
| Backend-only: không có view ở đây. Mọi request có ?c=&m= đã được
| DispatchMiddleware (global middleware, chạy TRƯỚC khi router match) trả lời;
| route dưới đây chỉ nhắc cách gọi cho ai lỡ vào bằng trình duyệt.
|
| Nếu dự án cần trang Blade render server-side (dashboard nội bộ, form demo),
| khai báo ở đây và nhớ set `cm_skip` để hai middleware IAM bỏ qua chúng.
*/
Route::any('/{path?}', function () {
    return response()->json([
        'success' => false,
        'error'   => 'Bad Request',
        'message' => 'Use ?c=Controller&m=method query parameters.',
    ], 400);
})->where('path', '.*');
