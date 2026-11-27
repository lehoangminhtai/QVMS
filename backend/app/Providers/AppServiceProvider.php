<?php

namespace App\Providers;

use App\Services\Iam\UserDirectory;
use Illuminate\Support\ServiceProvider;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // SINGLETON bắt buộc: UserDirectory memo hoá uuid → tên trong phạm vi
        // MỘT request. Bind thường thì mỗi `app()` ra instance mới, memo rỗng,
        // và một trang 500 dòng công đơn sẽ nã 500 lượt HTTP sang IAM.
        $this->app->singleton(UserDirectory::class);
    }

    /**
     * Bootstrap any application services.
     */


    public function boot(): void
    {
        if (!config('database.log_queries')) {
            return;
        }

        DB::listen(function ($query) {
            $context = [
                'sql_preview' => Str::limit(preg_replace('/\s+/', ' ', $query->sql), 300),
                'time_ms' => $query->time,
                'bindings_count' => count($query->bindings),
            ];

            if (config('database.log_query_bindings')) {
                $context['bindings'] = $query->bindings;
            }

            logger()->debug('SQL', $context);
        });
    }
}
