# VPS 自動更新設計

這套流程供個人或小團隊在單台 VPS 使用，以降低維護成本。資料通過檢查後才發布，以免尚未匯入完的資料影響線上查詢。更新失敗時可回復。

## 現況盤點（決定了設計可以多簡單）

| 項目 | 現況 | 對自動更新的意義 |
| --- | --- | --- |
| 資料存放 | PostgreSQL，每個月一個 schema（`exitpulse_YYYY_MM`），目錄表 `exitpulse_catalog` 只記已發布月份 | 新月份先在自己的 schema 建好，最後才寫入目錄表，這一步就是切換點，天生原子 |
| 匯入交易 | `write_schema` 在單一交易內 DROP、CREATE、COPY，失敗整段回滾 | 不會留下半個月份 |
| 校驗 | `import_od.py` 檢查 CSV 表頭、日期範圍、當月每天都有資料，並寫入 sha256、筆數、總人次。`verify_od.py` 對帳各表加總 | 不用另寫完整性檢查，只要串起來 |
| 資料來源 | data.taipei 索引 CSV（`import_od.py` 的 `INDEX`），逐月 URL | 可以直接讀索引找出「資料庫還沒有的月份」 |
| 重複執行 | `import_od_range.py` 已匯入的月份會略過 | 排程重跑是安全的 |
| API 讀取 | 常駐程序，目錄查詢快取 5 秒，查詢結果快取 120 秒 | 新月份發布後 5 秒內可見，不必重啟 API |

`tools/setup.py` 依官方索引選擇月份並建立資料庫。`tools/update_auxiliary.py` 檢查當年與隔年的假日曆，也可加 `--with-metro-map` 更新圖資。圖資更新保留 `.bak`，最低站數門檻為 90%。`deploy/update-all.sh` 會透過 `tools/notify.py` 發送已設定的失敗告警。

`tools/update_monthly.py` 遇缺少新站座標會停止發布。有 `pg_dump` 與連線設定時，發布前備份目錄與參考資料，保留最近五份備份。

## 一、資料自動更新（每月）

官方發布日不固定。`systemd` timer 每天 03:30 執行 `tools/update_monthly.py` 檢查新月份。沒有新資料就結束。

```mermaid
flowchart TD
  A["讀 data.taipei 索引 CSV"] --> B{"有資料庫沒有的月份？"}
  B -- 否 --> Z["結束，寫一行 log"]
  B -- 是 --> C["下載到暫存檔，Content-Length 與表頭檢查"]
  C --> C2{"tools/holidays/{年}.json 存在？"}
  C2 -- 否 --> X0["停止並告警：缺該年度假日曆"]
  C2 -- 是 --> D["import_od：單一交易建立月份 schema"]
  D --> D2["build_ref：確認 unplaced 新站缺座標清單為空"]
  D2 -- 有缺座標新站 --> X1["不發布，告警：請補車站座標"]
  D2 -- 通過 --> E["verify_od：各表加總對帳"]
  E --> F{"新月份筆數對照前三個月"}
  F -- "落在 ±40% 以外" --> X["不發布，保留 schema 為待查，告警"]
  F -- 正常 --> G["pg_dump 目錄表與參考 schema 備份"]
  G --> H["publish_month 寫入目錄表"]
  H --> I["執行 tools/smoke.py 冒煙測試"]
  I -- 失敗 --> R["從目錄表刪除該月，回到上一版，告警"]
  I -- 成功 --> J["產生並替換靜態比較"]
  J -- 失敗 --> R
  J -- 成功 --> OK["完成，通知「已更新到 YYYY-MM」"]
```

設計重點：

- 月份先寫入 `exitpulse_catalog`，待 API 驗收通過後才替換靜態檔。驗收或檔案更新失敗時撤回目錄列，保留該月 schema。兩步不共用交易，主機突然斷電後需核對目錄與靜態檔。
- `update_monthly.py` 逐月匯入前檢查 `tools/holidays/{年}.json`。缺檔時停止發布，並依通知設定發送告警。
- `build_ref.py` 以 `no coordinates for:` 列出缺座標的車站。`update_monthly.py` 讀到此訊息就停止發布，並依通知設定發送告警。
- **冒煙測試沿用現有工具**：發布後直接執行現有 `tools/smoke.py`，不另外重寫測試腳本。
- **合理性檢查要比 `verify_od` 多一層**：新月份平均每日旅次與前三個月平均比較，落差超過 ±40% 就不發布（`update_monthly.py` 的 `check_volume_sanity`）。官方偶爾會補資料或格式變動，這是最可能出事的地方。
- **失敗告警**：`deploy/update-all.sh` 失敗時寫入 `data/alerts.log` 與標準錯誤。排程可用 `journalctl -u exitpulse-monthly.service` 查詢。Webhook 或 Telegram 另依設定發送。
- **備份**：API 映像內的 `pg_dump` 與正式資料庫同為 18。月更新備份 `exitpulse_catalog` 和 `exitpulse_ref`，成功後才移至 `data/backups/`，保留最近 5 份。這些檔案不含逐月旅次。
- **前端預設比較**：發布成功後，`update_monthly.py` 會重產 `od/default.json`，預設比較跟著最新月份。
- **歷史月份重算**（尚未實作）：官方有時會修正舊月份，之後可加每季一次的重查，比對 sha256，不同才重匯。

## 二、程式更新與 1.0.0 生產環境架構

單台 VPS（建議 2 vCPU / 2–4 GB RAM 起步）用最少的零件做到穩健更新：

1. **Docker Compose 與資源配置**
   - `db`（PostgreSQL 18）：透過 Compose 私有網路提供給 API，使用專用資料卷。正式環境透過 `.env` 設定獨立密碼。
   - `api`（uvicorn）：**固定使用 `--workers 1`**。因 [runner.py](../apps/api/runner.py) 內部已用 `ProcessPoolExecutor` 平行處理查詢並維護進程內快取，開多隻 uvicorn worker 反而會讓 DB 連線數與快取記憶體倍增。
   - `web`（Caddy）：提供 Angular 靜態檔，將 `/api` 代理至 API，開放本機 `5080` 埠給主機 Caddy。正式網域和 TLS 憑證由主機 Caddy 管理。
2. **健康檢查與就緒分離**
   - `/health` 僅回傳 `ok`，`/ready` 端點則確認 PostgreSQL 可讀且目錄表有資料。滾動更新或重啟時等 `/ready` 通過再切流量。
3. **靜態檔快取與 Chunk 404 防護**
   - `index.html` 與動態更新的 `od/default.json` 必須設 `Cache-Control: no-cache`（確保使用者每次開頁都能拿到最新入口，不會拿舊 `index.html` 去要已不存在的舊版 `.js`）。
   - 含內容雜湊的 `.js` / `.css` 設 `max-age=31536000, immutable`。
   - 切換 `current` 前，將上一版原始建置中帶雜湊的 JS 和 CSS 複製到新目錄，並保留現行 `od/default.json`。前端目錄另保留供回切，需定期檢查磁碟空間。
4. **發布節奏（建議走 Release Tag）**
   - 推送 `v*` 標籤會觸發 `release.yml`：先跑完整 CI，再建置前端並把壓縮檔與 SHA-256 附到 GitHub Release。CI 通過後用專用部署金鑰在 VPS 執行 `deploy/update-all.sh upgrade`，工作流程見 `.github/workflows/release.yml`。首次上線由操作人員完成資料還原、驗證與切換，流程見 [正式部署](../deploy/README.md)。
   - 前端與 API 需要回切時使用同一個發布版本。先等 API `/ready` 通過，再切換 `current`，並從對外 HTTPS 路徑執行 `tools/smoke.py`。
5. **資料庫結構版本（`schema_version`）與備份輪替**
   - （尚未實作）`exitpulse_catalog` 建議紀錄 `schema_version`，當程式欄位有變動且尚未完成舊月份 `--recheck` 時能安全識別。
   - 匯入時的暫存 CSV 完畢即刪、`pg_dump` 僅保留最近 5 份、VPS 磁碟使用率超過 `80%` 即發告警，避免長時間運行被日誌與暫存撐爆。
   - 單月匯入在 VPS 上固定帶 `--jobs 1` 執行，避開記憶體尖峰 OOM。`tools/station_info.py --import` 因依賴外部觀光署與資料平台連線，與每月 OD 流程解耦改為獨立週排程，失敗只告警不阻斷新月份上線。

## 三、1.0.0 上線前與自動更新落地順序

以下是 1.0.0 前的規劃，保留當時內容。第 1、2 項已完成，第 4 項的演練沒有留下紀錄。第 3 項的排程已用 systemd timer 實作，告警改由 `deploy/update-all.sh` 呼叫 `tools/notify.py`，沒有採用 `OnFailure`。磁碟水位監控尚未實作。

1. **上線前必改（阻斷級）**：換掉預設 DB 帳密並確認 `.env` 不進版控、`setup.py` `LATEST_MONTH` 改動態讀取、API 補上 `/ready` 檢查 DB 連線、Caddy 設定 `no-cache` 與 MapLibre 所需的 CSP（放行 `worker-src blob:`）。
2. **資料自動更新鏈**：實作 `tools/update_monthly.py`（讀索引 → 跨年假日曆檢查 → `--jobs 1` 匯入 → `build_ref` `unplaced` 檢查 → `verify_od` → 前三個月筆數 ±40% 檢查 → `pg_dump` → 寫入目錄表 → 重產 `od/default.json` → `tools/smoke.py`）與 `tools/rollback_month.py YYYY-MM`。
3. **排程與告警**：設定 `systemd` daily timer（每日 03:30 檢查）與 `OnFailure` 推播通知（Telegram／ntfy），加上磁碟水位監控。
4. **實機雙重演練**：上線前先在測試環境演練兩次——一次匯入正常新月份並確認 `od/default.json` 更新，一次故意餵缺假日曆、缺座標新站或斷尾 CSV，確認系統會在寫入目錄表前擋下並發出通知。

## 四、所有非 OD 外部資料的穩定自動匯入設計

公開平台的 CSV、JSON、ZIP 都是匯入來源。線上查詢資料以 PostgreSQL 為準。逐時 OD 依日期、時段及起站分組，站區設施按來源驗證後收錄。新北醫院以衛生局名冊配對國土測繪中心的名稱及門牌，依醫事機構代碼去重。臺北市公運處已有轉運站點位時，略過同名的 Wikidata 點位。

除了每月捷運 OD 人次外，ExitPulse 還依賴以下外部資料，全部納入「先下載驗證筆數與結構、通過門檻才交易替換、失敗保留舊版並告警」的原則，絕不讓單一外部平台故障洗白線上資料：

| 資料類別 | 目前對應檔案／腳本 | 穩定官方／外部來源 | 更新頻率 | 防呆與失敗保留機制 |
| --- | --- | --- | --- | --- |
| **年度國定假日／補班曆** | `tools/holidays/{YYYY}.json`（已收錄至 2027） | 政府資料開放平臺（`data.gov.tw`）行政院人事行政總處「中華民國政府行政機關辦公日曆表」 | 每月檢查次年（每年 12 月仍缺檔即告警） | 檢查全年 365／366 天完整且含假日／補班註記後才寫入並重跑 `build_ref`，跨年首月 OD 匯入前強制確認檔案存在 |
| **車站基本資料、出口、無障礙設施** | [station_info.py](../tools/station_info.py)（`BASICS`、`ENTRANCES`、`FACILITIES`、`DORTS`） | 臺北市資料大平臺（`data.taipei`）與捷運局公開資源 | 每週一次（與 OD 更新解耦） | 全部抓回後驗證站數與出口數不得低於現行 DB 的 `85%`，通過才在單一交易內替換，外部 5xx／格式異動時保留舊版並告警 |
| **雙北周邊觀光景點** | [station_info.py](../tools/station_info.py)（`ATTRACTIONS`） | 交通部觀光署 `Attraction-json.zip` | 每週一次（尚未比對 `ETag`／`Last-Modified`，每次重新下載） | 有異動才下載解壓，驗證雙北有效經緯度筆數門檻後寫入，失敗則沿用 DB 既有景點 |
| **雙北 YouBike 2.0 場站** | [station_info.py](../tools/station_info.py)（`YOUBIKE_TP`、`YOUBIKE_NTPC`） | 臺北市交通局、新北市政府資料開放平台公開 JSON（免驗證） | 每週一次（隨 `update_auxiliary.py` 自動更新） | 僅取正常營運場站，計算半徑 `450` 公尺內最近 4 站與車柱數，任一來源暫時逾時印出警告並安全略過，不阻斷主要車站資訊更新 |
| **車站歷史沿革與背景摘要** | [station_info.py](../tools/station_info.py)（`fetch_wiki_story`） | 中文維基百科 REST API（無手寫條目時自動補齊並附原文來源） | 每週隨 `station_info.py --import` 自動補齊 | 僅採明確提到「捷運」或「車站」的條目並限縮前 2 句，單站查不到時安全略過 |
| **周邊通勤主力設施（醫院／大學／商場／鐵路與轉運站）** | [station_info.py](../tools/station_info.py)、[station_hubs_wikidata.py](../tools/station_hubs_wikidata.py)、[station_hospitals_ntpc.py](../tools/station_hospitals_ntpc.py) | Wikidata（CC0）、臺北市醫院清冊、新北市衛生局名冊配對國土測繪中心、臺北市公運處 | 每週一次（隨 `station_info.py --import`） | 補足觀光署未收錄的平日通勤地標，優先讀取 7 天內本地快取並驗證距離（700 公尺內）與名稱正規化 |
| **雙北／桃園行政區月人口與年增減** | [update_auxiliary.py](../tools/update_auxiliary.py)、[station_info.py](../tools/station_info.py) | 內政部戶政司 OpenData API（`ODRP014` 各村里現住人口統計月報） | 每週檢查最新可用民國年月並快取於 `data/district-pop.json` | 若當期 API 暫時無法取得，沿用既有的本地快取而不覆蓋 |
| **車站座標與路網幾何（含新通車路線）** | [fetch-metro-osm.mjs](../tools/fetch-metro-osm.mjs)、[build_ref.py](../tools/build_ref.py) | 主源：`data.taipei` 車站與出口座標<br>輔源：OpenStreetMap Overpass API（軌道線型與站點） | 每月／偵測到 `unplaced` 新站時觸發 | 新線通車優先由官方站點資料補齊座標，OSM 路網更新先驗站數與線數不減少、備份舊靜態檔後才覆蓋，避免 Overpass 限流破壞地圖 |
| **地點／地標搜尋** | [places.py](../apps/api/places.py) | 預設 `photon.komoot.io`（可透過 `EXITPULSE_PLACES_ENDPOINT` 切換自架實例） | 即時查詢＋30 分鐘記憶體快取 | 上游 `429`／連線失敗時改比對本地捷運站名（`local_matches`）作為備援；出口描述與觀光署景點尚未納入 |
