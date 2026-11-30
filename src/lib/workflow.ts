/**
 * Workflow switch — keep in step with the server's `QVMS_WORKFLOW` (config/api.php `workflow`).
 * ponytail: OFF while the app is being tried out = "manual" mode: permissions by role only (any WORKER edits /
 * deletes any task, any APPROVER signs any approver row, any time), no Submit, Status / Owner / Submission typed
 * in the form, no automatic status changes. `true` brings the whole workflow back — see docs/workflow-tam-hoan.md.
 */
export const WORKFLOW = false;
