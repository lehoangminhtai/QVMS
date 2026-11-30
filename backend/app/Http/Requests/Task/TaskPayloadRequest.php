<?php

namespace App\Http\Requests\Task;

use App\Services\Task\TaskService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** Body của Task@store / Task@update — đúng shape `TaskInput` (camelCase) của FE. */
class TaskPayloadRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'family'                 => ['required', 'string', 'max:50'],
            'lines'                  => ['required', 'string', 'max:100'],
            'process'                => ['required', 'string', 'max:50'],
            'items'                  => ['required', 'string', 'max:100'],
            'type'                   => ['nullable', Rule::in(['Doc', 'Run'])], // server derives it from Items
            'documents'              => ['nullable', 'string', 'max:100'],
            'mustStart'              => ['nullable', 'date_format:Y-m-d'],
            'mustCompleted'          => ['nullable', 'date_format:Y-m-d'], // must be after mustStart: TaskService::derive
            'documentOwner'          => ['nullable', 'string', 'max:100'],
            'documentSubmission'     => ['nullable', 'date_format:Y-m-d'],
            'status'                 => ['required', Rule::in(TaskService::STATUSES)],
            'approvers'              => ['sometimes', 'array'], // create: the ticked approvers (Doc, ≥ 1); omitted → every APPROVER user
            'approvers.*.name'       => ['required', 'string', 'max:50'],
            'approvers.*.status'     => ['required', Rule::in(TaskService::APPROVAL_STATUSES)],
            'approvers.*.comment'    => ['nullable', 'string', 'max:1000'],
            'approvers.*.approvedAt' => ['nullable', 'string'],
        ];
    }
}
