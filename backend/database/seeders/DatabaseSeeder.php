<?php

namespace Database\Seeders;

use App\Services\Auth\UserService;
use App\Services\Task\TaskService;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * 81 task gốc của Nova&Puro_ValidationMaster_20261126V3.xlsx + danh mục suy ra từ chúng.
     * Người duyệt trong file thành user APPROVER (chưa có email/mật khẩu — Admin cấp sau).
     * Admin đầu tiên lấy từ QVMS_ADMIN_EMAIL / QVMS_ADMIN_PASSWORD (không ghi đè nếu đã có).
     */
    public function run(TaskService $tasks, UserService $users): void
    {
        $tasks->reset();
        if ($users->ensureAdmin(env('QVMS_ADMIN_EMAIL'), env('QVMS_ADMIN_PASSWORD'))) {
            $this->command?->info('Admin account created: ' . env('QVMS_ADMIN_EMAIL'));
        }
    }
}
