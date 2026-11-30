<?php

namespace App\Services\Task;

use App\Repositories\TaskRepository;

/** Số liệu Dashboard — tính ở server trên đúng tập task đã lọc (FE chỉ hiển thị). */
class DashboardService
{
    private const STATUSES = TaskService::STATUSES;

    public function __construct(private TaskRepository $tasks) {}

    public function build(array $filters): array
    {
        $list = $this->tasks->query($filters);
        // trạng thái / tiến độ chỉ có nghĩa với Doc — Run không gửi, không ký, không trạng thái
        $docs = array_values(array_filter($list, fn ($t) => $t['type'] === 'Doc'));
        $count = fn (string $s) => count(array_filter($docs, fn ($t) => $t['status'] === $s));

        $groupBy = function (string $key) use ($docs) {
            $out = [];
            foreach ($docs as $t) {
                $g = $t[$key];
                $out[$g] ??= ['name' => $g, 'total' => 0] + array_fill_keys(self::STATUSES, 0);
                $out[$g][$t['status']]++;
                $out[$g]['total']++;
            }

            return array_values($out);
        };

        $stages = [];
        foreach ($docs as $t) {
            $stages[$t['items']] ??= ['name' => $t['items'], 'total' => 0, 'done' => 0];
            $stages[$t['items']]['total']++;
            if ($t['status'] === 'COMPLETED') {
                $stages[$t['items']]['done']++;
            }
        }

        $recent = $list;
        usort($recent, fn ($a, $b) => strcmp($b['updatedAt'] ?? '', $a['updatedAt'] ?? ''));

        return [
            'total'        => count($list),
            'kpi'          => array_combine(self::STATUSES, array_map($count, self::STATUSES)),
            'byStatus'     => array_values(array_filter(array_map(fn ($s) => ['status' => $s, 'value' => $count($s)], self::STATUSES), fn ($r) => $r['value'] > 0)),
            'byFamily'     => $groupBy('family'),
            'byProcess'    => $groupBy('process'),
            'stages'       => array_values($stages),
            'pendingApprovals' => array_values(array_filter($list, fn ($t) => $t['status'] === 'PENDING_APPROVAL')),
            'recent'       => array_slice($recent, 0, 8),
        ];
    }
}
