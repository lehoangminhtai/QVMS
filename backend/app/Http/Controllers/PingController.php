<?php

namespace App\Http\Controllers;

use App\Http\Traits\ResolvesActor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * PingController — endpoint mẫu, đồng thời là bộ đồ nghề kiểm tra pipeline.
 *
 * `?c=Ping&m=index` KHÔNG nằm trong `api.public_routes` nên nó là ví dụ sống
 * của một endpoint được bảo vệ: gọi mà không có token → 401. Dùng nó để kiểm
 * tra token/IAM đã nối đúng chưa trước khi viết endpoint nghiệp vụ đầu tiên.
 *
 * Xoá cả file này khi dự án đã có controller thật (nhớ gỡ khỏi ALLOWLIST).
 */
class PingController extends Controller
{
    use ResolvesActor;

    public function index(Request $request): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data'    => [
                'app'   => config('app.name'),
                'env'   => config('app.env'),
                'time'  => now()->toDateTimeString(),
                'actor' => $this->resolveActor($request),
                'flags' => [
                    'iam_auth'       => (bool) config('api.iam_auth_enabled'),
                    'iam_permission' => (bool) config('api.iam_permission_enabled'),
                    'otp'            => (bool) config('api.otp_enabled'),
                    'devtools'       => (bool) config('devtools.enabled'),
                ],
            ],
        ]);
    }
}
