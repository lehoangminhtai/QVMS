/**
 * Workflow switch — keep in step with the server's `QVMS_WORKFLOW` (config/api.php `workflow`, default on).
 * ON: Submit, owner-only edit / delete, sign your own row after Submit, automatic Completed.
 * ponytail: OFF = "manual" mode (used while the app was tried out): permissions by role only (any WORKER edits /
 * deletes any task, any APPROVER signs any approver row, any time), no Submit, Status / Owner / Submission typed
 * in the form, no automatic status changes. `true` brings the whole workflow back — see docs/workflow-tam-hoan.md.
 */
export const WORKFLOW = true;
