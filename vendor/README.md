# vendor/mpxj-web.js

MPXJ 16.10.0（LGPL-2.1-or-later，見 LICENSE-MPXJ / NOTICE-MPXJ）
以 TeaVM 0.16.0 編譯成的 JavaScript 模組，在瀏覽器內解析
Microsoft Project `.mpp` / `.mpt` / `.mpx`，不需上傳檔案。

介面：`open(Int8Array) -> JSON 字串`、`info() -> 版本資訊`。

由 LGPL build kit 從原始碼自行編譯（MPXJ + Apache POI + RTF Parser Kit，
pinned source jars from Maven Central，SHA-256 驗證）。
