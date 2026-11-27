<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Tests\TestCase;

/**
 * Dev tool Check/Db — kiểm cái QUAN TRỌNG NHẤT: hàng rào an toàn.
 *
 * Không test hết mọi endpoint (đây là tool nội bộ, không phải API sản phẩm),
 * chỉ chốt những chỗ mà sai là mất dữ liệu hoặc lộ file:
 *   - Check: path traversal ra ngoài root
 *   - Db:    bảng hệ thống, câu SQL có từ khoá ghi, xoá hàng loạt không confirm
 */
class DevToolsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config(['devtools.enabled' => true]);

        Schema::create('demo_rows', function (Blueprint $table) {
            $table->id();
            $table->string('name');
        });

        DB::table('demo_rows')->insert([
            ['name' => 'alpha'],
            ['name' => 'beta'],
        ]);
    }

    // ----- Check -----

    public function test_check_tree_lists_the_root(): void
    {
        $this->getJson('/?c=Check&m=tree')
            ->assertStatus(200)
            ->assertJsonPath('success', true);
    }

    public function test_check_refuses_path_traversal(): void
    {
        $this->getJson('/?c=Check&m=file&path=' . urlencode('../../../../../../windows/win.ini'))
            ->assertStatus(404);
    }

    public function test_check_refuses_to_create_new_files(): void
    {
        $this->postJson('/?c=Check&m=save', [
            'path'    => 'khong-ton-tai-' . uniqid() . '.txt',
            'content' => 'x',
        ])->assertStatus(404);
    }

    // ----- Db -----

    public function test_db_lists_tables(): void
    {
        $this->getJson('/?c=Db&m=tables')
            ->assertStatus(200)
            ->assertJsonPath('success', true);
    }

    public function test_db_reads_rows(): void
    {
        $this->getJson('/?c=Db&m=data&table=demo_rows')
            ->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('total', 2);
    }

    public function test_db_query_rejects_write_statements(): void
    {
        $this->postJson('/?c=Db&m=query', ['sql' => 'DELETE FROM demo_rows'])
            ->assertStatus(422);
    }

    public function test_db_refuses_to_touch_system_tables(): void
    {
        $this->postJson('/?c=Db&m=truncate', [
            'tables'  => ['migrations'],
            'confirm' => 'migrations',
        ])->assertStatus(403);
    }

    public function test_db_truncate_needs_the_confirm_string(): void
    {
        $this->postJson('/?c=Db&m=truncate', ['tables' => ['demo_rows'], 'confirm' => 'sai'])
            ->assertStatus(422);

        $this->assertSame(2, DB::table('demo_rows')->count());
    }

    public function test_db_row_write_can_be_undone(): void
    {
        config(['devtools.db.audit_path' => storage_path('logs/db-tool-audit-test.log')]);

        $insert = $this->postJson('/?c=Db&m=insertRow', [
            'table'  => 'demo_rows',
            'values' => ['name' => 'gamma'],
        ])->assertStatus(201);

        $this->assertSame(3, DB::table('demo_rows')->count());

        $this->postJson('/?c=Db&m=undo', ['undo_id' => $insert->json('undo_id')])
            ->assertStatus(200);

        $this->assertSame(2, DB::table('demo_rows')->count());
    }

    protected function tearDown(): void
    {
        @unlink(storage_path('logs/db-tool-audit-test.log'));

        parent::tearDown();
    }
}
