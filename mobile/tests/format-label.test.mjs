import test from "node:test";
import assert from "node:assert/strict";
import { formatStudentStatusLabel } from "../src/format-label.mjs";

test("student status labels are readable", () => {
  assert.equal(formatStudentStatusLabel("needs_correction"), "Needs Correction");
  assert.equal(formatStudentStatusLabel("active"), "Active");
  assert.equal(formatStudentStatusLabel(""), "");
});
