// Run: node scripts/check-date-draft.ts — throws on the first wrong case.
import assert from "node:assert/strict";
import { dateDraftError } from "../src/lib/dateDraft.ts";

const A = "2026-12-01", B = "2026-12-05";
// no dates before → picking one is not enough, both are required
assert.equal(dateDraftError(A, ""), "endMissing");
assert.equal(dateDraftError("", B), "startMissing");
// order: same day is fine (a one-day task), before is not
assert.equal(dateDraftError(A, A), null);
assert.equal(dateDraftError(B, A), "order");
assert.equal(dateDraftError(A, B), null);
// neither date is a valid pair (nothing to save); one date alone never is
assert.equal(dateDraftError("", ""), null);
// an old one-date task must get the other date before it can be saved
assert.equal(dateDraftError(A, ""), "endMissing");
assert.equal(dateDraftError(A, "2026-12-02"), null);
console.log("dateDraft: all cases pass");
