<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * QVMS — Nova & Puro validation master.
 * Một dòng `validation_tasks` = một dòng của sheet V1.0.1; năm cột approver của Excel
 * thành năm dòng `task_approvals` (giữ riêng từng người, không gộp).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('validation_tasks', function (Blueprint $table) {
            $table->char('id', 36)->primary();
            $table->string('family', 50);
            $table->string('lines', 100)->comment('Giữ nguyên chuỗi gốc, kể cả khoảng trắng kép');
            $table->string('process', 50);
            $table->string('items', 100);
            $table->enum('type', ['Doc', 'Run']);
            $table->string('documents', 100)->nullable();
            $table->date('must_start')->nullable()->comment('Kế hoạch');
            $table->date('must_completed')->nullable()->comment('Kế hoạch');
            $table->string('document_owner', 100)->nullable();
            $table->date('document_submission')->nullable()->comment('Thực tế');
            $table->string('status', 20)->default('NOT_STARTED')->comment('Trạng thái lưu; OVERDUE/IN_PROGRESS hiển thị do FE suy ra từ lịch');
            $table->unsignedInteger('sort_order')->default(0)->comment('Thứ tự hàng trên Gantt / bảng');
            $table->json('source')->nullable()->comment('Giá trị gốc của Excel: sheet, row, công thức, text "done"…');
            $table->char('created_by', 36)->nullable()->comment('UUID IAM');
            $table->char('updated_by', 36)->nullable()->comment('UUID IAM');
            $table->timestamps();

            $table->index('sort_order');
            $table->index(['family', 'lines', 'process', 'items']);
        });

        Schema::create('task_approvals', function (Blueprint $table) {
            $table->id();
            $table->char('task_id', 36);
            $table->string('approver', 50);
            $table->enum('status', ['PENDING', 'NEEDS_REVIEW', 'APPROVED', 'REJECTED'])->default('PENDING');
            $table->string('comment', 1000)->nullable();
            $table->dateTime('approved_at')->nullable();
            $table->unsignedTinyInteger('position')->default(0);

            $table->unique(['task_id', 'approver']);
            $table->foreign('task_id')->references('id')->on('validation_tasks')->cascadeOnDelete();
        });

        Schema::create('task_history', function (Blueprint $table) {
            $table->char('id', 36)->primary();
            $table->char('task_id', 36);
            $table->string('type', 30);
            $table->string('approver', 50)->nullable();
            $table->string('comment', 1000)->nullable();
            $table->string('from_value', 100)->nullable();
            $table->string('to_value', 100)->nullable();
            $table->char('actor', 36)->nullable()->comment('UUID IAM; null khi chưa bật đăng nhập');
            $table->dateTime('created_at', 3);

            $table->index(['task_id', 'created_at']);
            $table->foreign('task_id')->references('id')->on('validation_tasks')->cascadeOnDelete();
        });

        Schema::create('master_values', function (Blueprint $table) {
            $table->id();
            $table->enum('kind', ['families', 'lines', 'processes', 'items', 'owners', 'approvers']);
            $table->string('value', 100);
            $table->enum('task_type', ['Doc', 'Run'])->nullable()->comment('Chỉ dùng cho kind=items (sheet `table`)');
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();

            $table->unique(['kind', 'value']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('master_values');
        Schema::dropIfExists('task_history');
        Schema::dropIfExists('task_approvals');
        Schema::dropIfExists('validation_tasks');
    }
};
