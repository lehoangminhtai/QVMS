/**
 * Sinh seed cho backend từ workbook gốc, bằng ĐÚNG bộ parse của màn hình Import.
 *   npm run seed:build            (mặc định: src/data/seed.xlsx → backend/database/seeders/data/qvms_seed.json)
 *   npm run seed:build -- <xlsx> <out.json>
 * Sau đó ở backend: php artisan migrate:fresh --seed  (hoặc Settings › Reset dữ liệu).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseWorkbook } from "../src/services/data/excelService";

const src = process.argv[2] ?? "src/data/seed.xlsx";
const out = process.argv[3] ?? process.env.QVMS_SEED_OUT ?? "C:/xampp/htdocs/qvms/backend/database/seeders/data/qvms_seed.json";

const buf = readFileSync(src);
const res = parseWorkbook(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
const errors = res.issues.filter((i) => i.level === "error");
if (errors.length) {
  console.error("Invalid rows:", errors);
  process.exit(1);
}
writeFileSync(out, JSON.stringify({ sheet: res.sheet, tasks: res.tasks, itemTypes: res.itemTypes, approverNames: res.approverNames }, null, 1));
console.log(`${res.tasks.length} tasks, ${res.issues.length} warnings → ${out}`);
