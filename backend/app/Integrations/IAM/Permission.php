<?php

namespace App\Integrations\IAM;

class Permission
{
    /**
     * Lấy danh sách tên permission của user theo username.
     * Gọi IAM: POST ?c=PermissionController&m=getPermissionByUsername
     *
     * @param string      $username    Username của user cần lấy permissions
     * @param string|null $bearerToken JWT của request hiện tại để forward xuống IAM
     * @return string[]  Flat array tên permission, vd: ["mms.view", "mms.mr.planner"]
     */
    public function getByUsername(string $username, ?string $bearerToken = null): array
    {
        $result = api_request(
            'POST',
            '?c=PermissionController&m=getPermissionByUsername',
            ['username' => $username],
            [],
            $bearerToken
        );

        if ($result['status'] !== 200 || !is_array($result['body'])) {
            return [];
        }

        return $result['body'];
    }

    /**
     * Dead code — endpoint ?c=PermissionController&m=check không tồn tại trong IAM.
     * Giữ lại để tham khảo, không dùng.
     */
    public function check(string $userId, string $permission): bool
    {
        return false;
    }
}
