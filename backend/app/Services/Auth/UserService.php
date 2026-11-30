<?php

namespace App\Services\Auth;

use App\Exceptions\ApiException;
use App\Exceptions\SessionException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/**
 * Tài khoản QVMS. Role cộng dồn (một người có thể vừa WORKER vừa APPROVER):
 *   VIEWER   — chỉ xem
 *   WORKER   — tạo / sửa task, kéo lịch Gantt, sắp xếp hàng
 *   APPROVER — ký duyệt (chỉ dòng của chính mình)
 *   ADMIN    — toàn quyền: xoá, import, danh mục, quản lý user
 */
class UserService
{
    public const ROLES = ['VIEWER', 'WORKER', 'APPROVER', 'ADMIN'];
    public const TABLE = 'users';

    /** @return array<int,array<string,mixed>> `$q` tìm theo tên / email ở server. */
    public function all(string $q = ''): array
    {
        $usage = DB::table('task_approvals')->select('approver', DB::raw('COUNT(DISTINCT task_id) AS n'))->groupBy('approver')->pluck('n', 'approver');
        $owned = DB::table('validation_tasks')->whereNotNull('document_owner')->select('document_owner', DB::raw('COUNT(*) AS n'))->groupBy('document_owner')->pluck('n', 'document_owner');

        $like = '%' . addcslashes(trim($q), '%_\\') . '%';

        return DB::table(self::TABLE)
            ->when(trim($q) !== '', fn ($x) => $x->where(fn ($w) => $w->where('name', 'like', $like)->orWhere('email', 'like', $like)))
            ->orderBy('sort_order')->orderBy('name')->get()
            ->map(fn ($u) => $this->present($u) + ['approvals' => (int) ($usage[$u->name] ?? 0), 'ownedTasks' => (int) ($owned[$u->name] ?? 0)])
            ->all();
    }

    public function find(string $id): ?object
    {
        return DB::table(self::TABLE)->where('id', $id)->first();
    }

    /** Tên mọi user đang hoạt động — lựa chọn Document Owner. */
    public function activeNames(): array
    {
        return DB::table(self::TABLE)->where('active', true)->orderBy('name')->pluck('name')->all();
    }

    /** Tên người duyệt (user APPROVER đang hoạt động) theo thứ tự cột. */
    public function approverNames(): array
    {
        return DB::table(self::TABLE)->where('active', true)->whereJsonContains('roles', 'APPROVER')
            ->orderBy('sort_order')->orderBy('name')->pluck('name')->all();
    }

    public function create(array $in): array
    {
        $this->assertUnique($in['name'], $in['email'] ?? null);
        $id = (string) Str::uuid();
        DB::table(self::TABLE)->insert([
            'id'         => $id,
            'name'       => $in['name'],
            'email'      => $this->email($in['email'] ?? null),
            'password'   => !empty($in['password']) ? Hash::make($in['password']) : null,
            'roles'      => json_encode(self::cleanRoles($in['roles'] ?? [])),
            'active'     => (bool) ($in['active'] ?? true),
            'sort_order' => (int) DB::table(self::TABLE)->max('sort_order') + 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $this->present($this->find($id));
    }

    /** `$selfId` = người đang thao tác: không được tự khoá / tự bỏ quyền ADMIN của mình. */
    public function update(string $id, array $in, ?string $selfId): array
    {
        $u = $this->find($id) ?? throw new ApiException('not_found', 'Không tìm thấy người dùng.', 404);
        $this->assertUnique($in['name'], $in['email'] ?? null, $id);
        $roles = self::cleanRoles($in['roles'] ?? []);
        $active = (bool) ($in['active'] ?? true);

        if ($id === $selfId && (!$active || !in_array('ADMIN', $roles, true))) {
            throw new ApiException('self_lockout', 'Không thể tự khoá hoặc tự bỏ quyền Admin của chính mình.', 422);
        }
        if (in_array('ADMIN', self::roles($u), true) && (!$active || !in_array('ADMIN', $roles, true))) {
            $this->assertAnotherAdmin($id);
        }

        $fields = [
            'name'       => $in['name'],
            'email'      => $this->email($in['email'] ?? null),
            'roles'      => json_encode($roles),
            'active'     => $active,
            'updated_at' => now(),
        ];
        $revoke = !$active && $u->active;
        if (!empty($in['password'])) {
            $fields['password'] = Hash::make($in['password']);
            $revoke = true;
        }

        DB::transaction(function () use ($id, $u, $fields, $revoke) {
            DB::table(self::TABLE)->where('id', $id)->update($fields + ($revoke ? ['token_version' => $u->token_version + 1] : []));
            if ($fields['name'] !== $u->name) {
                DB::table('task_approvals')->where('approver', $u->name)->update(['approver' => $fields['name']]);
                DB::table('validation_tasks')->where('document_owner', $u->name)->update(['document_owner' => $fields['name']]);
            }
        });

        return $this->present($this->find($id));
    }

    /**
     * Còn được task dùng (người duyệt / Document Owner) thì 409, trừ khi `$cascade`:
     * gỡ cột duyệt + chữ ký của người này và bỏ trống Document Owner — task giữ nguyên.
     */
    public function destroy(string $id, bool $cascade, ?string $selfId): int
    {
        $u = $this->find($id) ?? throw new ApiException('not_found', 'Không tìm thấy người dùng.', 404);
        if ($id === $selfId) {
            throw new ApiException('self_lockout', 'Không thể tự xoá tài khoản của chính mình.', 422);
        }
        if (in_array('ADMIN', self::roles($u), true)) {
            $this->assertAnotherAdmin($id);
        }
        $used = DB::table('validation_tasks')
            ->where('document_owner', $u->name)
            ->orWhereIn('id', DB::table('task_approvals')->where('approver', $u->name)->select('task_id'))
            ->count();
        if ($used > 0 && !$cascade) {
            throw new ApiException('in_use', "Người này có trong {$used} task.", 409);
        }
        DB::transaction(function () use ($id, $u) {
            DB::table('task_approvals')->where('approver', $u->name)->delete();
            DB::table('validation_tasks')->where('document_owner', $u->name)->update(['document_owner' => null, 'updated_at' => now()]);
            DB::table(self::TABLE)->where('id', $id)->delete();
        });

        return $used;
    }

    /**
     * Người duyệt / Document Owner xuất hiện trong dữ liệu import/seed mà chưa có user → tạo user
     * với `$role` (chưa có email/mật khẩu). User đã có thì giữ nguyên, riêng người duyệt được thêm role APPROVER.
     */
    public function ensureUser(string $name, string $role): void
    {
        if (trim($name) === '') {
            return;
        }
        $u = DB::table(self::TABLE)->where('name', $name)->first();
        if (!$u) {
            $this->create(['name' => $name, 'roles' => [$role]]);
        } elseif ($role === 'APPROVER' && !in_array('APPROVER', self::roles($u), true)) {
            DB::table(self::TABLE)->where('id', $u->id)->update(['roles' => json_encode(self::cleanRoles([...self::roles($u), 'APPROVER']))]);
        }
    }

    /** Admin đầu tiên từ .env (QVMS_ADMIN_EMAIL / QVMS_ADMIN_PASSWORD). Không ghi đè nếu đã có. */
    public function ensureAdmin(?string $email, ?string $password): ?string
    {
        if (!$email || !$password || DB::table(self::TABLE)->where('email', $email)->exists()) {
            return null;
        }
        $name = 'Administrator';
        while (DB::table(self::TABLE)->where('name', $name)->exists()) {
            $name .= '_';
        }

        return $this->create(['name' => $name, 'email' => $email, 'password' => $password, 'roles' => ['ADMIN']])['id'];
    }

    // ---- authentication -------------------------------------------------

    /** @return array{token:string,expiresAt:string,user:array} */
    public function login(string $email, string $password): array
    {
        $u = DB::table(self::TABLE)->where('email', $email)->first();
        if (!$u || !$u->password || !Hash::check($password, $u->password)) {
            throw new ApiException('invalid_credentials', 'Email hoặc mật khẩu không đúng.', 401);
        }
        if (!$u->active) {
            throw new ApiException('account_disabled', 'Tài khoản đã bị khoá.', 403);
        }
        DB::table(self::TABLE)->where('id', $u->id)->update(['last_login_at' => now()]);

        return $this->issue($this->find($u->id));
    }

    public function changePassword(string $id, string $current, string $new): array
    {
        $u = $this->find($id) ?? throw new ApiException('not_found', 'Không tìm thấy người dùng.', 404);
        if (!$u->password || !Hash::check($current, $u->password)) {
            throw new ApiException('invalid_password', 'Mật khẩu hiện tại không đúng.', 422);
        }
        DB::table(self::TABLE)->where('id', $id)->update([
            'password'      => Hash::make($new),
            'token_version' => $u->token_version + 1, // đăng xuất các phiên khác
            'updated_at'    => now(),
        ]);

        return $this->issue($this->find($id));
    }

    /**
     * Verify token → user còn hoạt động, đúng token_version.
     * Token sai / hết hạn / bị thu hồi → SessionException (401). Lỗi DB… KHÔNG bắt ở đây: middleware trả 503,
     * người dùng không bị đăng xuất chỉ vì máy chủ DB chập chờn.
     *
     * @return array{0:object,1:array} [user, payload]
     */
    public function fromToken(string $token): array
    {
        // Thread-safe PHP (XAMPP/Apache trên Windows) + .env chưa cache: dưới nhiều request song song, env() có lúc
        // trả rỗng → secret rỗng → chữ ký "sai" → 401 → người dùng bị đăng xuất oan. Secret rỗng = lỗi máy chủ
        // (middleware trả 503 auth_unavailable, KHÔNG đăng xuất). Khắc phục gốc: `php artisan config:cache`.
        $secret = (string) config('api.jwt_secret');
        if ($secret === '') {
            throw new \RuntimeException('JWT secret is not loaded (env read race?) — run `php artisan config:cache`.');
        }
        try {
            $p = jwt_decode_manual($token, $secret);
        } catch (\Exception $e) {
            throw new SessionException($e->getMessage() === 'Token expired' ? 'token_expired' : 'invalid_token');
        }
        $u = isset($p['sub']) ? $this->find((string) $p['sub']) : null;
        if (!$u) {
            throw new SessionException('session_revoked'); // tài khoản đã bị xoá
        }
        if (!$u->active) {
            throw new SessionException('account_disabled');
        }
        if ((int) ($p['ver'] ?? -1) !== (int) $u->token_version) {
            throw new SessionException('session_revoked'); // đổi mật khẩu / bị khoá rồi mở lại
        }

        return [$u, $p];
    }

    /** Token mới cho user (đăng nhập, đổi mật khẩu, gia hạn phiên đang dùng). */
    public function sessionFor(string $id): array
    {
        return $this->issue($this->find($id) ?? throw new ApiException('not_found', 'Không tìm thấy người dùng.', 404));
    }

    private function issue(object $u): array
    {
        $exp = time() + (int) config('api.token_ttl_hours', 12) * 3600;
        $token = jwt_encode_manual([
            'sub'   => $u->id,
            'email' => $u->email,
            'name'  => $u->name,
            'roles' => self::roles($u),
            'ver'   => (int) $u->token_version,
            'iat'   => time(),
            'exp'   => $exp,
        ], (string) config('api.jwt_secret'));

        return ['token' => $token, 'expiresAt' => Carbon::createFromTimestamp($exp)->toIso8601String(), 'user' => $this->present($u)];
    }

    // ---- helpers ---------------------------------------------------------

    public function present(object $u): array
    {
        return [
            'id'          => $u->id,
            'name'        => $u->name,
            'email'       => $u->email,
            'roles'       => self::roles($u),
            'active'      => (bool) $u->active,
            'hasPassword' => $u->password !== null,
            'lastLoginAt' => $u->last_login_at ? Carbon::parse($u->last_login_at, config('app.timezone'))->toIso8601String() : null,
        ];
    }

    public static function roles(object $u): array
    {
        return self::cleanRoles(json_decode((string) $u->roles, true) ?: []);
    }

    private static function cleanRoles(array $roles): array
    {
        return array_values(array_intersect(self::ROLES, $roles)); // canonical order, no unknowns
    }

    private function email(?string $email): ?string
    {
        $email = $email !== null ? trim($email) : '';

        return $email === '' ? null : mb_strtolower($email);
    }

    private function assertUnique(string $name, ?string $email, ?string $exceptId = null): void
    {
        $q = fn () => DB::table(self::TABLE)->when($exceptId, fn ($x) => $x->where('id', '<>', $exceptId));
        if ($q()->where('name', $name)->exists()) {
            throw new ApiException('duplicate_name', 'Tên người dùng đã tồn tại.', 409);
        }
        $email = $this->email($email);
        if ($email && $q()->where('email', $email)->exists()) {
            throw new ApiException('duplicate_email', 'Email đã được dùng.', 409);
        }
    }

    private function assertAnotherAdmin(string $exceptId): void
    {
        $others = DB::table(self::TABLE)->where('id', '<>', $exceptId)->where('active', true)->whereJsonContains('roles', 'ADMIN')->exists();
        if (!$others) {
            throw new ApiException('last_admin', 'Phải còn ít nhất một Admin đang hoạt động.', 422);
        }
    }
}
