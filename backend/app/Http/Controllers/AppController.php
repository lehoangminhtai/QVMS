<?php

namespace App\Http\Controllers;

use App\Services\Auth\UserService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Khởi động FE: người đang đăng nhập (role mới nhất). Danh mục KHÔNG gửi trước — mỗi ô chọn hỏi Task@options khi mở. */
class AppController extends Controller
{
    public function bootstrap(Request $request, UserService $users): JsonResponse
    {
        $id = $request->attributes->get('auth_context')?->userId;
        $user = $id ? $users->find($id) : null;

        return response()->json(['success' => true, 'data' => [
            'user' => $user ? $users->present($user) : null,
        ]]);
    }
}
