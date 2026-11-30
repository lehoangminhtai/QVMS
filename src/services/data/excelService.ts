import * as XLSX from "xlsx";
import type {
  ApprovalStatus,
  DateField,
  ImportIssue,
  ImportResult,
  ItemType,
  SourceCell,
  TaskStatus,
  TaskType,
  ValidationTask,
} from "@/types";
import { excelSerialToIso, isIsoDate, isoToExcelSerial } from "@/lib/dates";
import { newId, norm, typeForItem } from "@/lib/taskLogic";

export const MAIN_SHEET = "V1.0.1";

export class ExcelImportError extends Error {
  constructor(
    public code: "NO_SHEET" | "MISSING_HEADERS" | "UNREADABLE",
    public detail = "",
  ) {
    super(code);
  }
}

type Field =
  | "family"
  | "lines"
  | "process"
  | "items"
  | "type"
  | "documents"
  | "mustStart"
  | "mustCompleted"
  | "documentOwner"
  | "documentSubmission"
  | "approvers"
  | "status";

const HEADERS: Record<string, Field> = {
  family: "family",
  lines: "lines",
  process: "process",
  items: "items",
  type: "type",
  documents: "documents",
  "must start": "mustStart",
  "must completed": "mustCompleted",
  "document owner": "documentOwner",
  "document submission": "documentSubmission",
  approvers: "approvers",
  status: "status",
};
const REQUIRED: Field[] = ["family", "lines", "process", "items"];

// Workbook labels → the 3 workflow statuses; old labels (in progress / overdue / rejected) were never submitted → NOT_STARTED.
const STATUS_FROM_SOURCE: Record<string, TaskStatus> = {
  "": "NOT_STARTED",
  "not started": "NOT_STARTED",
  "in progress": "NOT_STARTED",
  overdue: "NOT_STARTED",
  rejected: "NOT_STARTED",
  pending: "PENDING_APPROVAL",
  "pending approval": "PENDING_APPROVAL",
  completed: "COMPLETED",
};

export const STATUS_EXPORT_LABEL: Record<TaskStatus, string> = {
  NOT_STARTED: "Not Started",
  PENDING_APPROVAL: "Pending",
  COMPLETED: "Completed",
};

const APPROVAL_EXPORT: Record<ApprovalStatus, string> = { APPROVED: "v", PENDING: "" };

function approvalFromSource(raw: string): ApprovalStatus | undefined {
  const v = raw.trim().toLowerCase();
  if (v === "") return "PENDING";
  if (v === "v" || v === "✓" || v === "✔") return "APPROVED";
  if (v === "?" || v === "？") return "PENDING"; // old "needs review" mark = not signed yet
  return undefined;
}

function readItemTypes(wb: XLSX.WorkBook): ItemType[] {
  const name = wb.SheetNames.find((n) => norm(n) === "table");
  if (!name) return [];
  const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets[name], { header: 1, defval: null });
  const head = (rows[0] ?? []).map((v) => norm(String(v ?? "")));
  const ci = head.indexOf("items");
  const ct = head.indexOf("type");
  if (ci < 0 || ct < 0) return [];
  const out: ItemType[] = [];
  for (const r of rows.slice(1)) {
    const item = r[ci] == null ? "" : String(r[ci]);
    const type = norm(String(r[ct] ?? ""));
    if (item.trim() && (type === "doc" || type === "run")) out.push({ name: item, type: type === "doc" ? "Doc" : "Run" });
  }
  return out;
}

export function parseWorkbook(data: ArrayBuffer, fallbackItemTypes: ItemType[] = []): ImportResult {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(data, { type: "array", cellFormula: true, cellDates: false });
  } catch {
    throw new ExcelImportError("UNREADABLE");
  }

  const sheetName =
    wb.SheetNames.find((n) => n === MAIN_SHEET) ??
    wb.SheetNames.find((n) => {
      const first = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, range: 0 }).slice(0, 5);
      return first.some((row) => row.some((v) => norm(String(v ?? "")) === "family"));
    });
  if (!sheetName) throw new ExcelImportError("NO_SHEET");
  const ws = wb.Sheets[sheetName];
  const range = XLSX.utils.decode_range(ws["!ref"] ?? "A1:A1");
  const cellAt = (r: number, c: number) => ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
  const textAt = (r: number, c: number | undefined) => {
    if (c === undefined) return "";
    const v = cellAt(r, c)?.v;
    return v == null ? "" : String(v);
  };

  // locate header row
  let headerRow = -1;
  for (let r = range.s.r; r <= Math.min(range.s.r + 5, range.e.r) && headerRow < 0; r++)
    for (let c = range.s.c; c <= range.e.c; c++) if (norm(textAt(r, c)) === "family") headerRow = r;
  if (headerRow < 0) throw new ExcelImportError("MISSING_HEADERS", "Family");

  const col: Partial<Record<Field, number>> = {};
  for (let c = range.s.c; c <= range.e.c; c++) {
    const f = HEADERS[norm(textAt(headerRow, c))];
    if (f && col[f] === undefined) col[f] = c;
  }
  const missing = REQUIRED.filter((f) => col[f] === undefined);
  if (missing.length) throw new ExcelImportError("MISSING_HEADERS", missing.join(", "));

  // approver columns: under a merged "Approvers" header (names on the next row), or own headers before Status
  const approverCols: { c: number; name: string }[] = [];
  let dataStart = headerRow + 1;
  const end = col.status ?? range.e.c + 1;
  if (col.approvers !== undefined) {
    dataStart = headerRow + 2;
    for (let c = col.approvers; c < end; c++) {
      const name = textAt(headerRow + 1, c).trim();
      if (name) approverCols.push({ c, name });
    }
  } else {
    const after = col.documentSubmission ?? col.documentOwner ?? col.mustCompleted ?? col.items!;
    for (let c = after + 1; c < end; c++) {
      const name = textAt(headerRow, c).trim();
      if (name && !HEADERS[norm(name)]) approverCols.push({ c, name });
    }
  }

  const tableTypes = readItemTypes(wb);
  const mapping = [...tableTypes, ...fallbackItemTypes];
  const issues: ImportIssue[] = [];
  const tasks: ValidationTask[] = [];
  const invalidRows: number[] = [];
  const now = new Date().toISOString();

  // Resolve simple formulas like "=H10+3" when the workbook carries no cached value.
  const evalSerial = (addr: string, depth = 0): number | undefined => {
    const cell = ws[addr] as XLSX.CellObject | undefined;
    if (!cell || depth > 20) return undefined;
    if (cell.t === "n" && typeof cell.v === "number") return cell.v;
    const m = cell.f?.replace(/\s/g, "").match(/^\$?([A-Z]+)\$?(\d+)(?:([+-])(\d+(?:\.\d+)?))?$/);
    if (!m) return undefined;
    const base = evalSerial(`${m[1]}${m[2]}`, depth + 1);
    if (base === undefined) return undefined;
    const n = m[4] ? Number(m[4]) : 0;
    return m[3] === "-" ? base - n : base + n;
  };

  for (let r = dataStart; r <= range.e.r; r++) {
    const rowNo = r + 1;
    const used = [...Object.values(col), ...approverCols.map((a) => a.c)].some((c) => textAt(r, c).trim() !== "");
    if (!used) continue;

    const rowIssues: ImportIssue[] = [];
    const cells: NonNullable<ValidationTask["source"]>["cells"] = {};
    const issue = (level: ImportIssue["level"], code: string, field?: string, value?: string) =>
      rowIssues.push({ row: rowNo, level, code, field, value });

    const readDate = (field: DateField): string | undefined => {
      const c = col[field];
      if (c === undefined) return undefined;
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr] as XLSX.CellObject | undefined;
      if (!cell) return undefined;
      const src: SourceCell = {};
      if (cell.f) src.formula = `=${cell.f}`;
      let value: string | undefined;
      if (cell.t === "n" && typeof cell.v === "number") value = excelSerialToIso(cell.v);
      else if (cell.t === "d" && cell.v instanceof Date) value = excelSerialToIso(cell.v.getTime() / 86400000 + 25569);
      else if (cell.t === "s" && String(cell.v ?? "").trim()) {
        const text = String(cell.v);
        if (isIsoDate(text.trim())) {
          value = text.trim();
          issue("warning", "TEXT_DATE_PARSED", field, text);
        } else {
          src.text = text;
          issue("warning", "NON_DATE_TEXT", field, text);
        }
      } else if (cell.f) {
        const serial = evalSerial(addr);
        if (serial !== undefined) {
          value = excelSerialToIso(serial);
          issue("warning", "FORMULA_EVALUATED", field, src.formula);
        } else {
          src.unresolved = true;
          issue("warning", "FORMULA_UNRESOLVED", field, src.formula);
        }
      } else if (cell.t === "e" || cell.t === "b") issue("warning", "INVALID_DATE", field, String(cell.v));
      if (src.formula || src.text || src.unresolved) cells[field] = src;
      return value;
    };

    const family = textAt(r, col.family);
    const lines = textAt(r, col.lines);
    const process = textAt(r, col.process);
    const items = textAt(r, col.items);
    for (const [f, v] of [["family", family], ["lines", lines], ["process", process], ["items", items]] as const)
      if (!v.trim()) issue("error", "MISSING_FIELD", f);

    // Type: cached cell value (VLOOKUP result) first, then the Items→Type mapping (case-insensitive)
    const typeCell = col.type !== undefined ? cellAt(r, col.type) : undefined;
    if (typeCell?.f) cells.type = { formula: `=${typeCell.f}` };
    const rawType = norm(typeCell?.v == null ? "" : String(typeCell.v));
    const looked = typeForItem(items, mapping);
    let type: TaskType | undefined = rawType === "doc" ? "Doc" : rawType === "run" ? "Run" : undefined;
    if (!type && rawType) issue("warning", "INVALID_TYPE", "type", String(typeCell?.v));
    if (!type) type = looked;
    if (!type) issue("error", "MISSING_TYPE", "type", items);
    else if (looked && looked !== type) issue("warning", "TYPE_MISMATCH", "type", `${type} ≠ ${looked}`);

    const mustStart = readDate("mustStart");
    const mustCompleted = readDate("mustCompleted");
    const documentSubmission = readDate("documentSubmission");
    if (mustStart && mustCompleted && mustStart > mustCompleted) issue("warning", "DATE_ORDER", "mustStart");

    const rawStatus = textAt(r, col.status);
    let status = STATUS_FROM_SOURCE[norm(rawStatus)];
    if (!status) {
      issue("warning", "UNKNOWN_STATUS", "status", rawStatus);
      status = "NOT_STARTED";
    } else if (rawStatus && !rawStatus.trim()) issue("warning", "WHITESPACE_STATUS", "status", JSON.stringify(rawStatus));

    const rawApprovers: Record<string, string> = {};
    const approvers = approverCols.map(({ c, name }) => {
      const raw = textAt(r, c);
      if (raw) rawApprovers[name] = raw;
      let s = approvalFromSource(raw);
      if (!s) {
        issue("warning", "UNKNOWN_APPROVAL", name, raw);
        s = "PENDING";
      }
      return { name, status: s };
    });

    const opt = (c: number | undefined) => textAt(r, c) || undefined;
    issues.push(...rowIssues);
    if (rowIssues.some((i) => i.level === "error") || !type) {
      invalidRows.push(rowNo);
      continue;
    }
    tasks.push({
      id: newId(),
      family,
      lines,
      process,
      items,
      type,
      documents: opt(col.documents),
      mustStart,
      mustCompleted,
      documentOwner: opt(col.documentOwner),
      documentSubmission,
      approvers,
      status,
      history: [{ id: newId(), at: now, type: "IMPORTED", comment: `${sheetName} · row ${rowNo}` }],
      source: { sheet: sheetName, row: rowNo, status: rawStatus, statusMapped: status, approvers: rawApprovers, cells },
      createdAt: now,
      updatedAt: now,
    });
  }

  return { sheet: sheetName, tasks, invalidRows, issues, itemTypes: tableTypes, approverNames: approverCols.map((a) => a.name) };
}

export function exportTasks(tasks: ValidationTask[], approverNames: string[], itemTypes: ItemType[], fileName: string) {
  const names = [...approverNames];
  for (const t of tasks) for (const a of t.approvers) if (!names.includes(a.name)) names.push(a.name);

  const header = [
    "Family",
    "Lines",
    "Process",
    "Items",
    "Type",
    "Documents",
    "Must Start",
    "Must Completed",
    "Document Owner",
    "Document submission",
    ...names,
    "Status",
  ];
  const dateCols = [6, 7, 9];
  const dateValue = (t: ValidationTask, f: DateField) =>
    isIsoDate(t[f]) ? isoToExcelSerial(t[f]!) : (t.source?.cells[f]?.text ?? "");

  const rows = tasks.map((t) => [
    t.family,
    t.lines,
    t.process,
    t.items,
    t.type,
    t.documents ?? "",
    dateValue(t, "mustStart"),
    dateValue(t, "mustCompleted"),
    t.documentOwner ?? "",
    dateValue(t, "documentSubmission"),
    ...names.map((n) => APPROVAL_EXPORT[t.approvers.find((a) => a.name === n)?.status ?? "PENDING"]),
    t.type === "Run" ? (t.status === "COMPLETED" ? STATUS_EXPORT_LABEL.COMPLETED : "") : t.source && t.source.statusMapped === t.status ? t.source.status : STATUS_EXPORT_LABEL[t.status], // Run: no status
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  for (let r = 1; r <= rows.length; r++)
    for (const c of dateCols) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      if (cell && cell.t === "n") cell.z = "yyyy-mm-dd";
    }
  const cols = header.map((h, i) => ({ wch: dateCols.includes(i) ? 14 : Math.max(10, h.length + 2) }));
  cols[1] = { wch: 24 };
  ws["!cols"] = cols;
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: header.length - 1 } }) };

  const table = XLSX.utils.aoa_to_sheet([["Items", "Type"], ...itemTypes.map((i) => [i.name, i.type])]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, MAIN_SHEET);
  XLSX.utils.book_append_sheet(wb, table, "table");
  XLSX.writeFile(wb, fileName);
}
