#!/usr/bin/env node
/*
 * GanttBridge MCP server (stdio, no dependencies).
 *
 * Lets any MCP-capable agent produce a Gantt chart in the exact format
 * GanttBridge / Microsoft Project expects, without guessing:
 *   - gantt_schema    : the project JSON format + style rules + example
 *   - gantt_create    : tasks -> validated project + Mermaid + critical path
 *   - gantt_validate  : check a project (dates, predecessors, cycles)
 *   - gantt_export    : project -> MSPDI XML / MPX / CSV / JSON / Mermaid
 *   - gantt_import    : MSPDI XML or CSV text -> project JSON
 * Plus a prompt (create_gantt_chart) and a resource (gantt://schema).
 */
import { createRequire } from "node:module";
import readline from "node:readline";

const C = createRequire(import.meta.url)("../assets/core.js");

const SCHEMA_TEXT = `# GanttBridge 專案格式（給 Agent 的規格）

## 專案 JSON
{
  "name": "專案名稱",
  "tasks": [
    {
      "id": 1,                    // 正整數，唯一，前置任務以此參照
      "name": "任務名稱",          // 必填
      "start": "2026-12-21",      // YYYY-MM-DD
      "finish": "2026-12-25",     // 或用 durationDays，二選一
      "durationDays": 5,          // 工作天（1 天 = 8 小時）
      "percent": 40,              // 完成百分比 0-100
      "predecessors": [           // 相依性，可省略
        { "id": 1, "type": "FS", "lagDays": 0 }
      ],                          // type: FS 完成-開始 / SS 開始-開始 / FF 完成-完成 / SF 開始-完成
      "resource": "小明, 小華",    // 負責人，逗號分隔，可省略
      "milestone": false,         // 里程碑（durationDays 0 亦同）
      "summary": false,           // 摘要任務（階段標題）
      "outlineLevel": 1           // 階層，1 為最上層
    }
  ]
}

## 樣式與慣例
- 階段用 summary 任務（outlineLevel 1），底下任務 outlineLevel 2。
- 里程碑放在階段結尾，milestone: true、durationDays: 0。
- 相依性預設 FS；有等待時間用 lagDays（可為負數表示重疊）。
- 日期用工作天思考：週末不排工，durationDays 是工作天數。
- percent 只填已知進度，未開始填 0，不要猜測。

## 產出流程
1. 先呼叫 gantt_schema 確認格式（就是本文件）。
2. 組好 tasks 後呼叫 gantt_create，取得驗證結果、要徑與 Mermaid 碼。
3. 需要給 Microsoft Project 開啟時，呼叫 gantt_export format="mspdi"（.xml）
   或 format="mpx"；需要在文件裡呈現時用 format="mermaid"。
4. 使用者給的是 Project XML/CSV 時，用 gantt_import 轉成專案 JSON 再修改。

## 範例
{
  "name": "網站改版",
  "tasks": [
    { "id": 1, "name": "規劃", "start": "2026-12-21", "durationDays": 5, "summary": true },
    { "id": 2, "name": "需求訪談", "start": "2026-12-21", "durationDays": 3, "outlineLevel": 2, "resource": "小明" },
    { "id": 3, "name": "規格確認", "start": "2026-12-24", "durationDays": 0, "milestone": true,
      "outlineLevel": 2, "predecessors": [{ "id": 2, "type": "FS", "lagDays": 0 }] }
  ]
}`;

const taskSchema = {
  type: "object",
  properties: {
    id: { type: "integer", description: "正整數，唯一" },
    name: { type: "string" },
    start: { type: "string", description: "YYYY-MM-DD" },
    finish: { type: "string", description: "YYYY-MM-DD（或用 durationDays）" },
    durationDays: { type: "number", description: "工作天，1 天 = 8 小時" },
    percent: { type: "number", minimum: 0, maximum: 100 },
    predecessors: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "integer" },
          type: { type: "string", enum: ["FS", "SS", "FF", "SF"] },
          lagDays: { type: "number" },
        },
        required: ["id"],
      },
    },
    resource: { type: "string", description: "負責人，逗號分隔" },
    milestone: { type: "boolean" },
    summary: { type: "boolean" },
    outlineLevel: { type: "integer", minimum: 1 },
    notes: { type: "string" },
  },
  required: ["id", "name", "start"],
};
const projectSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    tasks: { type: "array", items: taskSchema },
  },
  required: ["name", "tasks"],
};

function normalizeProject(input) {
  if (!input || !Array.isArray(input.tasks)) throw new Error("project.tasks 必須是陣列");
  return {
    name: String(input.name || "未命名專案"),
    tasks: input.tasks.map((t, i) => C.normalizeTask({
      ...t,
      predecessors: (t.predecessors || []).map((p) =>
        typeof p === "number" ? { id: p, type: "FS", lagDays: 0 } : p),
    }, i)),
  };
}

function validateProject(project) {
  const problems = [];
  const ids = new Set();
  for (const t of project.tasks) {
    if (ids.has(t.id)) problems.push(`任務 id 重複：${t.id}`);
    ids.add(t.id);
    if (t.finish < t.start) problems.push(`「${t.name}」結束早於開始`);
    if (!t.milestone && t.durationDays === 0) problems.push(`「${t.name}」工期 0 但不是里程碑`);
  }
  for (const t of project.tasks) {
    for (const p of t.predecessors || []) {
      if (!ids.has(p.id)) problems.push(`「${t.name}」的前置任務 ${p.id} 不存在`);
      if (p.id === t.id) problems.push(`「${t.name}」不能以自己為前置任務`);
    }
  }
  // cycle detection
  const graph = new Map(project.tasks.map((t) => [t.id, (t.predecessors || []).map((p) => p.id)]));
  const state = new Map();
  const visit = (id, path) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      problems.push(`相依性循環：${[...path, id].join(" -> ")}`);
      return;
    }
    state.set(id, 1);
    for (const next of graph.get(id) || []) if (graph.has(next)) visit(next, [...path, id]);
    state.set(id, 2);
  };
  for (const t of project.tasks) visit(t.id, []);
  return problems;
}

function projectSummary(project) {
  const { critical: criticalIds } = C.criticalPath(project.tasks);
  const critical = project.tasks.filter((t) => criticalIds.has(t.id)).map((t) => t.name);
  const start = project.tasks.length ? C.fmtDate(new Date(Math.min(...project.tasks.map((t) => t.start)))) : "";
  const finish = project.tasks.length ? C.fmtDate(new Date(Math.max(...project.tasks.map((t) => t.finish)))) : "";
  return { taskCount: project.tasks.length, start, finish, criticalPath: critical };
}

function serializeProject(project) {
  return {
    name: project.name,
    tasks: project.tasks.map((t) => ({
      id: t.id, name: t.name,
      start: C.fmtDate(t.start), finish: C.fmtDate(t.finish),
      durationDays: t.durationDays, percent: t.percent,
      predecessors: t.predecessors, resource: t.resource,
      milestone: t.milestone, summary: t.summary, outlineLevel: t.outlineLevel,
    })),
  };
}


/* Minimal MSPDI text parser for Node (core.parseMSPDI needs a browser DOMParser). */
function parseMSPDIText(xml) {
  const unesc = (v) => v.replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const blocks = (tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
  const field = (block, tag) => {
    const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
    return m ? unesc(m[1].trim()) : "";
  };
  const LINK = { 0: "FF", 1: "FS", 2: "SF", 3: "SS" };
  const resources = new Map();
  for (const r of blocks("Resource")) {
    if (field(r, "UID") && field(r, "Name")) resources.set(field(r, "UID"), field(r, "Name"));
  }
  const assignments = new Map();
  for (const a of blocks("Assignment")) {
    const name = resources.get(field(a, "ResourceUID"));
    if (field(a, "TaskUID") && name) {
      assignments.set(field(a, "TaskUID"), [...(assignments.get(field(a, "TaskUID")) || []), name]);
    }
  }
  const rawTasks = blocks("Task");
  const uidToId = new Map(rawTasks.map((t) => [field(t, "UID"), Number(field(t, "ID"))]));
  const tasks = rawTasks.filter((t) => field(t, "Name")).map((t, i) => {
    const preds = [...t.matchAll(/<PredecessorLink>([\s\S]*?)<\/PredecessorLink>/g)]
      .map((m) => ({
        id: uidToId.get(field(m[1], "PredecessorUID")),
        type: LINK[field(m[1], "Type")] || "FS",
        lagDays: Math.round((Number(field(m[1], "LinkLag") || 0) / 4800) * 100) / 100,
      })).filter((p) => p.id);
    return C.normalizeTask({
      id: Number(field(t, "ID")) || i + 1,
      uid: Number(field(t, "UID")) || i + 1,
      name: field(t, "Name"), start: field(t, "Start"), finish: field(t, "Finish"),
      durationDays: C.parseDuration(field(t, "Duration")),
      percent: Number(field(t, "PercentComplete") || 0),
      predecessors: preds,
      resource: (assignments.get(field(t, "UID")) || []).join(", "),
      milestone: field(t, "Milestone") === "1",
      summary: field(t, "Summary") === "1",
      outlineLevel: Number(field(t, "OutlineLevel") || 1),
      notes: field(t, "Notes"),
    }, i);
  });
  const name = field(xml, "Name") || field(xml, "Title") || "匯入的專案";
  return { name, tasks };
}

const TOOLS = [
  {
    name: "gantt_schema",
    description: "取得 GanttBridge 專案 JSON 格式、樣式慣例與範例。產生甘特圖前先呼叫這個，不要猜格式。",
    inputSchema: { type: "object", properties: {} },
    run: () => SCHEMA_TEXT,
  },
  {
    name: "gantt_create",
    description: "用結構化任務建立甘特圖專案：回傳驗證結果、要徑、專案 JSON 與 Mermaid 甘特圖碼。",
    inputSchema: {
      type: "object",
      properties: { project: projectSchema },
      required: ["project"],
    },
    run: ({ project: input }) => {
      const project = normalizeProject(input);
      const problems = validateProject(project);
      return JSON.stringify({
        ok: problems.length === 0,
        problems,
        summary: projectSummary(project),
        project: serializeProject(project),
        mermaid: C.toMermaid(project),
      }, null, 2);
    },
  },
  {
    name: "gantt_validate",
    description: "檢查專案 JSON：日期、前置任務參照、相依性循環、里程碑工期。",
    inputSchema: {
      type: "object",
      properties: { project: projectSchema },
      required: ["project"],
    },
    run: ({ project: input }) => {
      const project = normalizeProject(input);
      const problems = validateProject(project);
      return JSON.stringify({ ok: problems.length === 0, problems, summary: projectSummary(project) }, null, 2);
    },
  },
  {
    name: "gantt_export",
    description: "把專案匯出成指定格式：mspdi（Microsoft Project XML）、mpx、csv、json、mermaid。",
    inputSchema: {
      type: "object",
      properties: {
        project: projectSchema,
        format: { type: "string", enum: ["mspdi", "mpx", "csv", "json", "mermaid"] },
      },
      required: ["project", "format"],
    },
    run: ({ project: input, format }) => {
      const project = normalizeProject(input);
      const problems = validateProject(project);
      if (problems.length) throw new Error(`專案有問題，先修正：${problems.join("；")}`);
      switch (format) {
        case "mspdi": return C.toMSPDI(project);
        case "mpx": return C.toMPX(project);
        case "csv": return C.toCSV(project);
        case "json": return JSON.stringify(serializeProject(project), null, 2);
        case "mermaid": return C.toMermaid(project);
        default: throw new Error(`不支援的格式：${format}`);
      }
    },
  },
  {
    name: "gantt_import",
    description: "把 Microsoft Project XML（MSPDI）或 CSV 文字轉成專案 JSON，之後可修改再匯出。",
    inputSchema: {
      type: "object",
      properties: {
        format: { type: "string", enum: ["mspdi", "csv"] },
        content: { type: "string", description: "檔案文字內容" },
      },
      required: ["format", "content"],
    },
    run: ({ format, content }) => {
      const project = format === "csv" ? C.parseCSV(content) : parseMSPDIText(content);
      return JSON.stringify({
        summary: projectSummary(project),
        project: serializeProject(project),
      }, null, 2);
    },
  },
];

const PROMPTS = [
  {
    name: "create_gantt_chart",
    description: "依使用者描述產生甘特圖的標準流程",
    arguments: [{ name: "description", description: "專案描述", required: true }],
  },
];

function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const fail = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: params?.protocolVersion || "2024-11-05",
        capabilities: { tools: {}, prompts: {}, resources: {} },
        serverInfo: { name: "gantt-bridge", version: "0.1.0" },
        instructions:
          "產生甘特圖前先呼叫 gantt_schema 取得格式與樣式慣例，再用 gantt_create 建立並驗證，" +
          "需要檔案時用 gantt_export（mspdi 給 Microsoft Project、mermaid 給文件）。",
      });
    case "notifications/initialized":
      return null;
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return fail(-32602, `unknown tool: ${params?.name}`);
      try {
        const text = tool.run(params.arguments || {});
        return reply({ content: [{ type: "text", text }], isError: false });
      } catch (err) {
        return reply({ content: [{ type: "text", text: `錯誤：${err.message}` }], isError: true });
      }
    }
    case "prompts/list":
      return reply({ prompts: PROMPTS });
    case "prompts/get":
      return reply({
        description: PROMPTS[0].description,
        messages: [{
          role: "user",
          content: {
            type: "text",
            text: `請依下列描述產生甘特圖：${params?.arguments?.description || ""}\n` +
              "先呼叫 gantt_schema 確認格式，拆出階段（summary）、任務、里程碑與相依性，" +
              "再呼叫 gantt_create 驗證並取得 Mermaid 碼呈現給使用者；" +
              "若使用者需要檔案，用 gantt_export 匯出 mspdi 或 mpx。",
          },
        }],
      });
    case "resources/list":
      return reply({
        resources: [{
          uri: "gantt://schema", name: "GanttBridge 專案格式",
          description: "專案 JSON 格式、樣式慣例與範例", mimeType: "text/markdown",
        }],
      });
    case "resources/read":
      if (params?.uri !== "gantt://schema") return fail(-32602, `unknown resource: ${params?.uri}`);
      return reply({ contents: [{ uri: "gantt://schema", mimeType: "text/markdown", text: SCHEMA_TEXT }] });
    default:
      return id === undefined ? null : fail(-32601, `method not found: ${method}`);
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const out = handle(msg);
  if (out) process.stdout.write(JSON.stringify(out) + "\n");
});
