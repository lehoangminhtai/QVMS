<?php

namespace App\Services\Iam;

use App\Integrations\IAM\IAM;
use Illuminate\Support\Facades\Cache;

/**
 * Tra **UUID → tên hiển thị** qua IAM.
 *
 * Quy ước chung của base: cột `created_by`/`updated_by` lưu **UUID** của tài
 * khoản IAM (`sub` trong JWT); API đọc trả thêm `*_fullname` do class này tra ra.
 *
 * ───────── Ba lớp giảm tải, vì IAM chỉ tra được TỪNG uuid MỘT ─────────
 * `IAM\User::getByIds()` gọi `?c=UserController&m=getUserWithRoles&uuid=…` —
 * không có endpoint tra hàng loạt. Một endpoint index trả 500 dòng mà tra thẳng
 * sẽ thành 500 lượt HTTP. Chặn lại bằng:
 *
 *   1. **Memo trong request** — mỗi uuid chỉ tra một lần cho cả trang danh sách.
 *      Thực tế một trang chỉ có vài người tạo đơn, nên còn 1–5 lượt gọi.
 *   2. **Cache `iam:user:{uuid}:fullname`** (30 phút) — dùng lại giữa các request.
 *      Người đổi tên bên IAM thì chậm nhất 30 phút sau mới thấy ở đây.
 *   3. **Fail-safe**: IAM lỗi/không phản hồi → trả `null`, KHÔNG ném exception.
 *      Bảng công đơn vẫn xem được khi IAM chết, chỉ mất cột tên.
 *
 * ───────── Giá trị KHÔNG phải uuid thì trả nguyên ─────────
 * Dữ liệu cũ hoặc seed hay để `created_by = 'admin'`, `'import'`, `'system'`.
 * Chúng không tra được và cũng không nên tra — `fullname()` nhận ra không phải
 * UUID thì trả lại chính chuỗi đó, FE hiển thị được ngay mà không cần biết dòng
 * nào cũ dòng nào mới.
 *
 * ⚠️ `api_request()` dùng curl thô nên **không `Http::fake()` được** — nhánh tra
 * IAM thật không có test tự động. Test chỉ phủ được phần đoán UUID, memo và
 * fail-safe.
 */
class UserDirectory
{
    private const CACHE_TTL_MINUTES = 30;

    /** @var array<string,?string> memo trong một request */
    private array $memo = [];

    /**
     * @param  ?string  $identifier  UUID trong `created_by`/`updated_by`
     * @return ?string  Tên hiển thị; chuỗi gốc nếu không phải UUID; null nếu tra không ra
     */
    public function fullname(?string $identifier): ?string
    {
        $identifier = $identifier === null ? null : trim($identifier);

        if ($identifier === null || $identifier === '') {
            return null;
        }

        // Không phải UUID (dữ liệu cũ / seed) — trả nguyên, xem docblock
        if (!$this->looksLikeUuid($identifier)) {
            return $identifier;
        }

        // Cờ tắt (bộ test, hoặc IAM quá tải) — trả nguyên uuid, không gọi IAM
        if (!config('api.iam_user_lookup_enabled', true)) {
            return $identifier;
        }

        if (array_key_exists($identifier, $this->memo)) {
            return $this->memo[$identifier];
        }

        // Bọc trong mảng để cache được cả kết quả RỖNG: `Cache::remember` trả
        // null thì lần sau `Cache::get` cũng ra null và bị coi là miss → nã lại
        // IAM mỗi request. Đo thật: một uuid tra không ra tốn ~766ms.
        $cached = Cache::remember(
            "iam:user:{$identifier}:fullname",
            now()->addMinutes(self::CACHE_TTL_MINUTES),
            fn () => ['name' => $this->fetch($identifier)]
        );

        return $this->memo[$identifier] = $cached['name'] ?? null;
    }

    /** Nạp sẵn nhiều uuid một lượt — gọi trước khi map cả trang danh sách. */
    public function warm(array $identifiers): void
    {
        foreach (array_unique(array_filter($identifiers)) as $identifier) {
            $this->fullname($identifier);
        }
    }

    /**
     * Fail-safe: mọi lỗi IAM đều thành `null`. Endpoint ĐỌC không được sập chỉ
     * vì không tra được tên.
     */
    private function fetch(string $uuid): ?string
    {
        try {
            $user = IAM::user()->getByIds($uuid, request()?->bearerToken());
        } catch (\Throwable) {
            return null;
        }

        if (!$user) {
            return null;
        }

        $fullname = trim((string) ($user->fullname ?? ''));

        return $fullname !== '' ? $fullname : (trim((string) ($user->username ?? '')) ?: null);
    }

    /** UUID chuẩn 8-4-4-4-12. */
    private function looksLikeUuid(string $value): bool
    {
        return (bool) preg_match(
            '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i',
            $value
        );
    }
}
