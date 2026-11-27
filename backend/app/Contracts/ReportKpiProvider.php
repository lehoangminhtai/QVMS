<?php

namespace App\Contracts;

/**
 * Nguồn số liệu tóm tắt in trong mail báo cáo.
 *
 * Base project KHÔNG biết dự án đo cái gì, nên phần này để trống có chủ đích:
 * viết một class implement interface này, trỏ vào `report_mail.kpi_provider`,
 * là bảng số hiện trong mail — không phải sửa Command hay Mailable.
 *
 *     class DailyKpi implements ReportKpiProvider
 *     {
 *         public function __construct(private ReportRepository $repo) {}
 *
 *         public function kpi(string $date): array
 *         {
 *             $row = $this->repo->dailyTotals($date);
 *
 *             return [
 *                 'Sản lượng (pcs)' => number_format($row->quantity_pcs),
 *                 'Số lượt nhập'    => $row->entry_count,
 *             ];
 *         }
 *     }
 *
 * Provider được resolve qua container nên inject service/repository thoải mái.
 */
interface ReportKpiProvider
{
    /**
     * @param  string $date  Ngày báo cáo, định dạng Y-m-d
     * @return array<string, string|int|float>  nhãn hiển thị => giá trị
     */
    public function kpi(string $date): array;
}
