<?php

namespace App\Repositories;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Đọc validation task kèm approver + lịch sử, trả đúng shape `ValidationTask` của FE
 * (camelCase) để FE không phải map lại.
 */
class TaskRepository
{
    public const TABLE = 'validation_tasks';
    public const APPROVALS = 'task_approvals';
    public const HISTORY = 'task_history';

    /** @return array<int,array<string,mixed>> theo sort_order */
    public function all(): array
    {
        return $this->hydrate(DB::table(self::TABLE)->orderBy('sort_order')->orderBy('created_at')->get()->all());
    }

    public function find(string $id): ?array
    {
        $row = DB::table(self::TABLE)->where('id', $id)->first();

        return $row ? $this->hydrate([$row])[0] : null;
    }

    public function exists(string $id): bool
    {
        return DB::table(self::TABLE)->where('id', $id)->exists();
    }

    public function maxSortOrder(): int
    {
        return (int) DB::table(self::TABLE)->max('sort_order');
    }

    /** @param array<int,object> $rows */
    private function hydrate(array $rows): array
    {
        if (!$rows) {
            return [];
        }
        $ids = array_column($rows, 'id');

        $approvals = [];
        foreach (DB::table(self::APPROVALS)->whereIn('task_id', $ids)->orderBy('position')->get() as $a) {
            $approvals[$a->task_id][] = array_filter([
                'name'       => $a->approver,
                'status'     => $a->status,
                'comment'    => $a->comment,
                'approvedAt' => self::iso($a->approved_at),
            ], fn ($v) => $v !== null);
        }

        $history = [];
        $hist = DB::table(self::HISTORY)->whereIn('task_id', $ids)->orderByDesc('created_at')->get();
        $names = DB::table('users')->whereIn('id', $hist->pluck('actor')->filter()->unique()->all())->pluck('name', 'id');
        foreach ($hist as $h) {
            $history[$h->task_id][] = array_filter([
                'id'       => $h->id,
                'at'       => self::iso($h->created_at),
                'type'     => $h->type,
                'approver' => $h->approver,
                'comment'  => $h->comment,
                'from'     => $h->from_value,
                'to'       => $h->to_value,
                'actor'    => $h->actor,
                'actorName' => $h->actor !== null ? ($names[$h->actor] ?? null) : null,
            ], fn ($v) => $v !== null);
        }

        return array_map(fn (object $r) => array_filter([
            'id'                 => $r->id,
            'family'             => $r->family,
            'lines'              => $r->lines,
            'process'            => $r->process,
            'items'              => $r->items,
            'type'               => $r->type,
            'documents'          => $r->documents,
            'mustStart'          => $r->must_start,
            'mustCompleted'      => $r->must_completed,
            'documentOwner'      => $r->document_owner,
            'documentSubmission' => $r->document_submission,
            'approvers'          => $approvals[$r->id] ?? [],
            'status'             => $r->status,
            'history'            => $history[$r->id] ?? [],
            // stdClass giữ `{}` khi encode lại — FE đọc source.cells như object
            'source'             => $r->source !== null ? json_decode($r->source) : null,
            'createdAt'          => self::iso($r->created_at),
            'updatedAt'          => self::iso($r->updated_at),
        ], fn ($v) => $v !== null), $rows);
    }

    public static function iso(?string $dt): ?string
    {
        return $dt === null ? null : Carbon::parse($dt, config('app.timezone'))->toIso8601String();
    }
}
