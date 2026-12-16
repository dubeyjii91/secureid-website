import test from "node:test";
import assert from "node:assert/strict";
import { isValidAttendanceDate } from "../src/attendance-date.mjs";

test("accepts valid ISO calendar dates", () => {
  assert.equal(isValidAttendanceDate("2026-12-16"), true);
  assert.equal(isValidAttendanceDate("2024-02-29"), true);
});

test("rejects malformed dates and impossible calendar dates", () => {
  for (const value of ["", "2026-2-06", "2026/12/16", "1999-12-16", "2026-02-29", "2026-04-31", "2026-13-01", "2026-00-10"]) {
    assert.equal(isValidAttendanceDate(value), false, value);
  }
});
