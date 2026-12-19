import assert from "node:assert";
import { createRequire } from "node:module";
const C = createRequire(import.meta.url)("../assets/core.js");

// duration round-trip (8h day)
assert.equal(C.parseDuration("PT40H0M0S"), 5);
assert.equal(C.parseDuration("P2DT4H0M0S"), 2.5);
assert.equal(C.formatDuration(5), "PT40H0M0S");

// predecessors round-trip
assert.deepEqual(C.parsePredecessors("2, 3FS+2d, 4SS-1d"), [
  { id: 2, type: "FS", lagDays: 0 },
  { id: 3, type: "FS", lagDays: 2 },
  { id: 4, type: "SS", lagDays: -1 },
]);
assert.equal(C.formatPredecessors(C.parsePredecessors("2, 3FS+2d")), "2, 3FS+2d");

// critical path: A(3) -> B(2) -> D(1) is critical, C(1) has slack
const tasks = [
  { id: 1, name: "A", start: "2027-01-01", durationDays: 3 },
  { id: 2, name: "B", start: "2027-01-04", durationDays: 2, predecessors: [{ id: 1, type: "FS", lagDays: 0 }] },
  { id: 3, name: "C", start: "2027-01-04", durationDays: 1, predecessors: [{ id: 1, type: "FS", lagDays: 0 }] },
  { id: 4, name: "D", start: "2027-01-06", durationDays: 1, predecessors: [{ id: 2, type: "FS", lagDays: 0 }, { id: 3, type: "FS", lagDays: 0 }] },
].map((t, i) => C.normalizeTask(t, i));
const { critical, projectEnd } = C.criticalPath(tasks);
assert.equal(projectEnd, 6);
assert.deepEqual([...critical].sort(), [1, 2, 4]);

// MSPDI export contains links, resources, assignments
const xml = C.toMSPDI({ name: "測試專案", tasks: tasks.map((t) => ({ ...t, resource: t.id === 1 ? "PM" : "" })) });
assert.match(xml, /<Name>測試專案<\/Name>/);
assert.match(xml, /<PredecessorUID>1<\/PredecessorUID>/);
assert.match(xml, /<Name>PM<\/Name>/);
assert.match(xml, /<TaskUID>1<\/TaskUID>/);

// CSV round-trip
const csv = C.toCSV({ name: "x", tasks });
const back = C.parseCSV(csv);
assert.equal(back.tasks.length, 4);
assert.equal(back.tasks[3].predecessors.length, 2);

// Mermaid
const mermaid = C.toMermaid({ name: "測試", tasks });
assert.match(mermaid, /^gantt\n/);
assert.match(mermaid, /crit, t1, 2027-01-01, 3d/);

console.log("all core tests passed");

// MPXJ JSON adapter (.mpp/.mpt/.mpx read in browser)
const mpxj = C.fromMpxjJson({
  ok: true, format: "mpp14",
  project: { title: "測試專案" },
  tasks: [
    { uid: 1, id: 1, name: "設計", start: "2026-12-21T08:00", finish: "2026-12-25T17:00",
      duration: { value: 5, unit: "DAYS" }, percentComplete: 40, level: 1, predecessors: [] },
    { uid: 2, id: 2, name: "開發", start: "2026-12-28T08:00", finish: "2027-01-08T17:00",
      duration: { value: 80, unit: "HOURS" }, percentComplete: 0, level: 1,
      predecessors: [{ uid: 1, type: "FS", lag: { value: 1, unit: "DAYS" } }] },
    { uid: 3, id: 3, name: null, blank: true },
  ],
  resources: [{ uid: 10, name: "小明" }],
  assignments: [{ task: 2, resource: 10 }],
});
assert.equal(mpxj.name, "測試專案");
assert.equal(mpxj.format, "mpp14");
assert.equal(mpxj.tasks.length, 2);
assert.equal(mpxj.tasks[1].durationDays, 10);
assert.deepEqual(mpxj.tasks[1].predecessors, [{ id: 1, type: "FS", lagDays: 1 }]);
assert.equal(mpxj.tasks[1].resource, "小明");
assert.throws(() => C.fromMpxjJson({ ok: false, error: "PASSWORD_PROTECTED" }), /密碼/);

// MPX export
const mpx = C.toMPX(mpxj);
assert.ok(mpx.startsWith("MPX,GanttBridge,4.0,ANSI"));
assert.ok(mpx.includes("60,ID,Name,Duration,Start,Finish"));
assert.ok(mpx.includes("70,2,開發,10d"));
assert.ok(mpx.includes("75,1,1.00"));
console.log("mpxj adapter + mpx export tests passed");

// working calendar
const cal = { mode: "work", weekend: [0, 6], holidays: ["2026-12-25"] };
const fri = C.parseDate("2026-12-18"); // Friday
assert.equal(C.fmtDate(C.addWorkDays(fri, 1, cal)), "2026-12-21"); // skip weekend -> Monday
assert.equal(C.fmtDate(C.addWorkDays(C.parseDate("2026-12-24"), 1, cal)), "2026-12-28"); // holiday+weekend
assert.equal(C.workDaysBetween(fri, C.parseDate("2026-12-21"), cal), 1);
assert.equal(C.fmtDate(C.addWorkDays(fri, 3, { mode: "calendar" })), "2026-12-21");
assert.equal(C.isWorkDay(C.parseDate("2026-12-25"), cal), false);
console.log("calendar tests passed");

// mpp calendar mapping
const withCal = C.fromMpxjJson({ ok: true, format: "mpp14",
  project: { title: "P", calendarUid: 2 },
  tasks: [{ uid: 1, id: 1, name: "A", start: "2026-12-21T08:00", finish: "2026-12-25T17:00",
            duration: { value: 5, unit: "DAYS" }, level: 1, predecessors: [] }],
  calendars: [{ uid: 2, name: "標準", parent: null,
    week: [{day:"mon",working:true},{day:"tue",working:true},{day:"wed",working:true},
           {day:"thu",working:true},{day:"fri",working:true},{day:"sat",working:false},{day:"sun",working:false}],
    exceptions: [
      { name: "元旦", from: "2027-01-01", to: "2027-01-01", working: false },
      { name: "補班", from: "2027-01-02", to: "2027-01-02", working: true },
    ] }],
});
assert.deepEqual(withCal.calendar.weekend, [6, 0]);
assert.deepEqual(withCal.calendar.holidays, ["2027-01-01"]);
assert.deepEqual(withCal.calendar.extraWorkdays, ["2027-01-02"]);
assert.equal(C.isWorkDay(C.parseDate("2027-01-02"), withCal.calendar), true); // Saturday makeup day
console.log("mpp calendar tests passed");
