"use strict";
const C = globalThis.GanttCore;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

const SAMPLE = {
  name: "網站改版專案",
  tasks: [
    { id: 1, name: "規劃階段", start: "2026-12-21", finish: "2027-01-08", durationDays: 18, percent: 60, summary: true, outlineLevel: 1 },
    { id: 2, name: "需求訪談", start: "2026-12-21", finish: "2026-12-25", durationDays: 4, percent: 100, resource: "PM", outlineLevel: 2 },
    { id: 3, name: "規格確認", start: "2026-12-28", finish: "2027-01-08", durationDays: 11, percent: 40, predecessors: [{ id: 2, type: "FS", lagDays: 1 }], resource: "PM, 設計", outlineLevel: 2 },
    { id: 4, name: "設計定稿", start: "2027-01-08", finish: "2027-01-08", durationDays: 0, percent: 0, predecessors: [{ id: 3, type: "FS", lagDays: 0 }], milestone: true, outlineLevel: 2 },
    { id: 5, name: "開發階段", start: "2027-01-11", finish: "2027-02-19", durationDays: 39, percent: 0, summary: true, outlineLevel: 1 },
    { id: 6, name: "前端開發", start: "2027-01-11", finish: "2027-02-05", durationDays: 25, percent: 0, predecessors: [{ id: 4, type: "FS", lagDays: 1 }], resource: "前端", outlineLevel: 2 },
    { id: 7, name: "後端 API", start: "2027-01-11", finish: "2027-01-29", durationDays: 18, percent: 0, predecessors: [{ id: 4, type: "FS", lagDays: 1 }], resource: "後端", outlineLevel: 2 },
    { id: 8, name: "整合測試", start: "2027-02-08", finish: "2027-02-19", durationDays: 11, percent: 0, predecessors: [{ id: 6, type: "FS", lagDays: 0 }, { id: 7, type: "FS", lagDays: 0 }], resource: "QA", outlineLevel: 2 },
    { id: 9, name: "正式上線", start: "2027-02-22", finish: "2027-02-22", durationDays: 0, percent: 0, predecessors: [{ id: 8, type: "FS", lagDays: 1 }], milestone: true, outlineLevel: 1 },
  ].map((t, i) => C.normalizeTask(t, i)),
};

let project = load() || structuredClone(SAMPLE);
let zoom = "week";
let selectedIndex = -1;
let selectedSet = new Set();
let clipboardTask = null;
let clipboardTasks = [];
function updateToolbar() {
  // Keep selection state valid after import/delete/render, and only show
  // the task tools when at least one task is really selected.
  selectedSet = new Set([...selectedSet].filter((i) => i >= 0 && i < project.tasks.length));
  if (!selectedSet.size) selectedIndex = -1;
  else if (!selectedSet.has(selectedIndex)) selectedIndex = Math.min(...selectedSet);
  const bar = document.querySelector(".task-tools");
  if (bar) bar.style.display = selectedSet.size ? "inline-flex" : "none";
}
function selectTasks(indices, anchor) {
  selectedSet = new Set(indices);
  selectedIndex = anchor ?? (indices.length ? indices[0] : -1);
  updateToolbar();
}
function copySelection() {
  if (!selectedSet.size) { notice("先點選一條任務。"); return false; }
  clipboardTasks = [...selectedSet].sort((x, y) => x - y).map((i) => project.tasks[i]);
  clipboardTask = clipboardTasks[0];
  notice(clipboardTasks.length > 1 ? `已複製 ${clipboardTasks.length} 項任務。` : `已複製「${clipboardTask.name}」。`);
  return true;
}
function pasteClipboard(afterIndex = selectedIndex) {
  if (!clipboardTask) { notice("尚未複製任務。"); return false; }
  const at = afterIndex >= 0 ? afterIndex + 1 : project.tasks.length;
  const copies = (clipboardTasks.length ? clipboardTasks : [clipboardTask]).map((t) => cloneTask(t));
  project.tasks.splice(at, 0, ...copies);
  selectTasks(copies.map((_, k) => at + k), at);
  renumber(); render();
  return true;
}
window.addEventListener("error", (e) => {
  notice("錯誤：" + e.message, { variant: "error" });
});
document.addEventListener("DOMContentLoaded", () => {});
$("#tool-copy").addEventListener("click", copySelection);
$("#tool-paste").addEventListener("click", () => pasteClipboard());
$("#tool-dup").addEventListener("click", () => {
  if (selectedIndex >= 0) duplicateTask(selectedIndex); else notice("先點選一條任務。");
});
$("#tool-del").addEventListener("click", () => {
  if (selectedIndex >= 0) deleteTask(selectedIndex); else notice("先點選一條任務。");
});

let fitPx = null; // px/day override when fitting whole project
function cal() {
  if (!project.calendar) project.calendar = { mode: "work", weekend: [0, 6], holidays: [] };
  return project.calendar;
}
function finishFrom(start, duration) { return duration <= 0 ? new Date(start) : C.addWorkDays(start, duration - 1, cal()); }
function durationFrom(start, finish) { return Math.max(1, C.workDaysBetween(start, finish, cal()) + 1); }

function load() {
  try {
    const raw = localStorage.getItem("gantt-bridge-project");
    if (!raw) return null;
    const data = JSON.parse(raw);
    data.tasks = data.tasks.map((t, i) => C.normalizeTask(t, i));
    return data;
  } catch { return null; }
}
function save() {
  localStorage.setItem("gantt-bridge-project", JSON.stringify(project, (k, v) =>
    v instanceof Date ? v.toISOString() : v));
}
let toastTimer;
// Toast variants: default auto-dismisses; "loading" stays until replaced by
// the result; "error" stays until dismissed so the message can be read or
// screenshotted (shadcn-style close button).
function notice(msg, opts = {}) {
  const n = $("#notice");
  n.dataset.msg = msg;
  n.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = msg;
  n.appendChild(span);
  n.classList.toggle("error", opts.variant === "error");
  n.setAttribute("role", opts.variant === "error" ? "alert" : "status");
  if (opts.variant === "error") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-close";
    btn.setAttribute("aria-label", "關閉通知");
    btn.textContent = "×";
    btn.addEventListener("click", () => n.classList.remove("show"));
    n.appendChild(btn);
  }
  n.classList.add("show");
  clearTimeout(toastTimer);
  if (opts.variant !== "error" && opts.variant !== "loading") {
    toastTimer = setTimeout(() => n.classList.remove("show"), opts.duration || 3200);
  }
}

function render() {
  $("#project-name").value = project.name;
  fitProjectName();
  if (document.querySelector("#calendar-settings")?.dataset.project !== project.name) {
    document.querySelector("#calendar-settings").dataset.project = project.name;
    renderCalendarSettings();
  }
  renderTable();
  renderGantt();
  $("#mermaid-out").value = C.toMermaid(project);
  const tasks = project.tasks.filter((t) => !t.summary);
  const done = tasks.length
    ? Math.round(tasks.reduce((s, t) => s + t.percent, 0) / tasks.length) : 0;
  $("#summary").textContent = `${project.tasks.length} 項任務 · 平均完成 ${done}%`;
  updateToolbar();
  save();
}

function renderTable() {
  const tbody = $("#task-table tbody");
  tbody.innerHTML = project.tasks.map((t, i) => `<tr data-i="${i}" tabindex="0" class="${t.summary ? "summary" : ""}${selectedSet.has(i) ? " selected" : ""}">
    <td>${t.id}</td>
    <td><input data-f="name" value="${esc(t.name)}" style="padding-left:${(t.outlineLevel - 1) * 16 + 6}px"></td>
    <td><input data-f="start" type="date" value="${C.fmtDate(t.start)}"></td>
    <td><input data-f="finish" type="date" value="${C.fmtDate(t.finish)}"></td>
    <td><input data-f="durationDays" type="number" min="0" step="0.5" value="${t.durationDays}"></td>
    <td><input data-f="percent" type="number" min="0" max="100" value="${Math.round(t.percent)}"></td>
    <td><input data-f="predecessors" value="${esc(C.formatPredecessors(t.predecessors))}" placeholder="如 2FS+1d"></td>
    <td><input data-f="resource" value="${esc(t.resource)}"></td>
    <td><input data-f="milestone" type="checkbox" ${t.milestone ? "checked" : ""}></td>
    <td><span class="row-actions">
      <button data-act="insert" title="在下方插入任務">＋</button>
      <button data-act="indent" title="縮排（降一階）">→</button>
      <button data-act="outdent" title="凸排（升一階）">←</button>
      <button data-act="del" title="刪除">✕</button>
      <label class="color-btn" title="自訂顏色" style="background:${t.color || "#93c5fd"}">
        <input type="color" data-color value="${t.color || "#93c5fd"}"></label>
    </span></td>
  </tr>`).join("") + `<tr class="ghost" id="ghost-row">
    <td></td><td colspan="9">＋ 新增任務（點這裡，或在任務名稱按 Enter）</td>
  </tr>`;

  tbody.querySelectorAll("tr[data-i]").forEach((tr) => {
    const i = Number(tr.dataset.i);
    tr.addEventListener("click", (e) => {
      if (e.shiftKey && selectedIndex >= 0) {
        const [lo, hi] = [Math.min(selectedIndex, i), Math.max(selectedIndex, i)];
        selectedSet = new Set(Array.from({ length: hi - lo + 1 }, (_, k) => lo + k));
      } else if (e.metaKey || e.ctrlKey) {
        selectedSet.has(i) ? selectedSet.delete(i) : selectedSet.add(i);
        selectedIndex = i;
      } else {
        selectedIndex = i;
        selectedSet = new Set([i]);
      }
      if (!selectedSet.size) selectedIndex = -1;
      if (!/INPUT|BUTTON|LABEL/.test(e.target.tagName)) tr.focus();
      tbody.querySelectorAll("tr[data-i]").forEach((r) =>
        r.classList.toggle("selected", selectedSet.has(Number(r.dataset.i))));
      updateToolbar();
    });
    tr.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (!selectedSet.has(i)) selectTasks([i], i);
      else selectedIndex = i;
      tbody.querySelectorAll("tr[data-i]").forEach((r) =>
        r.classList.toggle("selected", selectedSet.has(Number(r.dataset.i))));
      showContextMenu(e.clientX, e.clientY, i);
    });
    tr.querySelectorAll("input").forEach((input) => {
      input.addEventListener("change", () => {
        const t = project.tasks[i];
        const f = input.dataset.f;
        if (f === "name" || f === "resource") t[f] = input.value;
        else if (f === "start") { t.start = C.parseDate(input.value) || t.start; t.finish = finishFrom(t.start, t.durationDays); }
        else if (f === "finish") { t.finish = C.parseDate(input.value) || t.finish; t.durationDays = durationFrom(t.start, t.finish); }
        else if (f === "durationDays") { t.durationDays = Math.max(0, Number(input.value) || 0); t.finish = finishFrom(t.start, t.durationDays);  }
        else if (f === "percent") t.percent = Math.min(100, Math.max(0, Number(input.value) || 0));
        else if (f === "predecessors") t.predecessors = C.parsePredecessors(input.value);
        else if (f === "milestone") { t.milestone = input.checked; }
        render();
      });
    });
    tr.querySelector("[data-color]")?.addEventListener("input", (e) => {
      project.tasks[i].color = e.target.value;
      renderGantt();
      save();
    });
    tr.querySelectorAll("[data-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = project.tasks[i];
        if (btn.dataset.act === "insert") addTaskAt(i + 1, t);
        else if (btn.dataset.act === "indent") { t.outlineLevel = Math.min(5, t.outlineLevel + 1); render(); }
        else if (btn.dataset.act === "outdent") { t.outlineLevel = Math.max(1, t.outlineLevel - 1); render(); }
        else if (btn.dataset.act === "del") { project.tasks.splice(i, 1); render(); }
      });
    });
    const nameInput = tr.querySelector('[data-f="name"]');
    nameInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        project.tasks[i].name = nameInput.value;
        addTaskAt(i + 1, project.tasks[i]);
      } else if (e.key === "Tab" && !e.shiftKey && i === project.tasks.length - 1) {
        e.preventDefault();
        project.tasks[i].name = nameInput.value;
        addTaskAt(i + 1, project.tasks[i]);
      }
    });
  });
  applyColumns();
  const ghost = $("#ghost-row");
  if (ghost) ghost.addEventListener("click", () =>
    addTaskAt(project.tasks.length, project.tasks[project.tasks.length - 1]));
}

function addTaskAt(index, after) {
  const id = Math.max(0, ...project.tasks.map((t) => t.id)) + 1;
  const start = after ? C.fmtDate(after.finish) : C.fmtDate(new Date());
  project.tasks.splice(index, 0, C.normalizeTask({
    id, uid: id, name: "新任務", start, durationDays: 5,
    outlineLevel: after ? after.outlineLevel : 1,
  }, id));
  selectTasks([index], index);
  render();
  const input = document.querySelector(`#task-table tbody tr[data-i="${index}"] [data-f="name"]`);
  if (input) { input.focus(); input.select(); }
}

const PX_PER_DAY = { day: 36, week: 14, month: 5, quarter: 2.2 };
let ROW_H = 34;
const LABEL_W = 8, HEADER_H = 66;
function currentRowH() {
  return 34 + (barLabels.above !== "none" ? 15 : 0) + (barLabels.below !== "none" ? 15 : 0);
}

function renderGantt() {
  const svg = $("#gantt");
  const tasks = project.tasks;
  if (!tasks.length) { svg.innerHTML = ""; return; }
  let min = new Date(Math.min(...tasks.map((t) => t.start)));
  let max = new Date(Math.max(...tasks.map((t) => t.finish)));
  min = C.addDays(min, barLabels.left !== "none" ? -14 : -2); max = C.addDays(max, barLabels.right !== "none" ? 16 : 3);
  // zoom sets the scale; extend the visible range so it always fills the width
  const containerW = $("#gantt-scroll").clientWidth || 800;
  const px = fitPx || PX_PER_DAY[zoom];
  const neededDays = Math.ceil((containerW - LABEL_W - 8) / px);
  if (C.diffDays(min, max) < neededDays) max = C.addDays(min, neededDays);
  const days = Math.max(7, C.diffDays(min, max));
  const width = LABEL_W + days * px;
  ROW_H = currentRowH();
  document.documentElement.style.setProperty("--row-h", `${ROW_H}px`);
  const height = HEADER_H + (tasks.length + 1) * ROW_H + 8;
  const x = (d) => LABEL_W + C.diffDays(min, d) * px;
  const { critical } = C.criticalPath(tasks);
  const showCritical = $("#critical-toggle").checked;
  const parts = [];

  // header + weekend shading
  for (let d = 0; d <= days; d++) {
    const date = C.addDays(min, d);
    const dx = LABEL_W + d * px;
    if (!C.isWorkDay(date, cal())) {
      parts.push(`<rect x="${dx}" y="${HEADER_H}" width="${px}" height="${height - HEADER_H}" class="weekend"/>`);
    }
    const label =
      zoom === "day" ? `${date.getDate()}` :
      zoom === "week" && date.getDay() === 1 ? `${date.getMonth() + 1}/${date.getDate()}` :
      (zoom === "month" || zoom === "quarter") && date.getDate() === 1 ? `${date.getMonth() + 1}月` : "";
    if (label) {
      parts.push(`<line x1="${dx}" y1="${HEADER_H}" x2="${dx}" y2="${height}" class="grid"/>`);
      parts.push(`<text x="${dx + 3}" y="${HEADER_H - 6}" class="axis">${label}</text>`);
    }
    if (date.getDate() === 1) {
      parts.push(`<text x="${dx + 3}" y="16" class="axis-top">${date.getFullYear()} 年 ${date.getMonth() + 1} 月</text>`);
      parts.push(`<line x1="${dx}" y1="0" x2="${dx}" y2="${HEADER_H}" class="grid"/>`);
    }
  }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (today >= min && today <= max) {
    parts.push(`<line x1="${x(today)}" y1="${HEADER_H - 6}" x2="${x(today)}" y2="${height}" class="today"/>`);
    parts.push(`<text x="${x(today) + 3}" y="${HEADER_H - 6}" class="today-label">今天</text>`);
  }

  // whole-project summary bar (0 -> complete) in the header band
  {
    const pStart = new Date(Math.min(...tasks.map((t) => t.start)));
    const pFinish = new Date(Math.max(...tasks.map((t) => t.finish)));
    const leaves = tasks.filter((t) => !t.summary);
    const overall = leaves.length
      ? Math.round(leaves.reduce((sum, t) => sum + t.percent * Math.max(t.durationDays, 1), 0) /
          leaves.reduce((sum, t) => sum + Math.max(t.durationDays, 1), 0)) : 0;
    const bx = x(pStart), bw = Math.max(6, C.diffDays(pStart, pFinish) * px);
    parts.push(`<g class="project-summary">
      <rect x="${bx}" y="38" width="${bw}" height="9" rx="4" class="project-bar"/>
      <rect x="${bx}" y="38" width="${bw * overall / 100}" height="9" rx="4" class="project-bar-done"/>
      <text x="${bx}" y="32" class="project-label">${esc(project.name)} ${C.fmtDate(pStart)} – ${C.fmtDate(pFinish)}</text>
    </g>`);
  }
  const rowY = new Map();
  const depInsertAt = parts.length;
  tasks.forEach((t, i) => {
    const y = HEADER_H + i * ROW_H;
    rowY.set(t.id, y + ROW_H / 2);
    parts.push(`<line x1="0" y1="${y + ROW_H}" x2="${width}" y2="${y + ROW_H}" class="row-line"/>`);
    const isCrit = showCritical && critical.has(t.id) && !t.summary;
    if (t.milestone) {
      const cx = x(t.start), cy = y + ROW_H / 2, r = 8;
      parts.push(`<polygon points="${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}" class="milestone ${isCrit ? "crit" : ""}" data-i="${i}"><title>${esc(t.name)} ${C.fmtDate(t.start)}</title></polygon>`);
      const mside = (pos, lx, anchor, yy) => {
        const txt = barLabelText(t, barLabels[pos]);
        if (txt) parts.push(`<text x="${lx}" y="${yy}" text-anchor="${anchor}" class="bar-side-label">${esc(txt)}</text>`);
      };
      mside("right", cx + r + 22, "start", cy + 4);
      mside("left", cx - r - 20, "end", cy + 4);
      mside("above", cx, "middle", y + 12);
      mside("below", cx, "middle", y + ROW_H - 4);
      if (barLabels.inside !== "none") mside("inside", cx + r + 14, "start", cy + 4);
    } else {
      const bx = x(t.start);
      const bw = Math.max(4, C.diffDays(t.start, t.finish) * px);
      const bh = t.summary ? 10 : 18;
      const by = y + (barLabels.above !== "none" ? 15 : 0) + (34 - bh) / 2;
      const status = t.percent >= 100 ? "done" : t.percent > 0 ? "active" : "planned";
      parts.push(`<g class="bar-group" data-i="${i}" tabindex="0" role="button"
          aria-label="${esc(t.name)} ${C.fmtDate(t.start)} 至 ${C.fmtDate(t.finish)}">
        <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="6" ${t.color ? `style="fill:${t.color}"` : ""} class="bar status-${status} ${t.summary ? "bar-summary" : ""} ${isCrit ? "crit" : ""}"><title>${esc(t.name)} ${C.fmtDate(t.start)} → ${C.fmtDate(t.finish)}</title></rect>
        <rect x="${bx}" y="${by}" width="${bw * t.percent / 100}" height="${bh}" rx="6" class="bar-progress"/>
        ${bw > 64 && barLabels.inside !== "none" ? `<circle cx="${bx + 11}" cy="${y + ROW_H / 2}" r="3.5" class="status-dot status-${status}"/><text x="${bx + 20}" y="${y + ROW_H / 2 + 4}" class="bar-label">${esc(barLabelText(t, barLabels.inside))}</text>` : ""}
        <rect x="${bx + bw - 8}" y="${by}" width="8" height="${bh}" class="bar-handle"/>
      </g>`);
      const side = (pos, x, anchor, yy) => {
        const txt = barLabelText(t, barLabels[pos]);
        if (txt) parts.push(
          `<text x="${x}" y="${yy}" text-anchor="${anchor}" class="bar-side-label">${esc(txt)}</text>`);
      };
      side("right", bx + bw + 26, "start", y + ROW_H / 2 + 4);
      side("left", bx - 20, "end", y + ROW_H / 2 + 4);
      side("above", bx + bw / 2, "middle", y + 12);
      side("below", bx + bw / 2, "middle", y + ROW_H - 4);
    }
  });

  // dependency arrows (inserted under bars/labels so lines never cross text)
  const depParts = [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const t of tasks) {
    for (const p of t.predecessors) {
      const pred = byId.get(p.id);
      if (!pred) continue;
      const x1 = x(p.type === "SS" || p.type === "SF" ? pred.start : pred.finish);
      const y1 = rowY.get(pred.id);
      const x2 = x(p.type === "FF" || p.type === "SF" ? t.finish : t.start);
      const y2 = rowY.get(t.id);
      // route around side labels: down from predecessor, across above successor row, arrow into bar top
      const entryX = Math.max(x2 + 10, x1 + 2);
      const laneY = y2 - ROW_H / 2 - 6;
      depParts.push(`<path d="M ${x1} ${y1 + 9} L ${x1} ${laneY} L ${entryX} ${laneY} L ${entryX} ${y2 - 10}" class="dep" marker-end="url(#arrow)"/>`);
    }
  }

  parts.splice(depInsertAt, 0, ...depParts);
  svg.dataset.min = min.toISOString();
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  svg.innerHTML = `<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6" class="arrow-head"/></marker></defs>` + parts.join("");
  attachDrag(svg, px);
}

function attachDrag(svg, px) {
  svg.querySelectorAll(".bar-group, .milestone").forEach((el) => {
    el.addEventListener("pointerdown", (ev) => {
      const i = Number(el.dataset.i);
      const t = project.tasks[i];
      if (t.summary) return;
      const resizing = ev.target.classList.contains("bar-handle");
      const startX = ev.clientX;
      const origStart = new Date(t.start);
      const origDuration = t.durationDays;
      el.setPointerCapture(ev.pointerId);
      const move = (e) => {
        const deltaDays = Math.round((e.clientX - startX) / px);
        if (resizing) {
          t.durationDays = Math.max(0, origDuration + deltaDays);
          t.finish = finishFrom(t.start, t.durationDays);
          
        } else {
          t.start = C.addDays(origStart, deltaDays);
          t.finish = finishFrom(t.start, t.durationDays);
        }
        renderGantt();
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        render();
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
    });
    el.addEventListener("keydown", (e) => {
      const i = Number(el.dataset.i);
      const t = project.tasks[i];
      if (t.summary) return;
      const step = zoom === "day" ? 1 : 7;
      let handled = true;
      if (e.key === "ArrowRight" && e.shiftKey) { t.durationDays += step; t.finish = finishFrom(t.start, t.durationDays); }
      else if (e.key === "ArrowLeft" && e.shiftKey) { t.durationDays = Math.max(0, t.durationDays - step); t.finish = finishFrom(t.start, t.durationDays); }
      else if (e.key === "ArrowRight") { t.start = C.addDays(t.start, step); t.finish = finishFrom(t.start, t.durationDays); }
      else if (e.key === "ArrowLeft") { t.start = C.addDays(t.start, -step); t.finish = finishFrom(t.start, t.durationDays); }
      else handled = false;
      if (handled) { e.preventDefault();  render(); }
    });
  });
  // click empty timeline area: add task starting that day (shadcn-style)
  svg.addEventListener("dblclick", (e) => {
    if (e.target.closest(".bar-group, .milestone")) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = svg.viewBox.baseVal.width / rect.width;
    const dayOffset = Math.floor(((e.clientX - rect.left) * scaleX - LABEL_W) / px);
    const row = Math.floor(((e.clientY - rect.top) * (svg.viewBox.baseVal.height / rect.height) - HEADER_H) / ROW_H);
    const min = new Date(svg.dataset.min);
    const start = C.addDays(min, dayOffset);
    const id = Math.max(0, ...project.tasks.map((t) => t.id)) + 1;
    const at = Math.min(Math.max(row, 0), project.tasks.length);
    project.tasks.splice(at, 0, C.normalizeTask(
      { id, uid: id, name: "新任務", start: C.fmtDate(start), durationDays: 5 }, id));
    render();
    const input = document.querySelector(`#task-table tbody tr[data-i="${at}"] [data-f="name"]`);
    if (input) { input.focus(); input.select(); }
  });
}

async function importFile(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext === "mpp" || ext === "mpt" || ext === "mpx") {
    try {
      notice(`讀取 ${file.name} 中（MPXJ 解析引擎載入中）…`, { variant: "loading" });
      const bytes = new Int8Array(await file.arrayBuffer());
      const mpxj = await import("../vendor/mpxj-web.js");
      project = C.fromMpxjJson(JSON.parse(mpxj.open(bytes)));
      selectTasks([], -1);
      notice(`已匯入 ${file.name}（${project.format.toUpperCase()}）：${project.tasks.length} 項任務${project.calendar ? `，已套用檔案內日曆「${project.calendar.name || "標準"}」（假日 ${project.calendar.holidays.length} 天）` : ""}。`);
      render();
    } catch (err) {
      notice(`匯入失敗：${err.message}`, { variant: "error" });
    }
    return;
  }
  const text = await file.text();
  try {
    if (ext === "xml") project = C.parseMSPDI(text);
    else if (ext === "csv") project = C.parseCSV(text);
    else if (ext === "json") {
      const data = JSON.parse(text);
      project = { name: data.name || file.name, tasks: (data.tasks || []).map((t, i) => C.normalizeTask(t, i)) };
    } else {
      notice(`不支援的格式：.${ext}`, { variant: "error" });
      return;
    }
    notice(`已匯入 ${file.name}：${project.tasks.length} 項任務。`);
    selectTasks([], -1);
    render();
  } catch (err) {
    notice(`匯入失敗：${err.message}`, { variant: "error" });
  }
}

function download(name, content, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

$("#file-input").addEventListener("change", (e) => {
  if (e.target.files[0]) importFile(e.target.files[0]);
  e.target.value = "";
});
document.addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
document.addEventListener("dragleave", () => document.body.classList.remove("dragging"));
document.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  if (e.dataTransfer.files[0]) importFile(e.dataTransfer.files[0]);
});
$("#new-btn").addEventListener("click", () => {
  project = { name: "未命名專案", tasks: [
    C.normalizeTask({ id: 1, uid: 1, name: "新任務", start: C.fmtDate(new Date()), durationDays: 5 }, 1),
  ]};
  fitPx = null;
  selectTasks([], -1);
  notice("已開新專案，從左側表格開始編輯。");
  render();
  const input = document.querySelector('#task-table tbody tr[data-i="0"] [data-f="name"]');
  if (input) { input.focus(); input.select(); }
});
$("#sample-btn").addEventListener("click", () => { project = structuredClone(SAMPLE); selectTasks([], -1); notice("已載入範例專案。"); render(); });
function fitProjectName() {
  const input = $("#project-name");
  const canvas = fitProjectName.canvas || (fitProjectName.canvas = document.createElement("canvas"));
  const ctx = canvas.getContext("2d");
  ctx.font = "700 19px " + getComputedStyle(document.body).fontFamily;
  input.style.width = `${Math.max(120, ctx.measureText(input.value || "").width + 24)}px`;
}
$("#project-name").addEventListener("input", fitProjectName);
$("#project-name").addEventListener("change", (e) => { project.name = e.target.value; render(); });
function fitProject() {
  if (!project.tasks.length) return;
  const min = new Date(Math.min(...project.tasks.map((t) => t.start)));
  const max = new Date(Math.max(...project.tasks.map((t) => t.finish)));
  const days = Math.max(7, C.diffDays(min, max) + 5);
  const w = $("#gantt-scroll").clientWidth - 16;
  fitPx = Math.max(0.6, w / days);
  document.querySelectorAll("[data-zoom]").forEach((b) => b.classList.remove("active"));
  $("#fit-btn").classList.add("active");
  renderGantt();
  $("#gantt-scroll").scrollLeft = 0;
}
$("#fit-btn").addEventListener("click", fitProject);
$("#fit-menu").addEventListener("click", fitProject);
document.querySelectorAll("[data-zoom]").forEach((btn) => {
  btn.addEventListener("click", () => {
    fitPx = null;
    $("#fit-btn").classList.remove("active");
    zoom = btn.dataset.zoom;
    document.querySelectorAll("[data-zoom]").forEach((b) => b.classList.toggle("active", b === btn));
    renderGantt();
  });
});
$("#critical-toggle").addEventListener("change", renderGantt);
$("#copy-mermaid").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("#mermaid-out").value);
  notice("Mermaid 碼已複製。");
});
document.querySelectorAll("[data-export]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const base = project.name.replace(/[\\/:*?"<>|]/g, "_") || "project";
    const kind = btn.dataset.export;
    if (kind === "xml") download(`${base}.xml`, C.toMSPDI(project), "application/xml");
    else if (kind === "mpx") download(`${base}.mpx`, C.toMPX(project));
    else if (kind === "csv") download(`${base}.csv`, C.toCSV(project), "text/csv");
    else if (kind === "json") download(`${base}.json`, JSON.stringify(project, null, 2), "application/json");
    else if (kind === "mermaid") download(`${base}.mmd`, C.toMermaid(project));
    else if (kind === "svg") {
      const svg = $("#gantt").cloneNode(true);
      svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
      style.textContent = [...document.styleSheets].flatMap((s) => {
        try { return [...s.cssRules].map((r) => r.cssText); } catch { return []; }
      }).join("\n");
      svg.prepend(style);
      download(`${base}.svg`, new XMLSerializer().serializeToString(svg), "image/svg+xml");
    }
    notice(`已匯出 ${kind.toUpperCase()}。`);
  });
});

// bar label positions (persisted): inside/left/right/above/below
const LABEL_FIELDS = [["none","不顯示"],["name","任務名稱"],["resource","資源"],
  ["start","開始日期"],["finish","完成日期"],["dates","開始–完成"],["percent","完成%"],["duration","工作日"]];
let barLabels = { inside: "name", right: "resource", left: "none", above: "none", below: "none",
  ...JSON.parse(localStorage.getItem("gantt-bridge-bar-labels") || "{}") };
function barLabelText(t, field) {
  switch (field) {
    case "name": return t.name;
    case "resource": return t.resource || "";
    case "start": return C.fmtDate(t.start);
    case "finish": return C.fmtDate(t.finish);
    case "dates": return `${C.fmtDate(t.start)} – ${C.fmtDate(t.finish)}`;
    case "percent": return `${Math.round(t.percent)}%`;
    case "duration": return `${t.durationDays} 天`;
    default: return "";
  }
}
$("#bar-label-settings").innerHTML =
  [["inside","條內"],["left","左側"],["right","右側"],["above","上方"],["below","下方"]]
  .map(([pos, label]) => `<label class="menu-item col-toggle"><span>${label}</span>
    <select data-bar-label="${pos}">${LABEL_FIELDS.map(([v, l]) =>
      `<option value="${v}" ${barLabels[pos] === v ? "selected" : ""}>${l}</option>`).join("")}
    </select></label>`).join("");
document.querySelectorAll("[data-bar-label]").forEach((sel) => {
  sel.addEventListener("change", () => {
    barLabels[sel.dataset.barLabel] = sel.value;
    localStorage.setItem("gantt-bridge-bar-labels", JSON.stringify(barLabels));
    renderGantt();
  });
});

// resizable table columns (persisted)
let colWidths = JSON.parse(localStorage.getItem("gantt-bridge-col-widths") || "{}");
document.querySelectorAll("#task-table thead th").forEach((th, idx) => {
  if (colWidths[idx]) th.style.width = `${colWidths[idx]}px`;
  const handle = document.createElement("span");
  handle.className = "col-resizer";
  handle.title = "拖曳調整欄寬";
  th.appendChild(handle);
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation();
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX, startW = th.offsetWidth;
    const move = (ev) => {
      const w = Math.max(36, startW + ev.clientX - startX);
      th.style.width = `${w}px`;
      colWidths[idx] = Math.round(w);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      localStorage.setItem("gantt-bridge-col-widths", JSON.stringify(colWidths));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  });
  handle.addEventListener("dblclick", () => {
    th.style.width = "";
    delete colWidths[idx];
    localStorage.setItem("gantt-bridge-col-widths", JSON.stringify(colWidths));
  });
});

// column visibility (persisted)
const COLUMNS = [
  ["id", "#"], ["start", "開始"], ["finish", "完成"], ["duration", "工作日"],
  ["percent", "完成%"], ["pred", "前置任務"], ["resource", "資源"], ["milestone", "里程碑"],
];
let hiddenCols = new Set(JSON.parse(localStorage.getItem("gantt-bridge-cols") || "[]"));
function applyColumns() {
  const table = $("#task-table");
  COLUMNS.forEach(([key], idx) => {
    const col = key === "id" ? 1 : idx + 2; // name is column 2, always visible
    table.querySelectorAll(`tr > *:nth-child(${col})`).forEach((cell) => {
      cell.style.display = hiddenCols.has(key) ? "none" : "";
    });
  });
  localStorage.setItem("gantt-bridge-cols", JSON.stringify([...hiddenCols]));
  // shrink table to visible columns so no blank area remains
  requestAnimationFrame(() => {
    let total = 0;
    table.querySelectorAll("thead th").forEach((th) => {
      if (th.style.display !== "none") total += th.offsetWidth;
    });
    table.style.width = total ? `${total}px` : "";
    // left pane follows table width: no blank area, gantt fills the rest
    if (total) $("#split").style.setProperty("--table-w", `${total + 2}px`);
    renderGantt();
  });
}
$("#column-toggles").innerHTML = COLUMNS.map(([key, label]) =>
  `<label class="menu-item col-toggle"><span>${label}</span>
     <input type="checkbox" data-col="${key}" ${hiddenCols.has(key) ? "" : "checked"}></label>`).join("");
document.querySelectorAll("[data-col]").forEach((box) => {
  box.addEventListener("change", () => {
    if (box.checked) hiddenCols.delete(box.dataset.col);
    else hiddenCols.add(box.dataset.col);
    applyColumns();
  });
});

// calendar settings UI
function renderCalendarSettings() {
  const c = cal();
  const dayNames = ["日", "一", "二", "三", "四", "五", "六"];
  $("#calendar-settings").innerHTML = `
    <p class="menu-label">日曆範本${c.source === "mpp" ? `（目前來自 .mpp「${esc(c.name || "標準")}」）` : ""}</p>
    <label class="menu-item col-toggle"><span>範本</span>
      <select id="cal-preset">
        <option value="">自訂</option>
        <option value="standard">標準（週一至週五）</option>
        <option value="sixday">週一至週六</option>
        <option value="sunday">週休週日</option>
        <option value="calendar">日曆天（全年無休）</option>
      </select></label>
    <div class="menu-sep"></div>
    <p class="menu-label">工作日計算方式</p>
    <label class="menu-item col-toggle"><span>工作天（跳過例假日）</span>
      <input type="radio" name="cal-mode" value="work" ${c.mode === "work" ? "checked" : ""}></label>
    <label class="menu-item col-toggle"><span>日曆天（連續計算）</span>
      <input type="radio" name="cal-mode" value="calendar" ${c.mode === "calendar" ? "checked" : ""}></label>
    <div class="menu-sep"></div>
    <p class="menu-label">每週例假日（不上工）</p>
    <div class="weekend-row">${dayNames.map((n, i) =>
      `<label><input type="checkbox" data-weekend="${i}" ${c.weekend.includes(i) ? "checked" : ""}>${n}</label>`).join("")}</div>
    <div class="menu-sep"></div>
    <p class="menu-label">國定假日／自訂假日（一行一個，YYYY-MM-DD）</p>
    <textarea id="holidays-input" rows="4" placeholder="2026-01-01">${esc((c.holidays || []).join("\n"))}</textarea>
    <button class="menu-item" id="holidays-apply">套用假日</button>
    <p class="hint">變更後所有任務的完成日依新日曆重算（工作日不變）。</p>`;
  const recalc = () => {
    for (const t of project.tasks) if (!t.milestone) t.finish = finishFrom(t.start, t.durationDays);
    render();
  };
  $("#cal-preset").addEventListener("change", (e) => {
    const presets = {
      standard: { mode: "work", weekend: [0, 6] },
      sixday: { mode: "work", weekend: [0] },
      sunday: { mode: "work", weekend: [0] },
      calendar: { mode: "calendar", weekend: [] },
    };
    const preset = presets[e.target.value];
    if (!preset) return;
    Object.assign(cal(), preset, { source: "preset" });
    recalc();
    renderCalendarSettings();
    notice("已套用日曆範本，完成日已依新日曆重算。");
  });
  document.querySelectorAll("[name=cal-mode]").forEach((r) =>
    r.addEventListener("change", () => { cal().mode = r.value; recalc(); }));
  document.querySelectorAll("[data-weekend]").forEach((box) =>
    box.addEventListener("change", () => {
      const d = Number(box.dataset.weekend);
      cal().weekend = box.checked
        ? [...new Set([...cal().weekend, d])].sort()
        : cal().weekend.filter((x) => x !== d);
      recalc();
    }));
  $("#holidays-apply").addEventListener("click", () => {
    cal().holidays = $("#holidays-input").value.split(/\s+/)
      .map((s) => s.trim()).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));
    recalc();
    notice(`已套用 ${cal().holidays.length} 個假日。`);
  });
}
renderCalendarSettings();

// menu bar behaviour
document.querySelectorAll(".menu").forEach((menu) => {
  menu.querySelector(".menu-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    const wasOpen = menu.classList.contains("open");
    document.querySelectorAll(".menu.open").forEach((m) => m.classList.remove("open"));
    if (!wasOpen) menu.classList.add("open");
  });
  menu.querySelector(".menu-list").addEventListener("click", (e) => {
    if (e.target.closest("select, input, textarea, label")) {
      e.stopPropagation();
      return;
    }
    menu.classList.remove("open");
  });
});
document.addEventListener("click", () =>
  document.querySelectorAll(".menu.open").forEach((m) => m.classList.remove("open")));
document.querySelectorAll("[data-zoom-menu]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelector(`[data-zoom="${btn.dataset.zoomMenu}"]`).click();
  });
});
$("#critical-menu").addEventListener("click", () => {
  const box = $("#critical-toggle");
  box.checked = !box.checked;
  renderGantt();
});

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(renderGantt, 150);
});

// sync vertical scroll between table and gantt (MS Project split view)
const tableScroll = $("#table-scroll"), ganttScroll = $("#gantt-scroll");
let syncing = false;
for (const [from, to] of [[tableScroll, ganttScroll], [ganttScroll, tableScroll]]) {
  from.addEventListener("scroll", () => {
    if (syncing) return;
    syncing = true; to.scrollTop = from.scrollTop; syncing = false;
  });
}
function fitLeftPane() {
  const table = $("#task-table");
  let total = 0;
  table.querySelectorAll("thead th").forEach((th) => {
    if (th.style.display !== "none") total += th.offsetWidth;
  });
  if (total) {
    table.style.width = `${total}px`;
    $("#split").style.setProperty("--table-w", `${total + 2}px`);
    renderGantt();
  }
}

// draggable splitter
const splitter = $("#splitter"), split = $("#split");
splitter.title = "拖曳調整寬度，連點兩下自動貼齊表格";
splitter.addEventListener("dblclick", fitLeftPane);
splitter.addEventListener("pointerdown", (e) => {
  splitter.setPointerCapture(e.pointerId);
  const move = (ev) => {
    const rect = split.getBoundingClientRect();
    const w = Math.min(rect.width - 220, Math.max(340, ev.clientX - rect.left));
    split.style.setProperty("--table-w", `${w}px`);
  };
  const up = () => {
    splitter.removeEventListener("pointermove", move);
    splitter.removeEventListener("pointerup", up);
    renderGantt();
  };
  splitter.addEventListener("pointermove", move);
  splitter.addEventListener("pointerup", up);
});

render();

/* ---- print / PDF with pages wide x tall ---- */
const PAPER_MM = { A4: [210, 297], A3: [297, 420], Letter: [216, 279] };
function buildPrintContent(scope) {
  const wrap = document.createElement("div");
  wrap.className = "print-content";
  const title = document.createElement("h1");
  title.textContent = project.name;
  wrap.appendChild(title);
  const row = document.createElement("div");
  row.className = "print-row";
  if (scope !== "gantt") {
    const table = $("#task-table").cloneNode(true);
    table.querySelectorAll("input").forEach((input) => {
      const span = document.createElement("span");
      span.textContent = input.type === "checkbox" ? (input.checked ? "◆" : "") : input.value;
      input.replaceWith(span);
    });
    table.querySelectorAll(".row-actions, .col-resizer, #ghost-row").forEach((el) => el.remove());
    const holder = document.createElement("div");
    holder.appendChild(table);
    row.appendChild(holder);
  }
  if (scope !== "table") {
    const svg = $("#gantt").cloneNode(true);
    svg.removeAttribute("id");
    const holder = document.createElement("div");
    holder.appendChild(svg);
    row.appendChild(holder);
  }
  wrap.appendChild(row);
  return wrap;
}
function printScale(content) {
  const [pw, ph] = PAPER_MM[$("#print-paper").value];
  const landscape = $("#print-orient").value === "landscape";
  const pageW = ((landscape ? ph : pw) - 20) * 96 / 25.4; // 10mm margins
  const pageH = ((landscape ? pw : ph) - 20) * 96 / 25.4;
  if ($("#print-mode").value === "scale") {
    const scale = Math.max(0.1, (Number($("#print-scale").value) || 100) / 100);
    const w = content.scrollWidth, h = content.scrollHeight;
    return { scale, pageW, pageH,
      wide: Math.max(1, Math.ceil(w * scale / pageW)),
      tall: Math.max(1, Math.ceil(h * scale / pageH)) };
  }
  const wide = Math.max(1, Number($("#print-wide").value) || 1);
  const tall = Math.max(0, Number($("#print-tall").value) || 0);
  const w = content.scrollWidth, h = content.scrollHeight;
  let scale = (wide * pageW) / w;
  if (tall > 0) scale = Math.min(scale, (tall * pageH) / h);
  return { scale, pageW, pageH, wide, tall: tall || Math.ceil(h * scale / pageH) };
}
function refreshPrintPreview() {
  const preview = $("#print-preview");
  preview.innerHTML = "";
  const content = buildPrintContent($("#print-scope").value);
  preview.appendChild(content);
  const { scale, pageW, pageH, wide, tall } = printScale(content);
  content.style.transform = `scale(${scale})`;
  content.style.transformOrigin = "top left";
  preview.style.width = `${wide * pageW * 0.62}px`;
  preview.style.height = `${tall * pageH * 0.62}px`;
  content.style.zoom = 0.62;
  preview.dataset.pages = `${wide} × ${tall}`;
  const info = document.createElement("p");
  info.className = "hint";
  info.textContent = `共 ${wide} 頁寬 × ${tall} 頁高（縮放 ${Math.round(scale * 100)}%）`;
  preview.appendChild(info);
}
$("#print-btn").addEventListener("click", () => {
  $("#print-modal").hidden = false;
  refreshPrintPreview();
});
$("#print-close").addEventListener("click", () => { $("#print-modal").hidden = true; });
["print-scope", "print-paper", "print-orient", "print-wide", "print-tall", "print-mode", "print-scale"].forEach((id) =>
  $("#" + id).addEventListener("change", refreshPrintPreview));
$("#print-go").addEventListener("click", () => {
  const area = $("#print-area");
  area.innerHTML = "";
  const content = buildPrintContent($("#print-scope").value);
  area.appendChild(content);
  const { scale } = printScale(content);
  content.style.zoom = scale;
  const style = document.createElement("style");
  style.textContent = `@page { size: ${$("#print-paper").value} ${$("#print-orient").value}; margin: 10mm; }`;
  document.head.appendChild(style);
  window.print();
  style.remove();
});


/* ---- UX: selection, keyboard, context menu ---- */
function cloneTask(t) {
  const id = Math.max(0, ...project.tasks.map((x) => x.id)) + 1;
  const copy = C.normalizeTask({
    ...t, id, uid: id, name: t.name + "（複本）",
    start: C.fmtDate(t.start), finish: C.fmtDate(t.finish),
    predecessors: t.predecessors.map((p) => ({ ...p })),
  }, id);
  copy.color = t.color;
  return copy;
}
function renumber() {
  const idMap = new Map();
  project.tasks.forEach((t, idx) => { idMap.set(t.id, idx + 1); });
  project.tasks.forEach((t, idx) => {
    t.id = idx + 1;
    t.predecessors = t.predecessors
      .filter((p) => idMap.has(p.id))
      .map((p) => ({ ...p, id: idMap.get(p.id) }));
  });
}
function duplicateTask(i) {
  project.tasks.splice(i + 1, 0, cloneTask(project.tasks[i]));
  selectTasks([i + 1], i + 1);
  renumber();
  render();
}
function deleteTask(i) {
  if (selectedSet.size > 1) {
    project.tasks = project.tasks.filter((_, idx) => !selectedSet.has(idx));
    const next = Math.min(i, project.tasks.length - 1);
    selectTasks(next >= 0 ? [next] : [], next);
    renumber();
    render();
    return;
  }
  project.tasks.splice(i, 1);
  const next = Math.min(i, project.tasks.length - 1);
  selectTasks(next >= 0 ? [next] : [], next);
  renumber();
  render();
}
window.addEventListener("keydown", (e) => {
  const ae = document.activeElement;
  const editing = /TEXTAREA|SELECT/.test(ae?.tagName || "") ||
    (ae?.tagName === "INPUT" && ["name", "resource", "predecessors"].includes(ae.dataset?.f));
  if (selectedIndex < 0 || !project.tasks[selectedIndex]) return;
  if (e.key === "Escape") { document.activeElement?.blur(); return; }
  const mod = e.metaKey || e.ctrlKey;
  const textSelected = String(window.getSelection() || "").length > 0;
  if (mod && e.key.toLowerCase() === "c" && !textSelected) {
    if (copySelection()) notice(`${$("#notice").dataset.msg || ""} Ctrl/⌘+V 貼上為新任務。`);
  } else if (mod && e.key.toLowerCase() === "v" && clipboardTask && !textSelected) {
    e.preventDefault();
    pasteClipboard();
  } else if (mod && e.key.toLowerCase() === "d" && !editing) {
    e.preventDefault();
    duplicateTask(selectedIndex);
  } else if ((e.key === "Delete" || e.key === "Backspace") && !editing) {
    e.preventDefault();
    deleteTask(selectedIndex);
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    const next = Math.min(project.tasks.length - 1, selectedIndex + 1);
    selectTasks([next], next);
    document.querySelectorAll("#task-table tbody tr[data-i]").forEach((r) =>
      r.classList.toggle("selected", selectedSet.has(Number(r.dataset.i))));
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    const next = Math.max(0, selectedIndex - 1);
    selectTasks([next], next);
    document.querySelectorAll("#task-table tbody tr[data-i]").forEach((r) =>
      r.classList.toggle("selected", selectedSet.has(Number(r.dataset.i))));
  }
}, true);
function showContextMenu(x, y, i) {
  document.querySelector(".context-menu")?.remove();
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  const items = [
    ["複製任務 Ctrl/⌘+C", () => copySelection()],
    ["貼上為新任務 Ctrl/⌘+V", () => pasteClipboard(i)],
    ["複製一份 Ctrl/⌘+D", () => duplicateTask(i)],
    ["在下方插入任務", () => addTaskAt(i + 1, project.tasks[i])],
    ["縮排 →", () => { project.tasks[i].outlineLevel = Math.min(5, project.tasks[i].outlineLevel + 1); render(); }],
    ["凸排 ←", () => { project.tasks[i].outlineLevel = Math.max(1, project.tasks[i].outlineLevel - 1); render(); }],
    ["刪除任務 Delete", () => deleteTask(i)],
  ];
  for (const [label, fn] of items) {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.addEventListener("click", () => { menu.remove(); fn(); });
    menu.appendChild(btn);
  }
  document.body.appendChild(menu);
  setTimeout(() => document.addEventListener("click", () => menu.remove(), { once: true }), 0);
}

