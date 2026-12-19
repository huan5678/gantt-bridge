#!/usr/bin/env node
/**
 * Convert a Microsoft Project .mpp/.mpt binary file to MSPDI XML,
 * which GanttBridge (and Microsoft Project itself) can open.
 *
 * Uses @byteink/mppjs: MPXJ (LGPL-2.1) AOT-compiled to a native binary,
 * with per-platform sidecars for Windows / macOS / Linux. No JVM needed.
 *
 * Usage:
 *   npm install @byteink/mppjs
 *   node tools/convert-mpp.mjs input.mpp [output.xml]
 */
import { existsSync } from "node:fs";

const [input, output] = process.argv.slice(2);
if (!input) {
  console.error("Usage: node tools/convert-mpp.mjs <input.mpp> [output.xml]");
  process.exit(1);
}
if (!existsSync(input)) {
  console.error(`找不到檔案：${input}`);
  process.exit(1);
}

let convert;
try {
  ({ convert } = await import("@byteink/mppjs"));
} catch {
  console.error(
    "尚未安裝轉換器。請先執行：npm install @byteink/mppjs\n" +
    "（會依你的作業系統下載對應的 MPXJ 原生程式）"
  );
  process.exit(1);
}

const result = await convert(input, output);
console.log(`已轉換：${result}`);
console.log("把這個 XML 拖進 GanttBridge 即可匯入。");
