import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("native class attendance uses the complete server roster and atomic bulk endpoint",async()=>{
 const [screen,api,dashboard]=await Promise.all([read("app/attendance-register.tsx"),read("src/api.ts"),read("app/index.tsx")]);
 assert.match(screen,/getInstitutionCourseAttendanceRoster/);
 assert.match(screen,/saveInstitutionCourseAttendanceBulk/);
 assert.match(screen,/Save attendance for/);
 assert.match(screen,/All present/);
 assert.match(api,/attendance\/roster/);
 assert.match(api,/attendance\/bulk/);
 assert.match(dashboard,/router\.push\("\/attendance-register"\)/);
 assert.match(screen,/\["institution_admin","reviewer"\]/);
});
