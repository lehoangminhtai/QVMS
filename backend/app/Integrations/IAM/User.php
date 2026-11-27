<?php

namespace App\Integrations\IAM;

class User
{
    /**
     * Lấy thông tin user + roles theo UUID từ IAM.
     * Gọi endpoint: GET ?c=UserController&m=getUserWithRoles&uuid={uuid}
     *
     * @param string      $uuid         UUID của user cần lấy
     * @param string|null $bearerToken  JWT của request hiện tại để forward xuống IAM
     * @return object|null              Object với {uuid, username, email, department_id, roles[]}
     *                                  hoặc null nếu không tìm thấy / IAM lỗi
     */
    public function getByIds(string $uuid, ?string $bearerToken = null): ?object
    {
        $result = api_request(
            'GET',
            '?c=UserController&m=getUserWithRoles&uuid=' . urlencode($uuid),
            [],
            [],
            $bearerToken
        );

        if ($result['status'] !== 200 || empty($result['body'])) {
            return null;
        }

        return (object) $result['body'];
    }

    /**
     * Tìm user trên IAM cho ô chọn người. Chỉ trả các trường cần hiển thị.
     * Gọi endpoint: GET ?c=UserController&m=getAllUsers
     *
     * @return array<int,array{uuid:string,username:string,employeeId:?string,name:string}>|null null = IAM lỗi
     */
    public function search(string $term, int $limit, ?string $bearerToken = null): ?array
    {
        $query = ['limit' => $limit, 'page' => 1];

        if (trim($term) !== '') {
            $query['search'] = trim($term);
        }

        $result = api_request('GET', '?c=UserController&m=getAllUsers', $query, [], $bearerToken);

        if ($result['status'] !== 200 || !is_array($result['body']['data'] ?? null)) {
            return null;
        }

        return array_map(function (array $user) {
            $fullname = trim((string) ($user['fullname'] ?? ''));

            return [
                'uuid'       => (string) $user['user_uuid'],
                'username'   => (string) $user['username'],
                'employeeId' => $user['employee_id'] ?? null,
                // fullname thường trống trên IAM — khi đó dùng username.
                'name'       => $fullname !== '' ? $fullname : (string) $user['username'],
            ];
        }, $result['body']['data']);
    }
}
