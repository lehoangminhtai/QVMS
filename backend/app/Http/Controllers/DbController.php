<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * DbController — "DBeaver mini" trên web (dev tool). Xem cấu trúc/dữ liệu DB,
 * chạy câu SELECT, THÊM/SỬA/XOÁ dòng, và xoá hàng loạt (truncate / delete theo filter).
 *
 * Định tuyến qua cơ chế C&M (?c=Db&m=...), KHÔNG dùng Laravel route.
 * KHÔNG qua IAM: đã whitelist ở `api.public_routes`, và allowlist method ở
 * DispatchMiddleware. Tắt cả cụm bằng `DEVTOOLS_ENABLED=false`.
 * Song sinh với CheckController.
 *
 * Endpoint:
 *   ?c=Db&m=index                      → trang Blade (HTML)
 *   ?c=Db&m=tables                     → danh sách bảng + số dòng + thông tin kết nối
 *   ?c=Db&m=structure&table=...        → cột + index
 *   ?c=Db&m=ddl&table=...              → DDL của bảng
 *   ?c=Db&m=data&table=...             → dữ liệu phân trang (sort/search/filter)
 *   ?c=Db&m=exportCsv&table=...        → xuất CSV theo đúng filter của m=data
 *   ?c=Db&m=dumpSql&tables=...         → xuất file .sql (CREATE TABLE + INSERT, hoặc chỉ CREATE TABLE)
 *   ?c=Db&m=query   (POST)             → chạy SELECT (chặn từ khoá ghi, ép LIMIT)
 *   ?c=Db&m=countRows (POST)           → đếm số dòng khớp filter (xem trước khi xoá)
 *   ?c=Db&m=truncate (POST)            → TRUNCATE các bảng đã chọn
 *   ?c=Db&m=deleteRows (POST)          → DELETE ... WHERE theo filter
 *   ?c=Db&m=rowByKey (GET)             → 1 dòng ĐẦY ĐỦ (không cắt) để mở form sửa
 *   ?c=Db&m=insertRow (POST)           → thêm 1 dòng
 *   ?c=Db&m=updateRow (POST)           → sửa 1 dòng (khoá lạc quan)
 *   ?c=Db&m=deleteRow (POST)           → xoá 1 dòng
 *   ?c=Db&m=undo (POST)                → hoàn tác một thao tác ghi từ snapshot
 *
 * ⚠️ CẢNH BÁO BẢO MẬT: KHÔNG cần đăng nhập mà đọc được toàn bộ dữ liệu nghiệp vụ
 * và GHI/XOÁ được dữ liệu. Chỉ dùng ở môi trường nội bộ/dev. Không deploy ra public.
 *
 * Chốt chặn cho thao tác xoá hàng loạt là "gõ tên bảng để xác nhận" (field
 * `confirm`) — chống bấm nhầm, KHÔNG phải chống người lạ. Thao tác 1 dòng không
 * bắt gõ chuỗi (phạm vi hẹp, bắt gõ nhiều thành phản xạ máy móc là mất tác dụng)
 * nhưng ĐỀU có snapshot hoàn tác được. Xem DEVTOOLS.md.
 */
class DbController
{
    /** Số dòng mỗi trang mặc định / tối đa khi xem data. */
    private const PER_PAGE_DEFAULT = 50;
    private const PER_PAGE_MAX     = 500;

    /** LIMIT tự thêm vào câu SELECT của người dùng khi họ không tự ghi. */
    private const QUERY_LIMIT = 200;

    /** Độ dài tối đa của 1 ô khi trả về lưới — cắt bớt cho nhẹ, có cờ truncated. */
    private const CELL_MAX_CHARS = 2000;

    /** Chuỗi phải gõ để xác nhận khi truncate NHIỀU bảng cùng lúc. */
    private const CONFIRM_ALL = 'XOA HET';

    /**
     * Bảng hạ tầng — CẤM mọi đường ghi của tool. Khai báo ở
     * `config/devtools.php` (khoá `db.system_tables`).
     *
     * `migrations` mà mất dòng thì lần `php artisan migrate` sau chạy lại từ
     * đầu — hỏng schema chứ không chỉ mất dữ liệu.
     *
     * @return string[]
     */
    private function systemTables(): array
    {
        return (array) config('devtools.db.system_tables', ['migrations']);
    }

    /**
     * Cột DẪN XUẤT của từng bảng — do service tự tính lại từ bảng khác, không
     * phải dữ liệu nhập. Sửa tay gần như luôn sai: hoặc bị lần tính lại kế tiếp
     * đè mất, hoặc lệch âm thầm. Khoá mặc định, mở bằng `force_derived=1`
     * ("sửa liều" trên UI). Khai báo ở `config/devtools.php`.
     *
     * @return array<string, string[]>
     */
    private function derivedColumns(string $table): array
    {
        return (array) (config('devtools.db.derived_columns', [])[$table] ?? []);
    }

    /** File snapshot/hoàn tác — nằm trong storage/logs (đã có .htaccess chặn web). */
    private const AUDIT_FILE = 'db-tool-audit.log';

    /** Chỉ đọc ngần này byte cuối của file audit khi tra undo_id. */
    private const AUDIT_TAIL_BYTES = 2097152;

    /**
     * Toán tử cho phép trong filter (xem data / xoá theo điều kiện).
     * Map: khoá client gửi → toán tử SQL. Giá trị luôn bind, không nối chuỗi.
     */
    private const OPERATORS = [
        'eq'          => '=',
        'ne'          => '<>',
        'gt'          => '>',
        'gte'         => '>=',
        'lt'          => '<',
        'lte'         => '<=',
        'like'        => 'LIKE',
        'not_like'    => 'NOT LIKE',
        'in'          => 'IN',
        'not_in'      => 'NOT IN',
        'between'     => 'BETWEEN',
        'is_null'     => 'IS NULL',
        'is_not_null' => 'IS NOT NULL',
    ];

    /** Từ khoá bị cấm trong ô SQL — chỉ cho đọc. */
    private const FORBIDDEN_KEYWORDS = [
        'insert', 'update', 'delete', 'drop', 'alter', 'truncate', 'create', 'rename',
        'replace', 'grant', 'revoke', 'call', 'load', 'lock', 'unlock', 'handler',
        'into', 'set', 'commit', 'rollback', 'savepoint', 'prepare', 'execute',
        'deallocate', 'flush', 'reset', 'shutdown', 'kill', 'do', 'analyze', 'optimize',
        'repair', 'install', 'uninstall',
    ];

    /**
     * Cache trong PHẠM VI MỘT REQUEST (controller được app()->call() dựng mới mỗi
     * lần dispatch). Cố ý không dùng `static`: truncate/insert xong mà cache còn
     * sống thì lần đọc sau trả dữ liệu cũ.
     */
    private ?array $tableCache = null;

    /** @var array<string,array> tên bảng → mảng cột đã chuẩn hoá */
    private array $columnCache = [];

    // =====================================================================
    // UI
    // =====================================================================

    /**
     * Trang UI (Blade). Trả Response để DispatchMiddleware xuất thẳng HTML,
     * không bị bọc thành JSON.
     */
    public function index(): Response
    {
        return response()->view('db');
    }

    // =====================================================================
    // Đọc
    // =====================================================================

    /** Danh sách bảng (kèm số dòng ước lượng, dung lượng) + thông tin kết nối. */
    public function tables(): JsonResponse
    {
        $tables = [];

        if ($this->driver() === 'sqlite') {
            foreach ($this->tableNames() as $name) {
                $tables[] = [
                    'name'     => $name,
                    'est_rows' => (int) DB::table($name)->count(),
                    'engine'   => 'sqlite',
                    'bytes'    => 0,
                    'size'     => '—',
                    'comment'  => null,
                ];
            }
        } else {
            $rows = DB::select(
                'SELECT TABLE_NAME AS name, TABLE_ROWS AS est_rows, ENGINE AS engine,
                        (DATA_LENGTH + INDEX_LENGTH) AS bytes, TABLE_COMMENT AS comment
                   FROM information_schema.TABLES
                  WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = "BASE TABLE"
                  ORDER BY TABLE_NAME',
                [$this->schema()]
            );

            $tables = array_map(fn ($r) => [
                'name'     => $r->name,
                'est_rows' => (int) ($r->est_rows ?? 0),
                'engine'   => $r->engine,
                'bytes'    => (int) ($r->bytes ?? 0),
                'size'     => $this->humanSize((int) ($r->bytes ?? 0)),
                'comment'  => $r->comment ?: null,
            ], $rows);
        }

        return response()->json([
            'success'       => true,
            'connection'    => $this->connectionInfo(),
            'tables'        => $tables,
            'system_tables' => $this->systemTables(),
        ]);
    }

    /** Cấu trúc 1 bảng: cột + index + khoá chính. */
    public function structure(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->query('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }

        return response()->json([
            'success' => true,
            'table'   => $table,
            'columns' => $this->columnsOf($table),
            'indexes' => $this->indexesOf($table),
            'pk'      => $this->primaryKeyOf($table),
            'derived' => $this->derivedColumns($table),
        ]);
    }

    /** DDL của bảng (MySQL: SHOW CREATE TABLE; SQLite: sqlite_master.sql). */
    public function ddl(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->query('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }

        return response()->json(['success' => true, 'table' => $table, 'ddl' => $this->tableDdl($table)]);
    }

    /** DDL thô của 1 bảng — dùng chung cho m=ddl và m=dumpSql. */
    private function tableDdl(string $table): string
    {
        if ($this->driver() === 'sqlite') {
            return (string) (DB::selectOne(
                'SELECT sql FROM sqlite_master WHERE type = ? AND name = ?',
                ['table', $table]
            )->sql ?? '');
        }

        $row = DB::selectOne('SHOW CREATE TABLE ' . $this->quote($table));

        return ((array) $row)['Create Table'] ?? '';
    }

    /**
     * Dữ liệu 1 bảng, có phân trang / sort / search / filter.
     *
     * Query params:
     *   table, page, per_page, sort_by, sort_dir
     *   search   — tìm chuỗi trên MỌI cột kiểu text/số (LIKE %...%)
     *   filters  — JSON: [{column, op, value}] — cùng bộ toán tử với deleteRows
     *
     * Ngoài `rows` còn trả `row_flags` SONG SONG THEO CHỈ SỐ: ô nào bị cắt bớt
     * hoặc là nhị phân thì UI phải khoá, không cho sửa tại chỗ (sửa một ô đã cắt
     * rồi lưu = mất trắng phần đuôi).
     */
    public function data(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->query('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }

        $columns = $this->columnsOf($table);

        try {
            $query = $this->buildQuery($table, $columns, $request);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        $total = (clone $query)->count();

        $perPage = $this->clampInt($request->query('per_page'), self::PER_PAGE_DEFAULT, 1, self::PER_PAGE_MAX);
        $page    = $this->clampInt($request->query('page'), 1, 1, PHP_INT_MAX);
        $pages   = max(1, (int) ceil($total / $perPage));
        $page    = min($page, $pages);

        // Sort: chỉ chấp nhận tên cột có thật (allowlist từ metadata).
        $sortBy  = (string) $request->query('sort_by', '');
        $sortDir = strtolower((string) $request->query('sort_dir', 'asc')) === 'desc' ? 'desc' : 'asc';
        if ($sortBy !== '' && in_array($sortBy, array_column($columns, 'name'), true)) {
            $query->orderBy($sortBy, $sortDir);
        } else {
            $sortBy = null;
        }

        $raw = $query->forPage($page, $perPage)->get()->map(fn ($r) => (array) $r)->all();
        [$rows, $flags] = $this->formatRows($raw);

        $pk = $this->primaryKeyOf($table);

        return response()->json([
            'success'   => true,
            'table'     => $table,
            'columns'   => $columns,
            'rows'      => $rows,
            'row_flags' => $flags,
            'pk'        => $pk,
            'derived'   => $this->derivedColumns($table),
            'writable'  => $pk !== [] && !$this->isSystemTable($table),
            'total'     => $total,
            'page'      => $page,
            'pages'     => $pages,
            'per_page'  => $perPage,
            'sort_by'   => $sortBy,
            'sort_dir'  => $sortDir,
        ]);
    }

    /**
     * Xuất CSV theo đúng filter/sort của m=data (không phân trang).
     * Stream từng chunk để bảng lớn không nuốt hết RAM.
     */
    public function exportCsv(Request $request): \Symfony\Component\HttpFoundation\Response
    {
        $table = $this->resolveTable((string) $request->query('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }

        $columns = $this->columnsOf($table);
        $names   = array_column($columns, 'name');

        try {
            $query = $this->buildQuery($table, $columns, $request);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        // chunk() bắt buộc phải có ORDER BY → không chọn sort thì lấy cột đầu bảng.
        $sortBy = (string) $request->query('sort_by', '');
        if ($sortBy === '' || !in_array($sortBy, $names, true)) {
            $sortBy = $names[0];
        }
        $query->orderBy($sortBy, strtolower((string) $request->query('sort_dir', 'asc')) === 'desc' ? 'desc' : 'asc');

        $filename = $table . '_' . date('Ymd_His') . '.csv';

        return new StreamedResponse(function () use ($query, $names) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF");          // BOM — Excel đọc đúng tiếng Việt
            fputcsv($out, $names);

            $query->chunk(1000, function ($chunk) use ($out, $names) {
                foreach ($chunk as $row) {
                    $arr  = (array) $row;
                    $line = [];
                    foreach ($names as $n) {
                        $v = $arr[$n] ?? null;
                        $line[] = is_string($v) && !mb_check_encoding($v, 'UTF-8') ? '[binary]' : $v;
                    }
                    fputcsv($out, $line);
                }
            });

            fclose($out);
        }, 200, [
            'Content-Type'        => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
        ]);
    }

    /**
     * Xuất SQL dump — CREATE TABLE cho các bảng đã chọn, kèm INSERT của dữ liệu
     * (trừ khi `structure_only`). Gộp mọi bảng vào 1 file .sql, stream theo
     * chunk để bảng lớn không nuốt hết RAM. Chỉ đọc — không đụng dữ liệu.
     *
     * Tham số: tables (chuỗi phân cách dấu phẩy, hoặc tables[]; rỗng = TẤT CẢ
     * bảng), structure_only (0/1, mặc định 0).
     */
    public function dumpSql(Request $request): \Symfony\Component\HttpFoundation\Response
    {
        $requested = $request->query('tables', '');
        $names = is_array($requested)
            ? $requested
            : array_values(array_filter(array_map('trim', explode(',', (string) $requested))));

        if ($names === []) {
            $tables = $this->tableNames();
        } else {
            $tables = [];
            foreach ($names as $name) {
                $real = $this->resolveTable((string) $name);
                if ($real === null) {
                    return response()->json(['success' => false, 'message' => 'Bảng không tồn tại: ' . $name], 404);
                }
                $tables[] = $real;
            }
            $tables = array_values(array_unique($tables));
        }

        if ($tables === []) {
            return response()->json(['success' => false, 'message' => 'Không có bảng nào để dump.'], 422);
        }

        $structureOnly = $request->boolean('structure_only');
        $schema        = $this->schema();
        $filename      = (count($tables) === 1 ? $tables[0] : 'db')
            . ($structureOnly ? '_structure' : '_dump') . '_' . date('Ymd_His') . '.sql';

        return new StreamedResponse(function () use ($tables, $structureOnly, $schema) {
            $out = fopen('php://output', 'w');
            fwrite($out, "-- Dump tạo bởi Db dev tool — " . $schema . ' @ ' . date('Y-m-d H:i:s') . "\n");
            fwrite($out, '-- Bảng: ' . implode(', ', $tables) . "\n\n");

            foreach ($tables as $table) {
                fwrite($out, "-- ----------------------------\n-- Cấu trúc bảng `" . $table . "`\n-- ----------------------------\n");
                fwrite($out, $this->tableDdl($table) . ";\n\n");

                if ($structureOnly) {
                    continue;
                }

                $this->writeTableInserts($out, $table);
            }

            fclose($out);
        }, 200, [
            'Content-Type'        => 'application/sql; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
        ]);
    }

    /** Ghi các câu INSERT (theo lô 200 dòng/câu) của 1 bảng ra resource đang mở. */
    private function writeTableInserts($out, string $table): void
    {
        $names = array_column($this->columnsOf($table), 'name');
        if ($names === []) {
            return;
        }

        $count = DB::table($table)->count();
        fwrite($out, '-- Dữ liệu bảng `' . $table . '` (' . $count . " dòng)\n");
        if ($count === 0) {
            fwrite($out, "\n");

            return;
        }

        $pk         = $this->primaryKeyOf($table);
        $sortBy     = $pk[0] ?? $names[0];
        $quotedCols = '(' . implode(', ', array_map(fn ($n) => $this->quote($n), $names)) . ')';
        $pdo        = DB::connection()->getPdo();

        $batch = [];
        $flush = function () use ($out, $table, $quotedCols, &$batch) {
            if ($batch === []) {
                return;
            }
            fwrite($out, 'INSERT INTO ' . $this->quote($table) . ' ' . $quotedCols . " VALUES\n"
                . implode(",\n", $batch) . ";\n");
            $batch = [];
        };

        DB::table($table)->orderBy($sortBy)->chunk(500, function ($chunk) use (&$batch, $names, $pdo, $flush) {
            foreach ($chunk as $row) {
                $arr  = (array) $row;
                $vals = [];
                foreach ($names as $n) {
                    $v      = $arr[$n] ?? null;
                    $vals[] = $v === null ? 'NULL' : $pdo->quote((string) $v);
                }
                $batch[] = '(' . implode(', ', $vals) . ')';
                if (count($batch) >= 200) {
                    $flush();
                }
            }
        });
        $flush();
        fwrite($out, "\n");
    }

    /**
     * Chạy câu SQL của người dùng — CHỈ ĐỌC.
     * Chặn từ khoá ghi, chặn nhiều câu lệnh, tự thêm LIMIT nếu thiếu.
     */
    public function query(Request $request): JsonResponse
    {
        $sql = trim((string) $request->input('sql', ''));
        if ($sql === '') {
            return response()->json(['success' => false, 'message' => 'Chưa nhập câu SQL.'], 422);
        }

        try {
            [$sql, $limitAdded] = $this->guardReadOnlySql($sql);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        $started = microtime(true);
        try {
            $rows = DB::select($sql);
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }
        $ms = round((microtime(true) - $started) * 1000, 1);

        [$rows, $flags] = $this->formatRows(array_map(fn ($r) => (array) $r, $rows));
        $columns = $rows ? array_keys($rows[0]) : [];

        return response()->json([
            'success'     => true,
            'sql'         => $sql,
            'columns'     => $columns,
            'rows'        => $rows,
            'row_flags'   => $flags,
            'count'       => count($rows),
            'ms'          => $ms,
            'limit_added' => $limitAdded,
        ]);
    }

    /**
     * Một dòng ĐẦY ĐỦ theo khoá chính — KHÔNG cắt bớt ô dài.
     * Dùng khi người dùng bấm mở khoá một ô đã bị cắt ở lưới.
     */
    public function rowByKey(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->input('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }

        try {
            $key = $this->assertKey($table, $this->decodeKey($request->input('key')));
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        $row = $this->readRow($table, $key);
        if ($row === null) {
            return response()->json(['success' => false, 'message' => 'Không tìm thấy dòng.'], 404);
        }

        // Giá trị nhị phân vẫn phải thay nhãn — JSON không mang được byte thô.
        foreach ($row as $k => $v) {
            if (is_string($v) && !mb_check_encoding($v, 'UTF-8')) {
                $row[$k] = '[binary · ' . $this->humanSize(strlen($v)) . ']';
            }
        }

        return response()->json(['success' => true, 'table' => $table, 'row' => $row]);
    }

    // =====================================================================
    // Ghi — từng dòng
    // =====================================================================

    /**
     * Thêm 1 dòng.
     *
     * Tham số: table, values{}, force_derived?
     * Cột để trống mà có DEFAULT / auto_increment thì để DB tự điền. Khoá chính
     * kiểu chuỗi (uuid) không có default sẽ được TỰ SINH — 4 bảng fg_* đều vậy,
     * không tự sinh thì không ai insert nổi dòng nào.
     */
    public function insertRow(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->input('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }
        if ($this->isSystemTable($table)) {
            return $this->systemTableRefused($table);
        }

        $columns = $this->columnsOf($table);
        $pk      = $this->primaryKeyOf($table);

        try {
            $values = $this->coerceValues(
                $table,
                $this->decodeKey($request->input('values')) ?? [],
                $columns,
                true,
                (bool) $request->boolean('force_derived')
            );
            $values = $this->autofillInsert($table, $values, $columns, $pk);
            $this->assertRequired($values, $columns);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        try {
            $key = DB::transaction(function () use ($table, $values, $columns, $pk) {
                $auto = $this->autoIncrementColumn($columns);

                if ($auto !== null && !array_key_exists($auto, $values)) {
                    $id = DB::table($table)->insertGetId($values, $auto);

                    return [$auto => $id];
                }

                DB::table($table)->insert($values);

                $out = [];
                foreach ($pk as $c) {
                    $out[$c] = $values[$c] ?? null;
                }

                return $out;
            });
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => $this->dbMessage($e)], 422);
        }

        $row    = $pk === [] ? null : $this->readRow($table, $key);
        $undoId = $this->auditWrite('insert', $table, $key, null, $row);

        return response()->json([
            'success'   => true,
            'message'   => 'Đã thêm 1 dòng vào ' . $table . '.',
            'table'     => $table,
            'key'       => $key,
            'row'       => $row,
            'undo_id'   => $undoId,
        ], 201);
    }

    /**
     * Sửa 1 dòng theo khoá chính.
     *
     * Tham số: table, key{}, values{}, original{}, force_derived?
     *
     * `original` là giá trị client ĐỌC ĐƯỢC LÚC LOAD của những cột đang sửa —
     * khoá lạc quan: backend where theo cả PK lẫn các giá trị đó, khớp 0 dòng
     * nghĩa là người khác đã sửa trước → 409 kèm dòng hiện tại, KHÔNG ghi đè.
     * Rẻ hơn nhiều so với thêm cột version, và đủ cho một dev tool.
     */
    public function updateRow(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->input('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }
        if ($this->isSystemTable($table)) {
            return $this->systemTableRefused($table);
        }

        $columns = $this->columnsOf($table);

        try {
            $key      = $this->assertKey($table, $this->decodeKey($request->input('key')));
            $values   = $this->coerceValues(
                $table,
                $this->decodeKey($request->input('values')) ?? [],
                $columns,
                false,
                (bool) $request->boolean('force_derived')
            );
            $original = $this->decodeKey($request->input('original'));

            if ($values === []) {
                throw new \InvalidArgumentException('Không có cột nào để sửa.');
            }
            if (!is_array($original)) {
                throw new \InvalidArgumentException(
                    'Thiếu `original` — cần giá trị cũ của các cột đang sửa để khoá lạc quan.'
                );
            }
            foreach (array_keys($values) as $c) {
                if (!array_key_exists($c, $original)) {
                    throw new \InvalidArgumentException('`original` thiếu cột đang sửa: ' . $c);
                }
            }
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        $before = $this->readRow($table, $key);
        if ($before === null) {
            return response()->json(['success' => false, 'message' => 'Không tìm thấy dòng.'], 404);
        }

        // Chỉ khoá trên các cột đang sửa: khoá cả dòng thì cột decimal/float hay
        // đá nhau về định dạng và sinh 409 giả.
        $lock = array_intersect_key($original, $values);

        try {
            $affected = DB::transaction(function () use ($table, $key, $lock, $values) {
                $query = DB::table($table);
                $this->applyKey($query, $key);
                $this->applyLock($query, $lock);

                $n = $query->update($values);
                if ($n > 1) {
                    throw new \RuntimeException('Khớp ' . $n . ' dòng — đã huỷ, khoá chính không phân biệt được dòng.');
                }

                return $n;
            });
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => $this->dbMessage($e)], 422);
        }

        if ($affected === 0) {
            return response()->json([
                'success' => false,
                'error'   => 'Conflict',
                'message' => 'Dòng đã bị người khác sửa sau khi bạn mở trang — chưa ghi gì cả.',
                'current' => $before,
            ], 409);
        }

        $after  = $this->readRow($table, $key);
        $undoId = $this->auditWrite('update', $table, $key, $this->pick($before, array_keys($values)), $after);

        return response()->json([
            'success'   => true,
            'message'   => 'Đã sửa 1 dòng.',
            'table'     => $table,
            'key'       => $key,
            'row'       => $after,
            'undo_id'   => $undoId,
        ]);
    }

    /**
     * Xoá đúng 1 dòng theo khoá chính. `original` (tuỳ chọn) dùng làm khoá lạc
     * quan giống updateRow. Không bắt gõ chuỗi xác nhận — phạm vi 1 dòng, và
     * luôn có snapshot để hoàn tác.
     */
    public function deleteRow(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->input('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }
        if ($this->isSystemTable($table)) {
            return $this->systemTableRefused($table);
        }

        try {
            $key = $this->assertKey($table, $this->decodeKey($request->input('key')));
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        $before = $this->readRow($table, $key);
        if ($before === null) {
            return response()->json(['success' => false, 'message' => 'Không tìm thấy dòng.'], 404);
        }

        $original = $this->decodeKey($request->input('original'));
        $lock     = is_array($original) ? array_intersect_key($original, $before) : [];

        try {
            $affected = DB::transaction(function () use ($table, $key, $lock) {
                $query = DB::table($table);
                $this->applyKey($query, $key);
                $this->applyLock($query, $lock);

                $n = $query->delete();
                if ($n > 1) {
                    throw new \RuntimeException('Khớp ' . $n . ' dòng — đã huỷ, khoá chính không phân biệt được dòng.');
                }

                return $n;
            });
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => $this->dbMessage($e)], 422);
        }

        if ($affected === 0) {
            return response()->json([
                'success' => false,
                'error'   => 'Conflict',
                'message' => 'Dòng đã bị người khác sửa sau khi bạn mở trang — chưa xoá gì cả.',
                'current' => $before,
            ], 409);
        }

        $undoId = $this->auditWrite('delete', $table, $key, $before, null);

        return response()->json([
            'success'   => true,
            'message'   => 'Đã xoá 1 dòng khỏi ' . $table . '.',
            'table'     => $table,
            'key'       => $key,
            'undo_id'   => $undoId,
        ]);
    }

    /**
     * Hoàn tác một thao tác ghi từ snapshot trong storage/logs/db-tool-audit.log.
     *
     *   insert → xoá dòng đã thêm
     *   update → đắp lại các cột đã đổi
     *   delete → chèn lại nguyên dòng
     *
     * Mỗi thao tác chỉ hoàn tác được MỘT lần (bản ghi undo trỏ ngược bằng
     * `undo_of`); hoàn tác lần hai trả 409.
     */
    public function undo(Request $request): JsonResponse
    {
        $undoId = trim((string) $request->input('undo_id', ''));
        if ($undoId === '') {
            return response()->json(['success' => false, 'message' => 'Thiếu undo_id.'], 422);
        }

        $entries = $this->auditEntries();
        $target  = null;
        foreach ($entries as $e) {
            if (($e['id'] ?? null) === $undoId) {
                $target = $e;
            }
            if (($e['undo_of'] ?? null) === $undoId) {
                return response()->json([
                    'success' => false,
                    'error'   => 'Conflict',
                    'message' => 'Thao tác này đã được hoàn tác rồi.',
                ], 409);
            }
        }

        if ($target === null) {
            return response()->json(['success' => false, 'message' => 'Không tìm thấy snapshot: ' . $undoId], 404);
        }

        $table = $this->resolveTable((string) ($target['table'] ?? ''));
        if ($table === null) {
            return $this->unknownTable();
        }

        $key    = (array) ($target['key'] ?? []);
        $before = $target['before'] ?? null;

        try {
            $done = DB::transaction(function () use ($target, $table, $key, $before) {
                switch ($target['op'] ?? '') {
                    case 'insert':
                        $q = DB::table($table);
                        $this->applyKey($q, $key);

                        return ['op' => 'xoá lại dòng vừa thêm', 'n' => $q->delete()];

                    case 'update':
                        $q = DB::table($table);
                        $this->applyKey($q, $key);

                        return ['op' => 'đắp lại giá trị cũ', 'n' => $q->update((array) $before)];

                    case 'delete':
                        DB::table($table)->insert((array) $before);

                        return ['op' => 'chèn lại dòng đã xoá', 'n' => 1];

                    default:
                        throw new \RuntimeException('Không hoàn tác được thao tác: ' . ($target['op'] ?? '?'));
                }
            });
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => $this->dbMessage($e)], 422);
        }

        $row = $this->readRow($table, $key);
        $this->auditWrite('undo', $table, $key, null, $row, $undoId);

        return response()->json([
            'success'   => true,
            'message'   => 'Đã hoàn tác (' . $done['op'] . ') — ' . $done['n'] . ' dòng.',
            'table'     => $table,
            'key'       => $key,
            'row'       => $row,
        ]);
    }

    // =====================================================================
    // Ghi — hàng loạt
    // =====================================================================

    /** Đếm trước số dòng sẽ bị xoá — để UI hiện "sẽ xoá N dòng" trước khi bấm. */
    public function countRows(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->input('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }

        try {
            $query = $this->buildQuery($table, $this->columnsOf($table), $request);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        return response()->json([
            'success' => true,
            'table'   => $table,
            'count'   => $query->count(),
        ]);
    }

    /**
     * TRUNCATE các bảng đã chọn — xoá sạch, reset AUTO_INCREMENT.
     *
     * Tham số: tables[] (mảng tên bảng), confirm (chuỗi xác nhận).
     * Xác nhận: 1 bảng → gõ đúng tên bảng; nhiều bảng → gõ "XOA HET".
     * Tắt FOREIGN_KEY_CHECKS trong lúc chạy để không vướng thứ tự khoá ngoại.
     */
    public function truncate(Request $request): JsonResponse
    {
        $requested = $request->input('tables', []);
        if (!is_array($requested) || $requested === []) {
            return response()->json(['success' => false, 'message' => 'Chưa chọn bảng nào.'], 422);
        }

        $tables = [];
        foreach ($requested as $name) {
            $real = $this->resolveTable((string) $name);
            if ($real === null) {
                return response()->json([
                    'success' => false,
                    'message' => 'Bảng không tồn tại: ' . $name,
                ], 404);
            }
            if ($this->isSystemTable($real)) {
                return $this->systemTableRefused($real);
            }
            $tables[] = $real;
        }
        $tables = array_values(array_unique($tables));

        // Chốt chặn chống bấm nhầm.
        $confirm  = trim((string) $request->input('confirm', ''));
        $expected = count($tables) === 1 ? $tables[0] : self::CONFIRM_ALL;
        if ($confirm !== $expected) {
            return response()->json([
                'success'  => false,
                'error'    => 'Confirm Failed',
                'message'  => 'Gõ đúng "' . $expected . '" để xác nhận xoá.',
                'expected' => $expected,
            ], 422);
        }

        // Đếm trước để báo lại đã xoá bao nhiêu (TRUNCATE không trả số dòng).
        $before = [];
        foreach ($tables as $t) {
            $before[$t] = DB::table($t)->count();
        }

        $isMysql = $this->driver() !== 'sqlite';

        if ($isMysql) {
            DB::statement('SET FOREIGN_KEY_CHECKS = 0');
        }
        try {
            foreach ($tables as $t) {
                // SQLite không có TRUNCATE — DELETE là tương đương gần nhất.
                $isMysql
                    ? DB::statement('TRUNCATE TABLE ' . $this->quote($t))
                    : DB::table($t)->delete();
            }
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        } finally {
            if ($isMysql) {
                DB::statement('SET FOREIGN_KEY_CHECKS = 1');
            }
        }

        return response()->json([
            'success' => true,
            'message' => 'Đã xoá sạch ' . count($tables) . ' bảng (' . array_sum($before) . ' dòng).',
            'deleted' => $before,
        ]);
    }

    /**
     * DELETE ... WHERE theo filter — xoá có điều kiện, giữ phần còn lại.
     *
     * Tham số: table, filters[] ([{column, op, value}]), search?, confirm (= tên bảng).
     * BẮT BUỘC có ít nhất 1 filter — muốn xoá sạch thì dùng m=truncate,
     * để không ai lỡ tay gửi filters rỗng mà bay cả bảng.
     *
     * Dùng CHUNG buildQuery() với countRows() — trước đây countRows áp cả
     * `search` còn deleteRows thì không, nên "xem trước 3 dòng" mà xoá thật
     * nhiều hơn. Hai đường phải đi qua đúng một hàm dựng query.
     */
    public function deleteRows(Request $request): JsonResponse
    {
        $table = $this->resolveTable((string) $request->input('table', ''));
        if ($table === null) {
            return $this->unknownTable();
        }
        if ($this->isSystemTable($table)) {
            return $this->systemTableRefused($table);
        }

        $filters = $request->input('filters', []);
        if (!is_array($filters) || $filters === []) {
            return response()->json([
                'success' => false,
                'message' => 'Phải có ít nhất 1 điều kiện. Muốn xoá sạch cả bảng thì dùng chức năng TRUNCATE.',
            ], 422);
        }

        $confirm = trim((string) $request->input('confirm', ''));
        if ($confirm !== $table) {
            return response()->json([
                'success'  => false,
                'error'    => 'Confirm Failed',
                'message'  => 'Gõ đúng "' . $table . '" để xác nhận xoá.',
                'expected' => $table,
            ], 422);
        }

        try {
            $query = $this->buildQuery($table, $this->columnsOf($table), $request);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }

        try {
            $deleted = $query->delete();
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => $this->dbMessage($e)], 422);
        }

        return response()->json([
            'success' => true,
            'message' => 'Đã xoá ' . $deleted . ' dòng khỏi ' . $table . '.',
            'deleted' => $deleted,
        ]);
    }

    // =====================================================================
    // Helpers — kết nối & metadata
    // =====================================================================

    private function driver(): string
    {
        return (string) DB::connection()->getDriverName();
    }

    private function schema(): string
    {
        return (string) DB::connection()->getDatabaseName();
    }

    /** Thông tin kết nối để hiện trên UI — KHÔNG kèm password. */
    private function connectionInfo(): array
    {
        $cfg = DB::connection()->getConfig();

        try {
            $version = $this->driver() === 'sqlite'
                ? (DB::selectOne('SELECT sqlite_version() AS v')->v ?? null)
                : (DB::selectOne('SELECT VERSION() AS v')->v ?? null);
        } catch (\Throwable $e) {
            $version = null;
        }

        return [
            'driver'   => $cfg['driver'] ?? null,
            'host'     => $cfg['host'] ?? null,
            'port'     => $cfg['port'] ?? null,
            'database' => $cfg['database'] ?? null,
            'username' => $cfg['username'] ?? null,
            'version'  => $version,
        ];
    }

    /** Tên mọi bảng thật trong schema hiện tại. */
    private function tableNames(): array
    {
        if ($this->tableCache !== null) {
            return $this->tableCache;
        }

        $rows = $this->driver() === 'sqlite'
            ? DB::select("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            : DB::select(
                'SELECT TABLE_NAME AS name FROM information_schema.TABLES
                  WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = "BASE TABLE" ORDER BY TABLE_NAME',
                [$this->schema()]
            );

        return $this->tableCache = array_column(array_map(fn ($r) => (array) $r, $rows), 'name');
    }

    /**
     * Tên bảng client gửi → tên bảng THẬT trong schema, hoặc null.
     *
     * Đây là chốt chặn injection cho định danh: tên bảng/cột không bind được
     * bằng placeholder, nên mọi tên đều phải khớp allowlist lấy từ metadata
     * trước khi ghép vào câu SQL.
     */
    private function resolveTable(string $name): ?string
    {
        $name = trim($name);
        if ($name === '' || !preg_match('/^[A-Za-z0-9_$]+$/', $name)) {
            return null;
        }

        foreach ($this->tableNames() as $real) {
            if (strcasecmp($real, $name) === 0) {
                return $real;
            }
        }

        return null;
    }

    private function isSystemTable(string $table): bool
    {
        foreach ($this->systemTables() as $sys) {
            if (strcasecmp($sys, $table) === 0) {
                return true;
            }
        }

        return false;
    }

    /**
     * Cột của 1 bảng kèm metadata đủ để dựng form: kiểu, nullable, khoá chính,
     * default, enum, độ dài tối đa, có phải cột số/ngày không.
     */
    private function columnsOf(string $table): array
    {
        if (isset($this->columnCache[$table])) {
            return $this->columnCache[$table];
        }

        $cols = $this->driver() === 'sqlite'
            ? $this->columnsOfSqlite($table)
            : $this->columnsOfMysql($table);

        foreach ($cols as &$c) {
            $type = strtolower((string) $c['type']);

            $c['enum']       = $this->parseEnum((string) $c['type']);
            $c['max_length'] = $this->parseMaxLength($type);
            $c['numeric']    = (bool) preg_match('/^(tinyint|smallint|mediumint|int|integer|bigint|decimal|numeric|float|double|real)\b/', $type);
            $c['date']       = (bool) preg_match('/^(date|datetime|timestamp)\b/', $type);
            $c['derived']    = in_array($c['name'], $this->derivedColumns($table), true);
        }
        unset($c);

        return $this->columnCache[$table] = $cols;
    }

    private function columnsOfMysql(string $table): array
    {
        return array_map(fn ($c) => [
            'name'      => $c->COLUMN_NAME,
            'type'      => $c->COLUMN_TYPE,
            'nullable'  => $c->IS_NULLABLE === 'YES',
            'key'       => $c->COLUMN_KEY ?: null,
            'default'   => $c->COLUMN_DEFAULT,
            'extra'     => $c->EXTRA ?: null,
            'comment'   => $c->COLUMN_COMMENT ?: null,
            'is_pk'     => $c->COLUMN_KEY === 'PRI',
            'auto'      => str_contains(strtolower((string) $c->EXTRA), 'auto_increment'),
            'generated' => str_contains(strtolower((string) $c->EXTRA), 'generated'),
        ], DB::select(
            'SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT, EXTRA, COLUMN_COMMENT
               FROM information_schema.COLUMNS
              WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
              ORDER BY ORDINAL_POSITION',
            [$this->schema(), $table]
        ));
    }

    private function columnsOfSqlite(string $table): array
    {
        return array_map(fn ($c) => [
            'name'      => $c->name,
            'type'      => $c->type !== '' ? $c->type : 'text',
            'nullable'  => (int) $c->notnull === 0,
            'key'       => (int) $c->pk > 0 ? 'PRI' : null,
            'default'   => $c->dflt_value === null ? null : trim((string) $c->dflt_value, "'"),
            'extra'     => null,
            'comment'   => null,
            'is_pk'     => (int) $c->pk > 0,
            // INTEGER PRIMARY KEY của SQLite là bí danh của rowid → tự tăng.
            'auto'      => (int) $c->pk > 0 && strtoupper((string) $c->type) === 'INTEGER',
            'generated' => false,
        ], DB::select('PRAGMA table_info(' . $this->quote($table) . ')'));
    }

    /** Index của 1 bảng, đã gộp các cột cùng index thành 1 dòng. */
    private function indexesOf(string $table): array
    {
        $indexes = [];

        if ($this->driver() === 'sqlite') {
            foreach (DB::select('PRAGMA index_list(' . $this->quote($table) . ')') as $ix) {
                $cols = array_column(
                    array_map(fn ($r) => (array) $r, DB::select('PRAGMA index_info(' . $this->quote($ix->name) . ')')),
                    'name'
                );
                $indexes[] = [
                    'name'    => $ix->name,
                    'unique'  => (int) $ix->unique === 1,
                    'type'    => 'BTREE',
                    'columns' => $cols,
                ];
            }

            return $indexes;
        }

        foreach (DB::select('SHOW INDEX FROM ' . $this->quote($table)) as $i) {
            $name = $i->Key_name;
            if (!isset($indexes[$name])) {
                $indexes[$name] = [
                    'name'    => $name,
                    'unique'  => (int) $i->Non_unique === 0,
                    'type'    => $i->Index_type,
                    'columns' => [],
                ];
            }
            $indexes[$name]['columns'][] = $i->Column_name;
        }

        return array_values($indexes);
    }

    /**
     * Cột khoá chính. Không có PK thì lấy UNIQUE index đầu tiên — vẫn phân biệt
     * được dòng. Không có cả hai thì trả [] và mọi thao tác theo dòng bị từ chối:
     * đoán dòng bằng `UPDATE … LIMIT 1` là cách nhanh nhất để sửa nhầm dòng.
     */
    private function primaryKeyOf(string $table): array
    {
        $pk = array_column(
            array_values(array_filter($this->columnsOf($table), fn ($c) => $c['is_pk'])),
            'name'
        );
        if ($pk !== []) {
            return $pk;
        }

        foreach ($this->indexesOf($table) as $ix) {
            if ($ix['unique'] && $ix['columns'] !== []) {
                return $ix['columns'];
            }
        }

        return [];
    }

    private function autoIncrementColumn(array $columns): ?string
    {
        foreach ($columns as $c) {
            if ($c['auto']) {
                return $c['name'];
            }
        }

        return null;
    }

    private function parseEnum(string $type): ?array
    {
        if (!preg_match('/^enum\((.*)\)$/i', trim($type), $m)) {
            return null;
        }

        preg_match_all("/'((?:[^']|'')*)'/", $m[1], $vals);

        return array_map(fn ($v) => str_replace("''", "'", $v), $vals[1]);
    }

    /** Độ dài tối đa — chỉ với kiểu chuỗi; decimal(10,2) KHÔNG phải độ dài. */
    private function parseMaxLength(string $type): ?int
    {
        if (!preg_match('/^(var)?char\((\d+)\)/i', $type, $m)) {
            return null;
        }

        return (int) $m[2];
    }

    private function quote(string $identifier): string
    {
        return '`' . str_replace('`', '``', $identifier) . '`';
    }

    private function unknownTable(): JsonResponse
    {
        return response()->json(['success' => false, 'message' => 'Bảng không tồn tại.'], 404);
    }

    private function systemTableRefused(string $table): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error'   => 'Forbidden',
            'message' => 'Bảng hạ tầng "' . $table . '" không được phép ghi/xoá từ tool này.',
        ], 403);
    }

    /** Lỗi từ DB thường dài dòng — cắt bớt nhưng KHÔNG giấu, dev cần đọc. */
    private function dbMessage(\Throwable $e): string
    {
        return mb_substr($e->getMessage(), 0, 500);
    }

    // =====================================================================
    // Helpers — dựng query
    // =====================================================================

    /**
     * Dựng query builder chung cho m=data / m=exportCsv / m=countRows / m=deleteRows:
     * `search` (LIKE trên mọi cột) + `filters` (điều kiện theo cột).
     */
    private function buildQuery(string $table, array $columns, Request $request): \Illuminate\Database\Query\Builder
    {
        $query = DB::table($table);

        $search = trim((string) ($request->input('search') ?? ''));
        if ($search !== '') {
            $names = array_column($columns, 'name');
            $query->where(function ($q) use ($names, $search) {
                foreach ($names as $n) {
                    $q->orWhere($n, 'LIKE', '%' . $search . '%');
                }
            });
        }

        $filters = $request->input('filters');
        if (is_string($filters)) {
            $filters = json_decode($filters, true) ?: [];   // m=data gửi qua query string
        }
        if (is_array($filters) && $filters !== []) {
            $this->applyFilters($query, $filters, $columns);
        }

        return $query;
    }

    /**
     * Áp danh sách filter vào query. Cột phải có thật, toán tử phải nằm trong
     * OPERATORS; giá trị luôn bind — không nối chuỗi vào SQL.
     *
     * @throws \InvalidArgumentException khi cột/toán tử/giá trị không hợp lệ
     */
    private function applyFilters(\Illuminate\Database\Query\Builder $query, array $filters, array $columns): void
    {
        $names = array_column($columns, 'name');

        foreach ($filters as $f) {
            if (!is_array($f)) {
                throw new \InvalidArgumentException('Điều kiện lọc không hợp lệ.');
            }

            $column = (string) ($f['column'] ?? '');
            $op     = strtolower((string) ($f['op'] ?? 'eq'));
            $value  = $f['value'] ?? null;

            if (!in_array($column, $names, true)) {
                throw new \InvalidArgumentException('Cột không tồn tại: ' . $column);
            }
            if (!isset(self::OPERATORS[$op])) {
                throw new \InvalidArgumentException('Toán tử không hợp lệ: ' . $op);
            }

            switch ($op) {
                case 'is_null':
                    $query->whereNull($column);
                    break;

                case 'is_not_null':
                    $query->whereNotNull($column);
                    break;

                case 'in':
                case 'not_in':
                    $list = is_array($value) ? $value : array_map('trim', explode(',', (string) $value));
                    $list = array_values(array_filter($list, fn ($v) => $v !== ''));
                    if ($list === []) {
                        throw new \InvalidArgumentException('Toán tử ' . $op . ' cần ít nhất 1 giá trị.');
                    }
                    $op === 'in' ? $query->whereIn($column, $list) : $query->whereNotIn($column, $list);
                    break;

                case 'between':
                    $pair = is_array($value) ? $value : array_map('trim', explode(',', (string) $value));
                    if (count($pair) !== 2) {
                        throw new \InvalidArgumentException('Toán tử between cần đúng 2 giá trị, cách nhau dấu phẩy.');
                    }
                    $query->whereBetween($column, [$pair[0], $pair[1]]);
                    break;

                case 'like':
                case 'not_like':
                    // Không tự bọc %: người dùng tự đặt vị trí wildcard.
                    $query->where($column, self::OPERATORS[$op], (string) $value);
                    break;

                default:
                    $query->where($column, self::OPERATORS[$op], $value);
            }
        }
    }

    // =====================================================================
    // Helpers — thao tác theo dòng
    // =====================================================================

    /** Tham số object có thể tới dạng mảng (JSON body) hoặc chuỗi JSON (form). */
    private function decodeKey(mixed $raw): ?array
    {
        if (is_array($raw)) {
            return $raw;
        }
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);

            return is_array($decoded) ? $decoded : null;
        }

        return null;
    }

    /**
     * Kiểm `key` client gửi có đúng là bộ khoá chính của bảng không.
     *
     * @throws \InvalidArgumentException
     */
    private function assertKey(string $table, ?array $key): array
    {
        $pk = $this->primaryKeyOf($table);
        if ($pk === []) {
            throw new \InvalidArgumentException(
                'Bảng "' . $table . '" không có khoá chính — không sửa/xoá theo dòng được. '
                . 'Dùng tab "Xoá dữ liệu" hoặc tab SQL.'
            );
        }
        if ($key === null) {
            throw new \InvalidArgumentException('Thiếu `key` (khoá chính của dòng).');
        }

        $out = [];
        foreach ($pk as $c) {
            if (!array_key_exists($c, $key)) {
                throw new \InvalidArgumentException('`key` thiếu cột khoá chính: ' . $c);
            }
            $out[$c] = $key[$c];
        }
        if (count($key) !== count($pk)) {
            throw new \InvalidArgumentException('`key` phải gồm đúng: ' . implode(', ', $pk));
        }

        return $out;
    }

    private function applyKey(\Illuminate\Database\Query\Builder $query, array $key): void
    {
        foreach ($key as $c => $v) {
            $v === null ? $query->whereNull($c) : $query->where($c, $v);
        }
    }

    /** Khoá lạc quan: where theo giá trị client đọc được lúc load. */
    private function applyLock(\Illuminate\Database\Query\Builder $query, array $lock): void
    {
        foreach ($lock as $c => $v) {
            $v === null ? $query->whereNull($c) : $query->where($c, $v);
        }
    }

    private function readRow(string $table, array $key): ?array
    {
        $query = DB::table($table);
        $this->applyKey($query, $key);
        $row = $query->first();

        return $row === null ? null : (array) $row;
    }

    /** @return array<string,mixed> chỉ giữ các khoá được liệt kê */
    private function pick(array $row, array $keys): array
    {
        $out = [];
        foreach ($keys as $k) {
            if (array_key_exists($k, $row)) {
                $out[$k] = $row[$k];
            }
        }

        return $out;
    }

    /**
     * Ép kiểu + validate giá trị theo metadata cột — KHÔNG phó mặc cho DB.
     *
     * Lý do không để MySQL tự xử: non-strict mode thì nó CẮT ÂM THẦM chuỗi quá
     * dài và ép '' thành 0; strict mode thì văng lỗi SQL khó đọc. Cả hai đều tệ
     * hơn một câu 422 nói rõ cột nào sai.
     *
     * @throws \InvalidArgumentException
     */
    private function coerceValues(string $table, array $values, array $columns, bool $isInsert, bool $forceDerived): array
    {
        $meta = [];
        foreach ($columns as $c) {
            $meta[$c['name']] = $c;
        }

        $out = [];
        foreach ($values as $col => $raw) {
            $col = (string) $col;

            if (!isset($meta[$col])) {
                throw new \InvalidArgumentException('Cột không tồn tại: ' . $col);
            }
            $m = $meta[$col];

            if ($m['generated']) {
                throw new \InvalidArgumentException('Cột "' . $col . '" là cột sinh tự động, không đặt tay được.');
            }
            if ($m['derived'] && !$forceDerived) {
                throw new \InvalidArgumentException(
                    'Cột "' . $col . '" là cột hệ thống tự tính (xem devtools.db.derived_columns) — sửa tay sẽ bị lần '
                    . 'tính lại kế tiếp đè mất. Bật "sửa liều" (force_derived) nếu thật sự cần.'
                );
            }
            if ($m['auto'] && !$isInsert) {
                throw new \InvalidArgumentException('Cột "' . $col . '" tự tăng, không sửa được.');
            }
            if (is_array($raw) || is_object($raw)) {
                throw new \InvalidArgumentException('Giá trị của "' . $col . '" phải là số/chuỗi/null.');
            }

            if ($raw === null) {
                if (!$m['nullable']) {
                    throw new \InvalidArgumentException('Cột "' . $col . '" không cho phép NULL.');
                }
                $out[$col] = null;
                continue;
            }

            if (is_bool($raw)) {
                $raw = $raw ? 1 : 0;
            }
            $s = (string) $raw;

            // Chuỗi rỗng trên cột SỐ/NGÀY gần như luôn là "để trống", không phải
            // giá trị 0 / ngày 1970 — nullable thì thành NULL, không thì báo lỗi.
            if ($s === '' && ($m['numeric'] || $m['date'])) {
                if (!$m['nullable']) {
                    throw new \InvalidArgumentException('Cột "' . $col . '" không cho phép để trống.');
                }
                $out[$col] = null;
                continue;
            }

            if ($m['enum'] !== null && !in_array($s, $m['enum'], true)) {
                throw new \InvalidArgumentException(
                    'Cột "' . $col . '" chỉ nhận: ' . implode(', ', $m['enum']) . ' (đang gửi "' . $s . '").'
                );
            }

            if ($m['numeric']) {
                if (!is_numeric($s)) {
                    throw new \InvalidArgumentException('Cột "' . $col . '" phải là số (đang gửi "' . $s . '").');
                }
                $out[$col] = $s + 0;
                continue;
            }

            if ($m['date']) {
                $out[$col] = $this->normalizeDate($col, $s, strtolower((string) $m['type']));
                continue;
            }

            if ($m['max_length'] !== null && mb_strlen($s) > $m['max_length']) {
                throw new \InvalidArgumentException(
                    'Cột "' . $col . '" dài quá ' . $m['max_length'] . ' ký tự (đang gửi ' . mb_strlen($s) . ').'
                );
            }

            $out[$col] = $s;
        }

        return $out;
    }

    /** @throws \InvalidArgumentException */
    private function normalizeDate(string $col, string $value, string $type): string
    {
        $ts = strtotime($value);
        if ($ts === false) {
            throw new \InvalidArgumentException(
                'Cột "' . $col . '" không phải ngày hợp lệ: "' . $value . '" (dùng YYYY-MM-DD hoặc YYYY-MM-DD HH:MM:SS).'
            );
        }

        return str_starts_with($type, 'date') && !str_starts_with($type, 'datetime')
            ? date('Y-m-d', $ts)
            : date('Y-m-d H:i:s', $ts);
    }

    /**
     * Điền hộ những cột mà người dùng không thể tự biết:
     *   - khoá chính kiểu chuỗi, không auto_increment, không default → sinh UUID
     *     (4 bảng fg_* đều `uuid('id')->primary()`, không tự sinh thì không
     *     insert được dòng nào)
     *   - created_at / updated_at → giờ hiện tại
     */
    private function autofillInsert(string $table, array $values, array $columns, array $pk): array
    {
        $meta = [];
        foreach ($columns as $c) {
            $meta[$c['name']] = $c;
        }

        if (count($pk) === 1) {
            $c = $pk[0];
            if (!array_key_exists($c, $values)
                && isset($meta[$c])
                && !$meta[$c]['auto']
                && $meta[$c]['default'] === null
                && !$meta[$c]['numeric']
            ) {
                $values[$c] = (string) Str::uuid();
            }
        }

        $now = date('Y-m-d H:i:s');
        foreach (['created_at', 'updated_at'] as $c) {
            if (isset($meta[$c]) && !array_key_exists($c, $values) && $meta[$c]['default'] === null) {
                $values[$c] = $now;
            }
        }

        return $values;
    }

    /** @throws \InvalidArgumentException */
    private function assertRequired(array $values, array $columns): void
    {
        $missing = [];
        foreach ($columns as $c) {
            if ($c['nullable'] || $c['auto'] || $c['generated'] || $c['default'] !== null) {
                continue;
            }
            if (!array_key_exists($c['name'], $values)) {
                $missing[] = $c['name'];
            }
        }

        if ($missing !== []) {
            throw new \InvalidArgumentException('Thiếu cột bắt buộc: ' . implode(', ', $missing));
        }
    }

    // =====================================================================
    // Helpers — snapshot / hoàn tác
    // =====================================================================

    private function auditPath(): string
    {
        return (string) (config('devtools.db.audit_path') ?: storage_path('logs/' . self::AUDIT_FILE));
    }

    /**
     * Ghi snapshot TRƯỚC/SAU của một thao tác ghi. Đây là thứ bù lại cho việc
     * tool không có đăng nhập: ít nhất khôi phục được và biết máy nào đã làm.
     *
     * @return string undo_id
     */
    private function auditWrite(
        string $op,
        string $table,
        array $key,
        ?array $before,
        ?array $after,
        ?string $undoOf = null
    ): string {
        $id = (string) Str::uuid();

        $line = json_encode([
            'id'      => $id,
            'at'      => date('Y-m-d H:i:s'),
            'ip'      => request()->ip(),
            'op'      => $op,
            'table'   => $table,
            'key'     => $key,
            'before'  => $before,
            'after'   => $after,
            'undo_of' => $undoOf,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        @file_put_contents($this->auditPath(), $line . "\n", FILE_APPEND | LOCK_EX);

        return $id;
    }

    /**
     * Đọc các bản ghi audit gần đây (giới hạn AUDIT_TAIL_BYTES cuối file —
     * dev tool, không cần index).
     *
     * @return array<int,array>
     */
    private function auditEntries(): array
    {
        $path = $this->auditPath();

        // KHÔNG dùng is_readable() làm cổng chặn: trên ổ mạng ánh xạ (Z:\…) hàm
        // này luôn trả false kể cả với file đọc được bình thường — cùng cái bẫy
        // làm PHPUnit không mở nổi vendor/autoload.php, xem tests/run-local.ps1.
        // Cứ mở thẳng, fopen() thất bại mới là không đọc được.
        $fp = @fopen($path, 'r');
        if ($fp === false) {
            return [];
        }

        $size = (int) @filesize($path);

        if ($size > self::AUDIT_TAIL_BYTES) {
            fseek($fp, $size - self::AUDIT_TAIL_BYTES);
            fgets($fp);                       // bỏ dòng bị cắt dở
        }

        $entries = [];
        while (($line = fgets($fp)) !== false) {
            $row = json_decode(trim($line), true);
            if (is_array($row)) {
                $entries[] = $row;
            }
        }
        fclose($fp);

        return $entries;
    }

    // =====================================================================
    // Helpers — SQL read-only
    // =====================================================================

    /**
     * Kiểm câu SQL người dùng nhập: chỉ cho đọc, 1 câu, có LIMIT.
     *
     * Cách kiểm: bỏ comment + bỏ nội dung chuỗi trước (để "delete" nằm trong
     * chuỗi không bị bắt oan), rồi mới dò từ khoá theo ranh giới từ.
     *
     * @return array{0:string,1:bool} [sql đã chuẩn hoá, có tự thêm LIMIT không]
     * @throws \InvalidArgumentException
     */
    private function guardReadOnlySql(string $sql): array
    {
        $sql = rtrim(trim($sql), ';');

        // Comment thực thi của MySQL/MariaDB: `/*!40001 ... */` được server CHẠY
        // như SQL thật. Bộ dò từ khoá bên dưới lại bỏ comment đi trước khi dò,
        // còn câu chạy thật là câu gốc → mọi thứ giấu trong /*! ... */ sẽ lọt.
        // Không có cách kiểm an toàn, nên từ chối thẳng.
        if (str_contains($sql, '/*!')) {
            throw new \InvalidArgumentException(
                'Không chấp nhận comment thực thi /*! … */ — MySQL chạy nội dung bên trong như SQL thật.'
            );
        }

        $stripped = $this->stripLiterals($sql);

        if (str_contains($stripped, ';')) {
            throw new \InvalidArgumentException('Chỉ chạy được MỘT câu lệnh mỗi lần.');
        }

        if (!preg_match('/^\s*(select|show|describe|desc|explain|with)\b/i', $stripped)) {
            throw new \InvalidArgumentException('Chỉ cho phép SELECT / SHOW / DESCRIBE / EXPLAIN.');
        }

        // SHOW/DESCRIBE bản thân đã là lệnh chỉ đọc thuần của MySQL → miễn dò từ
        // khoá, nếu không "SHOW CREATE TABLE x" sẽ vướng chữ CREATE.
        if (!preg_match('/^\s*(show|describe|desc)\b/i', $stripped)) {
            foreach (self::FORBIDDEN_KEYWORDS as $kw) {
                if (preg_match('/\b' . preg_quote($kw, '/') . '\b/i', $stripped)) {
                    throw new \InvalidArgumentException('Từ khoá bị chặn (chế độ chỉ đọc): ' . strtoupper($kw));
                }
            }
        }

        // SHOW/DESCRIBE/EXPLAIN không nhận LIMIT — chỉ ép LIMIT cho SELECT/WITH.
        $limitAdded = false;
        if (preg_match('/^\s*(select|with)\b/i', $stripped) && !preg_match('/\blimit\b/i', $stripped)) {
            $sql       .= ' LIMIT ' . self::QUERY_LIMIT;
            $limitAdded = true;
        }

        return [$sql, $limitAdded];
    }

    /**
     * Bỏ comment và thay nội dung chuỗi bằng khoảng trắng — dùng để DÒ từ khoá,
     * không phải để chạy. Câu chạy thật vẫn là câu gốc người dùng nhập.
     */
    private function stripLiterals(string $sql): string
    {
        $sql = preg_replace('/\/\*.*?\*\//s', ' ', $sql);      // /* ... */
        $sql = preg_replace('/--[^\n]*/', ' ', $sql);          // -- ...
        $sql = preg_replace('/#[^\n]*/', ' ', $sql);           // # ...
        $sql = preg_replace("/'(?:\\\\.|''|[^'\\\\])*'/s", "''", $sql);   // '...'
        $sql = preg_replace('/"(?:\\\\.|""|[^"\\\\])*"/s', '""', $sql);   // "..."

        return $sql ?? '';
    }

    // =====================================================================
    // Helpers — định dạng giá trị
    // =====================================================================

    /**
     * Chuẩn hoá các dòng để trả JSON: cắt ô quá dài, thay nhị phân bằng nhãn.
     *
     * Trả THÊM mảng cờ song song theo chỉ số. UI bắt buộc dùng nó để khoá ô:
     * sửa một ô đã bị cắt rồi lưu = phần đuôi mất trắng, không cách nào biết.
     *
     * @return array{0:array<int,array>,1:array<int,array{truncated:string[],binary:string[]}>}
     */
    private function formatRows(array $rows): array
    {
        $out   = [];
        $flags = [];

        foreach ($rows as $row) {
            $truncated = [];
            $binary    = [];

            foreach ($row as $k => $v) {
                if (!is_string($v)) {
                    continue;
                }
                if (!mb_check_encoding($v, 'UTF-8')) {
                    $row[$k]  = '[binary · ' . $this->humanSize(strlen($v)) . ']';
                    $binary[] = (string) $k;
                } elseif (mb_strlen($v) > self::CELL_MAX_CHARS) {
                    $row[$k]     = mb_substr($v, 0, self::CELL_MAX_CHARS) . '… [cắt bớt]';
                    $truncated[] = (string) $k;
                }
            }

            $out[]   = $row;
            $flags[] = ['truncated' => $truncated, 'binary' => $binary];
        }

        return [$out, $flags];
    }

    private function clampInt(mixed $raw, int $default, int $min, int $max): int
    {
        $n = filter_var($raw, FILTER_VALIDATE_INT);
        if ($n === false || $n === null) {
            return $default;
        }

        return max($min, min($max, $n));
    }

    private function humanSize(int $bytes): string
    {
        if ($bytes >= 1024 * 1024 * 1024) {
            return round($bytes / 1024 / 1024 / 1024, 1) . ' GB';
        }
        if ($bytes >= 1024 * 1024) {
            return round($bytes / 1024 / 1024, 1) . ' MB';
        }
        if ($bytes >= 1024) {
            return round($bytes / 1024, 1) . ' KB';
        }

        return $bytes . ' B';
    }
}
