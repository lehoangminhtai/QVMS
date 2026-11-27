<?php

namespace App\Http\Traits;

/**
 * Đối chiếu "Controller@method" của request hiện tại với danh sách endpoint
 * công khai ở `config('api.public_routes')`.
 *
 * Dùng chung bởi IamAuthMiddleware (bỏ qua verify token) và
 * IamPermissionMiddleware (bỏ qua check quyền) — một danh sách, hai nơi đọc,
 * không còn cảnh sửa một chỗ quên chỗ kia. `matchesRouteList()` đọc được cả các
 * danh sách khác cùng định dạng (`api.otp_routes`).
 */
trait MatchesPublicRoutes
{
    protected function isPublicRoute(?string $controller, ?string $method): bool
    {
        return $this->matchesRouteList('api.public_routes', $controller, $method);
    }

    protected function matchesRouteList(string $configKey, ?string $controller, ?string $method): bool
    {
        if (!$controller || !$method) {
            return false;
        }

        foreach ((array) config($configKey, []) as $pattern) {
            [$pc, $pm] = array_pad(explode('@', (string) $pattern, 2), 2, '');

            if (strcasecmp($pc, $controller) !== 0) {
                continue;
            }

            if ($pm === '*' || strcasecmp($pm, $method) === 0) {
                return true;
            }
        }

        return false;
    }
}
