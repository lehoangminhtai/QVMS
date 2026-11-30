<?php

namespace App\Services\Task;

use App\Exceptions\ApiException;
use App\Services\Auth\UserService;
use Illuminate\Support\Facades\DB;

/**
 * Danh mục cho dropdown: Items (+Type), Document Owner, Approver.
 * Family / Lines / Process KHÔNG còn quản lý ở đây (nhập tay trong form; gợi ý = giá trị các task đang dùng).
 * Dòng cũ kind families / lines / processes còn trong master_values thì bị bỏ qua.
 * Giá trị đang được task dùng thì không xoá được; đổi tên thì cập nhật luôn các task.
 */
class MasterDataService
{
    public function __construct(private UserService $users) {}

    public const KINDS = ['items', 'owners', 'approvers'];
    private const TABLE = 'master_values';

    /** Danh mục do người dùng (User@*) quyết định, không sửa ở đây. */
    private const USER_KINDS = ['approvers', 'owners'];

    /** kind → cột của validation_tasks */
    private const TASK_COLUMN = [
        'items' => 'items',
    ];

    /** Type của một Items theo danh mục (không phân biệt hoa thường); null nếu chưa có trong danh mục. */
    public function typeFor(string $items): ?string
    {
        return DB::table(self::TABLE)->where('kind', 'items')->where('value', $items)->value('task_type');
    }

    /** Số giá trị mỗi danh mục (thanh bên trái của Master Data). */
    public function counts(): array
    {
        return ['items' => DB::table(self::TABLE)->where('kind', 'items')->count()];
    }

    /** Shape `MasterData` của FE. */
    public function get(): array
    {
        $out = array_fill_keys(self::KINDS, []);
        foreach (DB::table(self::TABLE)->where('kind', 'items')->orderBy('sort_order')->orderBy('id')->get() as $r) {
            $out[$r->kind][] = $r->kind === 'items' ? ['name' => $r->value, 'type' => $r->task_type ?? 'Doc'] : $r->value;
        }
        // Người duyệt = user có role APPROVER; Document Owner = user đang hoạt động (quản lý ở User@*)
        $out['approvers'] = $this->users->approverNames();
        $out['owners'] = $this->users->activeNames();

        return $out;
    }

    /** Một danh mục kèm số task đang dùng; `$q` tìm ở server (Master Data page). */
    public function list(string $kind, string $q = ''): array
    {
        $this->assertKind($kind);
        $col = self::TASK_COLUMN[$kind];
        $usage = DB::table('validation_tasks')->select($col, DB::raw('COUNT(*) AS n'))->groupBy($col)->pluck('n', $col)
            ->mapWithKeys(fn ($n, $v) => [mb_strtolower((string) $v) => $n]); // collation *_ci: đếm không phân biệt hoa thường

        return DB::table(self::TABLE)->where('kind', $kind)
            ->when(trim($q) !== '', fn ($x) => $x->where('value', 'like', '%' . addcslashes(trim($q), '%_\\') . '%'))
            ->orderBy('sort_order')->orderBy('id')->get()
            ->map(fn ($r) => array_filter([
                'value' => $r->value,
                'type'  => $kind === 'items' ? ($r->task_type ?? 'Doc') : null,
                'usage' => (int) ($usage[mb_strtolower($r->value)] ?? 0),
            ], fn ($v) => $v !== null))
            ->all();
    }

    public function store(string $kind, string $value, ?string $type): void
    {
        $this->assertKind($kind);
        if (trim($value) === '') {
            throw new ApiException('required', 'Giá trị không được để trống.', 422);
        }
        // collation *_ci: trùng không phân biệt hoa thường
        if (DB::table(self::TABLE)->where('kind', $kind)->where('value', $value)->exists()) {
            throw new ApiException('duplicate', 'Giá trị đã tồn tại.', 409);
        }
        $this->insert($kind, $value, $kind === 'items' ? ($type ?? 'Doc') : null);
    }

    public function rename(string $kind, string $from, string $to): void
    {
        $this->assertKind($kind);
        if (trim($to) === '') {
            throw new ApiException('required', 'Giá trị không được để trống.', 422);
        }
        $row = DB::table(self::TABLE)->where('kind', $kind)->where('value', $from)->first()
            ?? throw new ApiException('not_found', 'Không tìm thấy giá trị.', 404);
        $clash = DB::table(self::TABLE)->where('kind', $kind)->where('value', $to)->where('id', '<>', $row->id)->exists();
        if ($clash) {
            throw new ApiException('duplicate', 'Giá trị đã tồn tại.', 409);
        }

        DB::transaction(function () use ($row, $kind, $from, $to) {
            DB::table(self::TABLE)->where('id', $row->id)->update(['value' => $to, 'updated_at' => now()]);
            if ($kind === 'approvers') {
                DB::table('task_approvals')->where('approver', $from)->update(['approver' => $to]);
            } else {
                DB::table('validation_tasks')->where(self::TASK_COLUMN[$kind], $from)
                    ->update([self::TASK_COLUMN[$kind] => $to, 'updated_at' => now()]);
            }
        });
    }

    /**
     * Xoá một giá trị. Đang được dùng thì 409, trừ khi `$cascade`:
     *  - approvers: gỡ người duyệt đó khỏi mọi task (task giữ nguyên);
     *  - còn lại: xoá các task dùng giá trị đó (approval + lịch sử theo ON DELETE CASCADE).
     *
     * @return int số task bị xoá / bị gỡ người duyệt
     */
    public function destroy(string $kind, string $value, bool $cascade = false): int
    {
        $this->assertKind($kind);
        $used = $this->usage($kind, $value);
        if ($used > 0 && !$cascade) {
            throw new ApiException('in_use', "Đang được {$used} task sử dụng, không thể xoá.", 409);
        }

        DB::transaction(function () use ($kind, $value) {
            if ($kind === 'approvers') {
                DB::table('task_approvals')->where('approver', $value)->delete();
            } else {
                DB::table('validation_tasks')->where(self::TASK_COLUMN[$kind], $value)->delete();
            }
            DB::table(self::TABLE)->where('kind', $kind)->where('value', $value)->delete();
        });

        return $used;
    }

    /** Type suy ra từ Items: đổi mapping thì đổi luôn type của các task liên quan. */
    public function setItemType(string $name, string $type): void
    {
        DB::transaction(function () use ($name, $type) {
            DB::table(self::TABLE)->where('kind', 'items')->where('value', $name)->update(['task_type' => $type, 'updated_at' => now()]);
            DB::table('validation_tasks')->where('items', $name)->where('type', '<>', $type)->update(['type' => $type, 'updated_at' => now()]);
        });
    }

    public function usage(string $kind, string $value): int
    {
        return $kind === 'approvers'
            ? DB::table('task_approvals')->where('approver', $value)->distinct()->count('task_id')
            : DB::table('validation_tasks')->where(self::TASK_COLUMN[$kind], $value)->count();
    }

    /** Xoá danh mục (users giữ nguyên — tài khoản không thuộc dữ liệu import). */
    public function clear(): void
    {
        DB::table(self::TABLE)->delete();
    }

    /**
     * Bổ sung danh mục từ dữ liệu import. Items giữ cách viết của dòng task
     * (vd "DOE Protocol" thay vì "DOE protocol" ở sheet `table`), Type lấy từ sheet `table`.
     */
    public function mergeFromTasks(array $tasks, array $itemTypes, array $approverNames): void
    {
        $has = fn (string $kind, string $v) => DB::table(self::TABLE)->where('kind', $kind)->where('value', $v)->exists();
        $add = function (string $kind, ?string $v, ?string $type = null) use ($has) {
            if ($v !== null && trim($v) !== '' && !$has($kind, $v)) {
                $this->insert($kind, $v, $type);
            }
        };
        $norm = fn (string $s) => mb_strtolower(preg_replace('/\s+/u', ' ', trim($s)));

        foreach ($itemTypes as $it) {
            $used = collect($tasks)->first(fn ($t) => $norm($t['items']) === $norm($it['name']));
            $add('items', $used['items'] ?? $it['name'], $it['type']);
        }
        foreach ($tasks as $t) {
            $add('items', $t['items'], $t['type']);
            if (!empty($t['documentOwner'])) {
                $this->users->ensureUser($t['documentOwner'], 'WORKER');
            }
        }
        foreach ($approverNames as $n) {
            $this->users->ensureUser($n, 'APPROVER');
        }
        foreach ($tasks as $t) {
            foreach ($t['approvers'] ?? [] as $a) {
                $this->users->ensureUser($a['name'], 'APPROVER');
            }
        }
    }

    private function insert(string $kind, string $value, ?string $type): void
    {
        $max = (int) DB::table(self::TABLE)->where('kind', $kind)->max('sort_order');
        DB::table(self::TABLE)->insert([
            'kind'       => $kind,
            'value'      => $value,
            'task_type'  => $type,
            'sort_order' => $max + 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function assertKind(string $kind): void
    {
        if (in_array($kind, self::USER_KINDS, true)) {
            throw new ApiException('use_users', 'Người duyệt / Document Owner được quản lý ở mục Users.', 422);
        }
        if (!in_array($kind, self::KINDS, true)) {
            throw new ApiException('invalid_kind', "Danh mục không hợp lệ: {$kind}", 422);
        }
    }
}
