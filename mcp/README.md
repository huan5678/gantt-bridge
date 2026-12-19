# GanttBridge MCP Server

讓任何支援 MCP 的 Agent（Claude、ChatGPT、Cursor、VS Code…）直接知道
甘特圖需要的格式與樣式，產出可被 GanttBridge 與 Microsoft Project 開啟的檔案，
不用猜格式。零依賴，只需要 Node.js 18+。

## 工具

| 工具 | 用途 |
|---|---|
| `gantt_schema` | 專案 JSON 格式、樣式慣例、範例（Agent 產生前先呼叫） |
| `gantt_create` | 結構化任務 → 驗證結果、要徑、專案 JSON、Mermaid 甘特圖碼 |
| `gantt_validate` | 檢查日期、前置任務參照、相依性循環 |
| `gantt_export` | 匯出 `mspdi`（Project XML）/ `mpx` / `csv` / `json` / `mermaid` |
| `gantt_import` | Project XML 或 CSV 文字 → 專案 JSON |

另外提供 prompt `create_gantt_chart` 與 resource `gantt://schema`。

## 安裝（本機 stdio）

```bash
git clone https://github.com/huan5678/gantt-bridge
cd gantt-bridge
node mcp/server.mjs   # 以 stdio 等待 MCP client 連接
```

### Claude Desktop / Claude Code

```json
{
  "mcpServers": {
    "gantt-bridge": {
      "command": "node",
      "args": ["/path/to/gantt-bridge/mcp/server.mjs"]
    }
  }
}
```

Claude Code 也可以：`claude mcp add gantt-bridge -- node /path/to/gantt-bridge/mcp/server.mjs`

### Cursor / VS Code

同樣的 `mcpServers` 設定（Cursor：`.cursor/mcp.json`；VS Code：`.vscode/mcp.json`，
欄位名為 `servers`）。

## Agent 使用流程

1. 使用者描述專案（「幫我排一個網站改版甘特圖」）。
2. Agent 呼叫 `gantt_schema` 取得格式與樣式慣例。
3. Agent 拆階段（summary）、任務、里程碑、相依性，呼叫 `gantt_create`。
4. 回傳 Mermaid 碼直接呈現；需要檔案時 `gantt_export` 匯出 MSPDI/MPX，
   使用者用 Microsoft Project 或 GanttBridge 開啟。
