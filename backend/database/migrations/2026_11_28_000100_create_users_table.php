<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Tài khoản QVMS (đăng nhập email + mật khẩu, nhiều role).
 * Người phê duyệt không còn là danh mục `master_values.kind=approvers` mà là user có role APPROVER;
 * `task_approvals.approver` vẫn lưu TÊN user (đổi tên user thì cập nhật theo).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->char('id', 36)->primary();
            $table->string('name', 50)->unique()->comment('Tên hiển thị; trùng với task_approvals.approver');
            $table->string('email', 190)->nullable()->unique()->comment('Đăng nhập; null = chưa cấp tài khoản');
            $table->string('password')->nullable()->comment('bcrypt; null = chưa đặt mật khẩu');
            $table->json('roles')->comment('["VIEWER","WORKER","APPROVER","ADMIN"]');
            $table->boolean('active')->default(true);
            $table->unsignedInteger('sort_order')->default(0)->comment('Thứ tự cột người duyệt');
            $table->unsignedInteger('token_version')->default(0)->comment('Tăng khi đổi mật khẩu/khoá → token cũ hết hiệu lực');
            $table->dateTime('last_login_at')->nullable();
            $table->timestamps();
        });

        $now = now();
        foreach (DB::table('master_values')->where('kind', 'approvers')->orderBy('sort_order')->get() as $i => $a) {
            DB::table('users')->insert([
                'id'         => (string) Str::uuid(),
                'name'       => $a->value,
                'roles'      => json_encode(['APPROVER']),
                'sort_order' => $i + 1,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
        DB::table('master_values')->where('kind', 'approvers')->delete();
    }

    public function down(): void
    {
        $now = now();
        foreach (DB::table('users')->whereJsonContains('roles', 'APPROVER')->orderBy('sort_order')->get() as $i => $u) {
            DB::table('master_values')->insert(['kind' => 'approvers', 'value' => $u->name, 'sort_order' => $i + 1, 'created_at' => $now, 'updated_at' => $now]);
        }
        Schema::dropIfExists('users');
    }
};
