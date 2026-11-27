<?php

namespace App\Services\Iam;

use App\Exceptions\ApiException;
use Illuminate\Support\Facades\Cache;

/**
 * "User này có được vào DTS không" — quyền DUY NHẤT của hệ, giống App VCM.
 *
 * Bên IAM chỉ khai báo MỘT endpoint: `{api.endpoint_prefix}{api.access_endpoint}`
 * (mặc định `/dts/backend/?c=User&m=access`), gắn vào một permission và role.
 * User có role đó thì dùng được mọi chức năng; không phải khai báo từng endpoint.
 *
 * Tra theo USERNAME qua IAM `getApiByUsername` chứ không theo role trong JWT:
 * token sống 60 ngày nên role trong đó có thể đã cũ, còn tra ở đây thì gỡ role
 * khỏi user hay gỡ permission khỏi role đều có hiệu lực ngay (sau tối đa
 * `api.access_cache_seconds`).
 */
class AccessChecker
{
    public function endpoint(): string
    {
        return config('api.endpoint_prefix') . config('api.access_endpoint');
    }

    /**
     * @throws ApiException `iam_unavailable` khi IAM không trả lời được —
     *                      không đoán "có" hay "không" khi IAM chết.
     */
    public function allows(string $username): bool
    {
        if (trim($username) === '') {
            return false;
        }

        $ttl = (int) config('api.access_cache_seconds', 0);
        $key = 'iam:access:' . sha1($this->endpoint() . '|' . $username);

        if ($ttl > 0 && Cache::get($key) === true) {
            return true;
        }

        $allowed = in_array($this->endpoint(), $this->fetchEndpoints($username), true);

        // Chỉ nhớ kết quả "được vào": vừa cấp quyền bên IAM là vào được ngay,
        // còn gỡ quyền thì có hiệu lực sau tối đa $ttl giây.
        if ($allowed && $ttl > 0) {
            Cache::put($key, true, $ttl);
        }

        return $allowed;
    }

    /** @return string[] mọi endpoint mà các role của user này được gọi */
    protected function fetchEndpoints(string $username): array
    {
        $result = api_request('POST', '?c=ApiController&m=getApiByUsername', ['username' => $username]);

        if ($result['status'] !== 200 || !is_array($result['body'])) {
            throw new ApiException('iam_unavailable', 'Không kiểm tra được quyền truy cập với IAM.', 502);
        }

        return array_values(array_filter($result['body'], 'is_string'));
    }
}
