<?php

namespace App\Repositories\Concerns;

use Illuminate\Database\Query\Builder;

/**
 * Sort động qua `sort_by`/`sort_dir` trên query string. Chỉ nhận cột có trong
 * allowlist của từng repository — KHÔNG bao giờ truyền thẳng input FE vào
 * orderBy() (chặn SQL injection qua tên cột/hướng sort). `sort_by` không khớp
 * allowlist (hoặc không gửi) → giữ nguyên $defaultOrder.
 */
trait Sortable
{
    /**
     * @param  array<string,mixed>                  $filters        request filters, đọc 'sort_by'/'sort_dir'
     * @param  array<string,string>                 $allowedColumns map alias FE-facing => cột SQL thật
     * @param  array<int,array{0:string,1:string}>  $defaultOrder   [[column, direction], ...] khi không sort theo yêu cầu
     */
    protected function applySort(Builder $query, array $filters, array $allowedColumns, array $defaultOrder): Builder
    {
        $sortBy = $filters['sort_by'] ?? null;

        if ($sortBy !== null && $sortBy !== '' && isset($allowedColumns[$sortBy])) {
            $dir    = strtolower((string) ($filters['sort_dir'] ?? 'asc')) === 'desc' ? 'desc' : 'asc';
            $column = $allowedColumns[$sortBy];

            $query->orderBy($column, $dir);

            // Tie-breaker: sort theo cột có nhiều giá trị trùng (status, client…)
            // không tự xác định được thứ tự — với phân trang OFFSET điều đó làm
            // dòng bị LẶP hoặc BỊ BỎ QUA giữa các trang. Nối $defaultOrder vào sau
            // để thứ tự luôn tất định.
            foreach ($defaultOrder as [$tieColumn, $tieDirection]) {
                if ($tieColumn !== $column) {
                    $query->orderBy($tieColumn, $tieDirection);
                }
            }

            return $query;
        }

        foreach ($defaultOrder as [$column, $direction]) {
            $query->orderBy($column, $direction);
        }

        return $query;
    }
}
