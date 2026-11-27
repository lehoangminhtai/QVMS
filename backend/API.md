# QVMS API

Base: `{backend}/?c=Controller&m=method` — local `http://localhost/qvms/backend/`, NAS `/web_develop/qvms/backend/`.
Every response is `{ success, data? }`; errors are `{ success:false, code, message }` (422 validation, 404, 409).
Write endpoints accept **POST + JSON** only (GET → 405). Field names are camelCase, the same shapes as the FE types
(`ValidationTask`, `TaskInput`, `MasterData`).

| Endpoint | Body | Returns |
|---|---|---|
| `GET Task@index` | — | `ValidationTask[]` by `sort_order`, with `approvers[]`, `history[]`, `source` |
| `Task@store` | `TaskInput` | created task (201) |
| `Task@update` | `{id, ...TaskInput}` | task; history events are derived on the server |
| `Task@updateDates` | `{id, mustStart, mustCompleted}` | task (Gantt drag / resize) |
| `Task@destroy` | `{ids: string[]}` | `{deleted}` |
| `Task@approval` | `{id, approver, action: APPROVE\|REJECT\|COMMENT\|RESET, comment?}` | task — comment required for REJECT/COMMENT; never changes task status |
| `Task@reorder` | `{ids: string[]}` | — (row order for Gantt / table) |
| `Task@import` | `{mode: merge\|replace, tasks[], itemTypes[], approverNames[]}` | `{added, updated}` — merge matches Family/Lines/Process/Items (case/space-insensitive) |
| `Task@reset` | `{confirm: "RESET"}` | — restores `database/seeders/data/qvms_seed.json` |
| `GET Master@index` | — | `MasterData` |
| `Master@store` | `{kind, value, type?}` | `MasterData` (409 `duplicate`) |
| `Master@rename` | `{kind, from, to}` | `MasterData`; referencing tasks are updated |
| `Master@destroy` | `{kind, value, cascade?}` | `MasterData` — 409 `in_use` while tasks use it, unless `cascade: true`: deletes those tasks (approvals + history cascade); for `approvers` removes that approver from the tasks instead |
| `Master@setItemType` | `{name, type: Doc\|Run}` | `MasterData`; tasks with that item get the new type |

`kind` ∈ `families, lines, processes, items, owners, approvers`.

## Data

Database `qvms` (MariaDB): `validation_tasks`, `task_approvals` (one row per approver — Jasime, Liping, Annie, James,
Toby stay separate), `task_history`, `master_values`. Schema: `database/migrations/2026_11_27_000100_create_qvms_tables.php`.

Seed = the 81 rows of `Nova&Puro_ValidationMaster_20261126V3.xlsx`, produced by the FE Excel parser
(`npm run seed:build` in the FE repo → `database/seeders/data/qvms_seed.json`), so seed and the Import screen agree.

```bash
php artisan migrate --seed          # first time
php artisan db:seed --force         # back to the original workbook (same as Settings › Reset data)
```

String values are stored exactly as in Excel (no trimming for `?c=Task` / `?c=Master`, see `bootstrap/app.php`).
