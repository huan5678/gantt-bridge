# GanttBridge 甘特橋

跨平台（Windows / macOS / Linux / 手機瀏覽器皆可）甘特圖工具，
以 Microsoft Project 的檔案格式為核心，參考 GanttPRO 的使用方式，
並用 Mermaid 作為文件友善的第二種呈現。

## 功能

- **匯入**：Microsoft Project `.mpp`／`.mpt`／`.mpx`（瀏覽器內以 MPXJ 解析）、XML（MSPDI）、CSV、JSON，拖放即可
- **編輯**：任務表直接改名稱、日期、工期、完成 %、前置任務（FS/SS/FF/SF + lag）、資源、里程碑
- **甘特圖**：SVG 呈現，週末底紋、今天線、相依箭頭、進度條、里程碑菱形；
  可拖曳任務條移動日期、拖右緣改工期；日／週／月縮放
- **要徑**：CPM 計算，浮時為 0 的任務標紅
- **匯出**：MS Project XML 與 `.mpx`（皆可被 Microsoft Project 開啟）、CSV、JSON、
  Mermaid 甘特圖碼（`.mmd`）、SVG 圖
- **Mermaid**：即時產生 `gantt` 語法，可貼進 GitHub / Notion / Obsidian
- 資料只在瀏覽器處理，自動存於 localStorage，不上傳

## Microsoft Project 檔案支援

| 格式 | 匯入 | 匯出 | 說明 |
| --- | --- | --- | --- |
| `.mpp` / `.mpt` 二進位 | ✅ 直接拖入 | ❌ | MPXJ 16.10（TeaVM 編譯為 JS）在瀏覽器內解析，Project 98–2021/365；寫回 .mpp 需匯出 XML/MPX 後在 Project 另存 |
| `.mpx` 交換格式 | ✅ 直接拖入 | ✅ | MPXJ 解析匯入；匯出為 MPX 文字格式 |
| MS Project XML (`.xml`, MSPDI) | ✅ | ✅ | Project 官方交換格式，完整保留任務、相依、資源、指派 |
| CSV / JSON | ✅ | ✅ | 中英文欄位皆可 |

### .mpp 直接讀取

`.mpp` 是未公開規格的二進位格式。GanttBridge 內附 `vendor/mpxj-web.js`：
MPXJ 16.10.0（LGPL-2.1-or-later）以 TeaVM 編譯成的 JavaScript 模組，
拖入 `.mpp`／`.mpt`／`.mpx` 時才載入，在瀏覽器內解析，不上傳。
重建方式見 `vendor/README.md`。

寫回 `.mpp` 二進位目前沒有可靠的開源實作（MPXJ 只讀不寫 .mpp）；
匯出 XML 或 MPX 後用 Microsoft Project 開啟、另存為 `.mpp` 即可。
repo 另附 `tools/convert-mpp.mjs` 作為命令列轉換備援。

## 本機執行

```bash
python3 -m http.server 8000   # 開 http://localhost:8000
node tests/core.test.mjs      # 核心邏輯測試
```

## 架構

- `assets/core.js` — 純函式核心：MSPDI 解析/產生、CSV、CPM 要徑、Mermaid 產生（瀏覽器與 Node 共用）
- `assets/app.js` — 任務表、SVG 甘特圖、拖曳編輯、匯入匯出 UI
- `tools/convert-mpp.mjs` — .mpp → XML 轉換 CLI
- `samples/sample-project.xml` — 可直接匯入的範例 MSPDI 檔
