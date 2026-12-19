"use strict";
/* GanttBridge core: pure model / format functions (browser + Node tests). */

const DAY = 86400000;
const LINK_TYPES = { 0: "FF", 1: "FS", 2: "SF", 3: "SS" };
const LINK_CODES = { FF: 0, FS: 1, SF: 2, SS: 3 };

function parseDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
function fmtDate(d) {
  if (!d) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function fmtDateTime(d) {
  if (!d) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${fmtDate(d)}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
}
function addDays(d, n) {
  return new Date(d.getTime() + n * DAY);
}
function diffDays(a, b) {
  return Math.round((b - a) / DAY);
}

/* ISO-8601 duration (MSPDI) <-> working days at 8h/day. */
function parseDuration(text) {
  if (!text) return 0;
  const m = String(text).match(
    /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/
  );
  if (!m) return 0;
  const hours =
    Number(m[1] || 0) * 8 + Number(m[2] || 0) + Number(m[3] || 0) / 60;
  return Math.round((hours / 8) * 100) / 100;
}
function formatDuration(days) {
  const hours = Math.round(days * 8 * 100) / 100;
  return `PT${hours}H0M0S`;
}

/* "2, 3FS+2d, 4SS-1d" <-> [{id, type, lagDays}] */
function parsePredecessors(text) {
  if (!text) return [];
  return String(text)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^(\d+)\s*(FS|SS|FF|SF)?\s*([+-]\d+(?:\.\d+)?)?\s*d?$/i);
      if (!m) return null;
      return {
        id: Number(m[1]),
        type: (m[2] || "FS").toUpperCase(),
        lagDays: Number(m[3] || 0),
      };
    })
    .filter(Boolean);
}
function formatPredecessors(preds) {
  return (preds || [])
    .map((p) => {
      const lag = p.lagDays ? `${p.lagDays > 0 ? "+" : ""}${p.lagDays}d` : "";
      return `${p.id}${p.type === "FS" && !lag ? "" : p.type}${lag}`;
    })
    .join(", ");
}

function normalizeTask(raw, index) {
  const start = parseDate(raw.start) || new Date();
  let finish = parseDate(raw.finish);
  let duration = Number(raw.durationDays);
  if (!finish && Number.isFinite(duration)) finish = addDays(start, duration);
  if (!finish) finish = addDays(start, 1);
  if (!Number.isFinite(duration)) duration = Math.max(0, diffDays(start, finish));
  return {
    id: Number(raw.id) || index + 1,
    uid: Number(raw.uid) || Number(raw.id) || index + 1,
    name: String(raw.name || `任務 ${index + 1}`),
    start, finish,
    durationDays: duration,
    percent: Math.min(100, Math.max(0, Number(raw.percent) || 0)),
    predecessors: raw.predecessors || [],
    resource: String(raw.resource || ""),
    milestone: Boolean(raw.milestone) || duration === 0,
    summary: Boolean(raw.summary),
    outlineLevel: Number(raw.outlineLevel) || 1,
    notes: String(raw.notes || ""),
  };
}

/* ---- MSPDI (Microsoft Project XML) import ---- */
function parseMSPDI(xmlText, DOMParserImpl) {
  const Parser = DOMParserImpl || globalThis.DOMParser;
  const doc = new Parser().parseFromString(xmlText, "text/xml");
  if (doc.querySelector("parsererror")) throw new Error("XML 解析失敗");
  const text = (el, tag) => el.querySelector(`:scope > ${tag}`)?.textContent?.trim() || "";

  const resources = new Map();
  doc.querySelectorAll("Resources > Resource").forEach((r) => {
    const uid = text(r, "UID");
    const name = text(r, "Name");
    if (uid && name) resources.set(uid, name);
  });
  const assignments = new Map();
  doc.querySelectorAll("Assignments > Assignment").forEach((a) => {
    const taskUid = text(a, "TaskUID");
    const resName = resources.get(text(a, "ResourceUID"));
    if (taskUid && resName) {
      assignments.set(taskUid, [...(assignments.get(taskUid) || []), resName]);
    }
  });

  const uidToId = new Map();
  const rawTasks = [...doc.querySelectorAll("Tasks > Task")];
  rawTasks.forEach((t) => uidToId.set(text(t, "UID"), Number(text(t, "ID"))));

  const tasks = rawTasks
    .filter((t) => text(t, "Name"))
    .map((t, i) => {
      const preds = [...t.querySelectorAll(":scope > PredecessorLink")].map((link) => ({
        id: uidToId.get(text(link, "PredecessorUID")),
        type: LINK_TYPES[text(link, "Type")] || "FS",
        // MSPDI LinkLag is in tenths of a minute; 4800 = one 8h day.
        lagDays: Math.round((Number(text(link, "LinkLag") || 0) / 4800) * 100) / 100,
      })).filter((p) => p.id);
      return normalizeTask({
        id: Number(text(t, "ID")) || i + 1,
        uid: Number(text(t, "UID")) || i + 1,
        name: text(t, "Name"),
        start: text(t, "Start"),
        finish: text(t, "Finish"),
        durationDays: parseDuration(text(t, "Duration")),
        percent: Number(text(t, "PercentComplete") || 0),
        predecessors: preds,
        resource: (assignments.get(text(t, "UID")) || []).join(", "),
        milestone: text(t, "Milestone") === "1",
        summary: text(t, "Summary") === "1",
        outlineLevel: Number(text(t, "OutlineLevel") || 1),
        notes: text(t, "Notes"),
      }, i);
    });

  const name =
    doc.querySelector("Project > Name")?.textContent?.trim() ||
    doc.querySelector("Project > Title")?.textContent?.trim() ||
    "匯入的專案";
  return { name, tasks };
}

/* ---- MSPDI export (opens directly in Microsoft Project) ---- */
function escXml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  }[c]));
}
function toMSPDI(project) {
  const tasks = project.tasks;
  const resourceNames = [...new Set(
    tasks.flatMap((t) => t.resource.split(",").map((s) => s.trim()).filter(Boolean))
  )];
  const resourceUid = new Map(resourceNames.map((n, i) => [n, i + 1]));
  const idToUid = new Map(tasks.map((t) => [t.id, t.uid]));

  const taskXml = tasks.map((t) => {
    const links = t.predecessors.map((p) => `
      <PredecessorLink>
        <PredecessorUID>${idToUid.get(p.id) ?? p.id}</PredecessorUID>
        <Type>${LINK_CODES[p.type] ?? 1}</Type>
        <CrossProject>0</CrossProject>
        <LinkLag>${Math.round(p.lagDays * 4800)}</LinkLag>
        <LagFormat>7</LagFormat>
      </PredecessorLink>`).join("");
    return `    <Task>
      <UID>${t.uid}</UID>
      <ID>${t.id}</ID>
      <Name>${escXml(t.name)}</Name>
      <Type>1</Type>
      <IsNull>0</IsNull>
      <Start>${fmtDateTime(t.start)}</Start>
      <Finish>${fmtDateTime(t.finish)}</Finish>
      <Duration>${formatDuration(t.durationDays)}</Duration>
      <DurationFormat>7</DurationFormat>
      <PercentComplete>${Math.round(t.percent)}</PercentComplete>
      <Milestone>${t.milestone ? 1 : 0}</Milestone>
      <Summary>${t.summary ? 1 : 0}</Summary>
      <OutlineLevel>${t.outlineLevel}</OutlineLevel>${t.notes ? `
      <Notes>${escXml(t.notes)}</Notes>` : ""}${links}
    </Task>`;
  }).join("\n");

  const resourceXml = resourceNames.map((n) => `    <Resource>
      <UID>${resourceUid.get(n)}</UID>
      <ID>${resourceUid.get(n)}</ID>
      <Name>${escXml(n)}</Name>
      <Type>1</Type>
    </Resource>`).join("\n");

  let assignmentUid = 1;
  const assignmentXml = tasks.flatMap((t) =>
    t.resource.split(",").map((s) => s.trim()).filter(Boolean).map((n) => `    <Assignment>
      <UID>${assignmentUid++}</UID>
      <TaskUID>${t.uid}</TaskUID>
      <ResourceUID>${resourceUid.get(n)}</ResourceUID>
    </Assignment>`)
  ).join("\n");

  const start = tasks.length ? new Date(Math.min(...tasks.map((t) => t.start))) : new Date();
  const finish = tasks.length ? new Date(Math.max(...tasks.map((t) => t.finish))) : new Date();
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <SaveVersion>14</SaveVersion>
  <Name>${escXml(project.name)}</Name>
  <Title>${escXml(project.name)}</Title>
  <ScheduleFromStart>1</ScheduleFromStart>
  <StartDate>${fmtDateTime(start)}</StartDate>
  <FinishDate>${fmtDateTime(finish)}</FinishDate>
  <DefaultStartTime>08:00:00</DefaultStartTime>
  <DefaultFinishTime>17:00:00</DefaultFinishTime>
  <MinutesPerDay>480</MinutesPerDay>
  <MinutesPerWeek>2400</MinutesPerWeek>
  <DaysPerMonth>20</DaysPerMonth>
  <Tasks>
${taskXml}
  </Tasks>
  <Resources>
${resourceXml}
  </Resources>
  <Assignments>
${assignmentXml}
  </Assignments>
</Project>
`;
}

/* ---- CSV ---- */
function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim())) rows.push(row);
  if (!rows.length) return { name: "匯入的專案", tasks: [] };

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => header.findIndex((h) => names.includes(h));
  const idx = {
    id: col("id", "編號"), name: col("name", "task", "任務", "任務名稱", "名稱"),
    start: col("start", "開始", "開始日期"), finish: col("finish", "end", "完成", "完成日期"),
    duration: col("duration", "工期", "工期(天)"), percent: col("percent", "% complete", "完成%", "完成百分比"),
    preds: col("predecessors", "前置任務", "前置"), resource: col("resource", "resources", "資源"),
    milestone: col("milestone", "里程碑"),
  };
  const tasks = rows.slice(1).map((r, i) => normalizeTask({
    id: Number(r[idx.id]) || i + 1,
    name: r[idx.name] || `任務 ${i + 1}`,
    start: r[idx.start], finish: r[idx.finish],
    durationDays: idx.duration >= 0 ? Number(r[idx.duration]) : undefined,
    percent: Number(String(r[idx.percent] || "").replace("%", "")),
    predecessors: parsePredecessors(r[idx.preds]),
    resource: r[idx.resource] || "",
    milestone: /^(1|true|yes|是)$/i.test((r[idx.milestone] || "").trim()),
  }, i));
  return { name: "匯入的專案", tasks };
}
function toCSV(project) {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [["ID", "Name", "Start", "Finish", "Duration", "Percent", "Predecessors", "Resource", "Milestone"].join(",")];
  for (const t of project.tasks) {
    lines.push([t.id, q(t.name), fmtDate(t.start), fmtDate(t.finish), t.durationDays,
      Math.round(t.percent), q(formatPredecessors(t.predecessors)), q(t.resource),
      t.milestone ? 1 : 0].join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/* ---- Critical path (CPM, FS/SS/FF/SF with lag, calendar days) ---- */
function criticalPath(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const es = new Map(), ef = new Map();
  const visiting = new Set();
  function forward(t) {
    if (ef.has(t.id)) return;
    if (visiting.has(t.id)) return; // cycle guard
    visiting.add(t.id);
    let start = 0;
    for (const p of t.predecessors) {
      const pred = byId.get(p.id);
      if (!pred) continue;
      forward(pred);
      const lag = p.lagDays || 0;
      const constraint =
        p.type === "SS" ? es.get(pred.id) + lag :
        p.type === "FF" ? ef.get(pred.id) + lag - t.durationDays :
        p.type === "SF" ? es.get(pred.id) + lag - t.durationDays :
        ef.get(pred.id) + lag; // FS
      start = Math.max(start, constraint);
    }
    visiting.delete(t.id);
    es.set(t.id, start);
    ef.set(t.id, start + t.durationDays);
  }
  tasks.forEach(forward);
  const projectEnd = Math.max(0, ...ef.values());
  const successors = new Map(tasks.map((t) => [t.id, []]));
  for (const t of tasks) {
    for (const p of t.predecessors) {
      if (successors.has(p.id)) successors.get(p.id).push({ task: t, link: p });
    }
  }
  const lf = new Map(), ls = new Map();
  const visitingBack = new Set();
  function backward(t) {
    if (lf.has(t.id)) return;
    if (visitingBack.has(t.id)) return;
    visitingBack.add(t.id);
    let finish = projectEnd;
    for (const { task: succ, link } of successors.get(t.id) || []) {
      backward(succ);
      const lag = link.lagDays || 0;
      const constraint =
        link.type === "SS" ? ls.get(succ.id) - lag + t.durationDays :
        link.type === "FF" ? lf.get(succ.id) - lag :
        link.type === "SF" ? lf.get(succ.id) - lag + t.durationDays :
        ls.get(succ.id) - lag; // FS
      finish = Math.min(finish, constraint);
    }
    visitingBack.delete(t.id);
    lf.set(t.id, finish);
    ls.set(t.id, finish - t.durationDays);
  }
  tasks.forEach(backward);
  const critical = new Set(
    tasks.filter((t) => Math.abs((ls.get(t.id) ?? 0) - (es.get(t.id) ?? 0)) < 1e-6)
      .map((t) => t.id)
  );
  return { critical, projectEnd };
}

/* ---- Mermaid gantt ---- */
function toMermaid(project) {
  const { critical } = criticalPath(project.tasks);
  const lines = [
    "gantt",
    `    title ${project.name.replace(/[:#]/g, "")}`,
    "    dateFormat YYYY-MM-DD",
    "    axisFormat %m/%d",
  ];
  let section = null;
  for (const t of project.tasks) {
    if (t.summary) {
      section = t.name;
      lines.push(`    section ${section.replace(/[:#]/g, "")}`);
      continue;
    }
    const tags = [];
    if (critical.has(t.id)) tags.push("crit");
    if (t.milestone) tags.push("milestone");
    else if (t.percent >= 100) tags.push("done");
    else if (t.percent > 0) tags.push("active");
    const id = `t${t.id}`;
    const name = t.name.replace(/[:#]/g, "");
    if (t.milestone) {
      lines.push(`    ${name} :${tags.join(", ")}, ${id}, ${fmtDate(t.start)}, 0d`);
    } else {
      const dur = Math.max(1, Math.round(t.durationDays));
      lines.push(`    ${name} :${tags.length ? tags.join(", ") + ", " : ""}${id}, ${fmtDate(t.start)}, ${dur}d`);
    }
  }
  return lines.join("\n") + "\n";
}


/* ---- MPXJ (TeaVM) JSON adapter: .mpp/.mpt/.mpx read in the browser ---- */
function mpxjDurationDays(d) {
  if (!d || d.value == null) return null;
  const v = Number(d.value);
  switch ((d.unit || "DAYS").toUpperCase()) {
    case "MINUTES": case "ELAPSED_MINUTES": return v / 480;
    case "HOURS": case "ELAPSED_HOURS": return v / 8;
    case "WEEKS": case "ELAPSED_WEEKS": return v * 5;
    case "MONTHS": case "ELAPSED_MONTHS": return v * 20;
    default: return v; // DAYS / ELAPSED_DAYS
  }
}
function calendarFromMpxj(data) {
  const cals = data.calendars || [];
  if (!cals.length) return undefined;
  const uid = data.project && data.project.calendarUid;
  const cal = cals.find((c) => c.uid === uid) || cals.find((c) => !c.parent) || cals[0];
  const dayIdx = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const weekend = (cal.week || []).filter((d) => !d.working)
    .map((d) => dayIdx[d.day]).filter((d) => d != null);
  const holidays = [], extraWorkdays = [];
  const expand = (from, to, list) => {
    let d = parseDate(String(from).slice(0, 10));
    const end = parseDate(String(to).slice(0, 10));
    if (!d || !end) return;
    for (let i = 0; i < 3660 && d <= end; i++) { list.push(fmtDate(d)); d = addDays(d, 1); }
  };
  for (const e of cal.exceptions || []) {
    expand(e.from, e.to, e.working ? extraWorkdays : holidays);
  }
  return { mode: "work", weekend, holidays, extraWorkdays,
           name: cal.name || "", source: "mpp" };
}

function fromMpxjJson(data) {
  if (!data || data.ok !== true) {
    const code = data && data.error;
    throw new Error(code === "PASSWORD_PROTECTED" ? "檔案有密碼保護，無法讀取"
      : code === "UNSUPPORTED_VERSION" ? "不支援的 Microsoft Project 版本"
      : "不是有效的 Microsoft Project 檔案");
  }
  const uidToId = new Map();
  const rawTasks = (data.tasks || []).filter((t) => !t.blank && t.name != null && t.level !== 0); // drop project root summary
  rawTasks.forEach((t, i) => uidToId.set(t.uid, t.id != null ? t.id : i + 1));
  const resName = new Map((data.resources || []).map((r) => [r.uid, r.name || ""]));
  const taskRes = new Map();
  for (const a of data.assignments || []) {
    const n = resName.get(a.resource);
    if (n) taskRes.set(a.task, [...(taskRes.get(a.task) || []), n]);
  }
  const tasks = rawTasks.map((t, i) => normalizeTask({
    id: uidToId.get(t.uid), uid: t.uid, name: t.name,
    start: t.start, finish: t.finish,
    durationDays: mpxjDurationDays(t.duration),
    percent: t.percentComplete, milestone: t.milestone, summary: t.summary,
    outlineLevel: t.level,
    resource: t.resources || (taskRes.get(t.uid) || []).join(", "),
    predecessors: (t.predecessors || [])
      .filter((r) => uidToId.has(r.uid))
      .map((r) => ({ id: uidToId.get(r.uid), type: r.type || "FS",
                     lagDays: mpxjDurationDays(r.lag) || 0 })),
  }, i));
  return { name: (data.project && data.project.title) || "Microsoft Project 專案",
           format: data.format || "", tasks,
           calendar: calendarFromMpxj(data) };
}

/* ---- MPX (Microsoft Project Exchange) export ---- */
function toMPX(project) {
  const q = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const d = (date) => {
    const x = parseDate(date);
    return `${String(x.getDate()).padStart(2, "0")}/${String(x.getMonth() + 1).padStart(2, "0")}/${x.getFullYear()}`; // MPXJ default dd/MM/yyyy
  };
  const resources = [...new Set(project.tasks.flatMap((t) =>
    String(t.resource || "").split(/[,;]/).map((r) => r.trim()).filter(Boolean)))];
  const lines = [
    "MPX,GanttBridge,4.0,ANSI",
    `30,${q(project.name)}`,
  ];
  if (resources.length) {
    lines.push("40,ID,Name", "41,40,1");
    resources.forEach((r, i) => lines.push(`50,${i + 1},${q(r)}`));
  }
  lines.push("60,ID,Name,Duration,Start,Finish,% Complete,Predecessors,Milestone,Outline Level",
    "61,90,1,40,50,51,44,70,81,3");
  for (const t of project.tasks) {
    const pred = formatPredecessors(t.predecessors);
    lines.push(["70", t.id, q(t.name), `${t.durationDays}d`, d(t.start), d(t.finish),
      `${Math.round(t.percent)}%`, q(pred), t.milestone ? "Yes" : "No", t.outlineLevel].join(","));
    const names = String(t.resource || "").split(/[,;]/).map((r) => r.trim()).filter(Boolean);
    for (const n of names) lines.push(`75,${resources.indexOf(n) + 1},1.00`);
  }
  return lines.join("\r\n") + "\r\n";
}

const GanttCore = {
  DAY, parseDate, fmtDate, fmtDateTime, addDays, diffDays,
  parseDuration, formatDuration, parsePredecessors, formatPredecessors,
  normalizeTask, parseMSPDI, toMSPDI, parseCSV, toCSV,
  criticalPath, toMermaid, fromMpxjJson, toMPX,
  isWorkDay, addWorkDays, workDaysBetween,
};
if (typeof module !== "undefined" && module.exports) module.exports = GanttCore;
if (typeof globalThis !== "undefined") globalThis.GanttCore = GanttCore;

/* ---- working calendar ---- */
// calendar: { mode: "work"|"calendar", weekend: [0,6] (0=Sun), holidays: ["2026-01-01"] }
function isWorkDay(date, cal) {
  if (!cal || cal.mode === "calendar") return true;
  if ((cal.extraWorkdays || []).includes(fmtDate(date))) return true;
  const weekend = cal.weekend || [0, 6];
  if (weekend.includes(date.getDay())) return false;
  return !(cal.holidays || []).includes(fmtDate(date));
}
function addWorkDays(start, days, cal) {
  if (!cal || cal.mode === "calendar" || days === 0) return addDays(start, days);
  let d = new Date(start), remaining = days;
  const step = days > 0 ? 1 : -1;
  while (remaining !== 0) {
    d = addDays(d, step);
    if (isWorkDay(d, cal)) remaining -= step;
  }
  return d;
}
function workDaysBetween(start, finish, cal) {
  if (!cal || cal.mode === "calendar") return diffDays(start, finish);
  let count = 0, d = new Date(start);
  const step = finish >= start ? 1 : -1;
  while (fmtDate(d) !== fmtDate(finish)) {
    d = addDays(d, step);
    if (isWorkDay(d, cal)) count += step;
    if (Math.abs(count) > 10000) break;
  }
  return count;
}
