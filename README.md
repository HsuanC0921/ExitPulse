# ExitPulse｜臺北捷運旅次變化雷達

[![GitHub Release](https://img.shields.io/github/v/release/HsuanC0921/ExitPulse?label=version)](https://github.com/HsuanC0921/ExitPulse/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Angular 22](https://img.shields.io/badge/Angular-22-dd0031)
![FastAPI](https://img.shields.io/badge/FastAPI-Python_3-009688)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-336791)

**打開地圖，看臺北捷運的人從哪裡來、往哪裡去。** 以公開進出站資料比較兩站旅次消長、追蹤單站逐時人流，或以圓面積看全線進站規模。資料涵蓋 2017 年 1 月至 2026 年 10 月（共 118 個月），線上版位於 [exitpulse.150-230-109-154.sslip.io](https://exitpulse.150-230-109-154.sslip.io)。

**[線上體驗](https://exitpulse.150-230-109-154.sslip.io)** · [三種檢視](#三種檢視與操作) · [快速開始](#快速開始) · [系統架構](#系統架構) · [AI 開發與驗證](#我如何用-ai-開發並驗證) · [資安現況](#資安現況) · [文件導覽](docs/README.md)

![本機預覽，桌機淺色模式（16:9）：左側比較 2022-09 與 2026-09 平日早尖峰的兩站旅次變化，右側地圖以箭頭標示旅次方向](docs/images/live-pairs-16x9.png)

## 為什麼做 ExitPulse

各站進出量能看出哪站最忙。把起點和終點接到地圖上，就能比較兩站之間的人次，以及不同月份或時段的變化。開啟正式站即可試用下方三個例子。

- **南港 → 南港展覽館**：比較 `2022-09` 與 `2026-09` 平日早尖峰，日均從 `770.7` 增至 `1,594.4` 人次。站卡旁列出周邊設施與 6 公里生活圈現住人口。
- **國父紀念館**：切到週末或 24 小時「環形指紋」，查看各時段進站分布與自動標出的爆量日。
- **全線上班日**：選「純工作日」比較各站日均進站人次。這個選項按政府行事曆排除國定假日、納入補班日。

## 三種檢視與操作

桌機版是左面板、右地圖，視窗縮到 1100px 以下時，展開的明細也不會重疊。手機版用底部導覽切換地圖、分析與條件，頂欄切換檢視模式，浮層可以收合，也能加入主畫面。

| 檢視模式 | 看什麼 | 核心操作與分析 |
| --- | --- | --- |
| **兩站比較** | 兩期間哪幾對車站的往來變化最大 | 依占比變化、人次增減或成長率排行，可篩選日型、時段、路線與最低人次，變更條件即自動重查。「手選兩站」可用站名片段或站代號查榜外組合並對調起迄 |
| **單站往來** | 這一站的人從哪裡來、往哪裡去 | 點六線色塊或輸入站名／站代號（如 `BL12`、`R10`）按 Enter 切站。「比站」並列兩站曲線，附 24 小時環形指紋、站型判讀、距離分段、爆量日、重大事件註記與歷年走勢 |
| **全線人次** | 整個路網的人潮集中在哪裡 | 切換「進站量」（空心圓表當期、實心內圓表對照期）與「淨進出」（橘色淨流入、藍色淨流出，前 10 大站直接標人次）。含各站、每天、歷年、互搭表、榜單、紀錄六分頁 |

三種模式都支援網址同步及 `?embed=1` 嵌入，也可直接匯出 `1200×630` PNG 分享圖卡與 Excel 可讀的 UTF-8 BOM CSV。

在首頁輸入站名或站碼，從候選清單選站。若只知道景點名稱，輸入後按「找附近車站」即可帶入原文。也可以直接選「哪兩站的往來變化最大？」或「哪一站進站人次最多？」。想先試一筆查詢，可展開「看看實際例子」。

地圖右上的工具列分成找地點、收藏、圖層、人流與「更多」，定位、回到全圖、立體與全螢幕在地圖右下。手機請先按「視角」展開，按 Esc 即可收合。底圖可即時切換 OpenFreeMap「簡潔／詳圖」與國土測繪中心「臺灣地圖」。地圖也提供 3D 立體地標視角、Photon 地名搜尋、日出日落漸變時間軸及車站出口沿革圖釘。

| 快捷鍵 | 動作 |
| --- | --- |
| `/` | 跳到當前檢視模式的搜尋欄 |
| `[` | 收合或展開左側面板 |
| `J` / `K` | 切換下一組／上一組站對 |
| `Space`、`←` / `→` | 單日時間軸播放／暫停、逐小時切換（焦點不在表單或地圖畫布時） |
| `Esc` | 關閉浮層或退出「只看地圖」 |

### 從選站到查看人流

在首頁輸入「西門」或「BL11」，選站後就能查看各時段人流。想比較全線各站，直接選「哪一站進站人次最多？」。手機切換到分析頁，再回到地圖，會保留剛才的視角。

[手機首頁](docs/evidence/m3-expressive/guided-dark-402-home.png) · [直向地圖](docs/evidence/m3-expressive/guided-camera-390-100.png) · [橫向地圖](docs/evidence/m3-expressive/guided-camera-844-100.png) · [桌機全線排行](docs/evidence/m3-expressive/guided-map-1440.png)

| 單站往來與站區開放資料 | 全線各站進站規模 |
| --- | --- |
| ![單站往來：台北車站往來排行，地圖以透明圓環及獨立徽章標出前 10 名往來站](docs/images/live-station-16x9.png) | ![全線人次：119 站進站規模圓面積與排行](docs/images/live-network-16x9.png) |

| 深色 3D 立體模式 | 手機站對詳情 |
| --- | --- |
| ![深色 3D 立體模式：臺北盆地夜色底圖與立體弧線](docs/images/live-3d-dark-16x9.png) | ![手機深色：南港到南港展覽館的兩站明細，兩個月份的出發占比](docs/images/mobile-detail-dark.png) |

## 快速開始

本機開發需要 Docker（或自備 UTF-8 PostgreSQL）、Python 3.13 與符合 [Angular 22 版本需求](https://angular.dev/reference/versions)的 Node.js。

### 1. 啟動資料庫並匯入預設資料

```bash
docker compose up -d --wait db
python -m pip install -r requirements.txt
python tools/setup.py
```

`tools/setup.py` 預設匯入最近 12 個月（單月連下載約 40 秒），完整匯入 2017-01 起請加 `--all`，也可指定區間（如 `2025-01 2026-09`）。若要清除重建 Docker 資料庫 volume 可跑 `docker compose down -v`（`data/` 內的原始檔會保留）。

### 2. 啟動 FastAPI 後端

```bash
# bash（PowerShell 請用 $env:EXITPULSE_DATABASE_URL = '...'）
export EXITPULSE_DATABASE_URL='postgresql://exitpulse:exitpulse@127.0.0.1:55432/exitpulse'
uvicorn main:app --app-dir apps/api --host 127.0.0.1 --port 5011
```

互動式 API 文件位在 [http://127.0.0.1:5011/docs](http://127.0.0.1:5011/docs)。建議綁在 `127.0.0.1`，避開 Windows `localhost` 優先嘗試 IPv6 造成的 2 秒逾時。

開啟 [本機就緒檢查](http://127.0.0.1:5011/ready) 確認 API 讀得到月份目錄，再用 [月份清單](http://127.0.0.1:5011/api/v1/od/months) 確認要查的月份已匯入。`/ready` 回傳 200 時，月份清單仍可能是空的。

### 3. 啟動 Angular 前端

```bash
cd apps/web
npm ci
npx ng serve
```

打開 [http://localhost:4200/](http://localhost:4200/)，開發伺服器會自動把 `/api` 代理至 `127.0.0.1:5011`。

### 測試與正式部署

```bash
python -m unittest discover -s tests   # 後端單元與合約測試（未設 DB 連線時自動略過 31 項實庫測試）
npm --prefix apps/web test             # 前端單元測試
npm --prefix apps/web run build        # 正式建置
npm --prefix apps/web run test:e2e     # Playwright 瀏覽器煙霧測試（零 Console 錯誤）
```

先啟動 Angular 開發伺服器與 API，並讓 Node 能從本機套件或 `NODE_PATH` 載入 Playwright。瀏覽器測試預設連到 `http://127.0.0.1:4200`，可用 `EXITPULSE_BASE_URL` 切換網址，或用 `PLAYWRIGHT_CHROME_EXE` 指定 Chrome。只驗正式建置的「關於」時，設定 `EXITPULSE_ABOUT_ONLY=1` 並取消設定 `EXITPULSE_BASE_URL`。

`npm --prefix apps/web run test:e2e` 會執行 `ux-smoke.mjs`，其中已包含 `local-acceptance.mjs` 的查詢、分享、錯誤恢復與地圖驗收。其他檢查從專案根目錄執行，例如 `node apps/web/e2e/mobile-menus.mjs`。手機選單測試另需 Playwright 的 WebKit。

| 驗收範圍 | `apps/web/e2e/` 下的測試 |
| --- | --- |
| 桌機、平板、手機橫放、明暗主題與鍵盤 | `layout-matrix.mjs`、`m3-acceptance.mjs` |
| 放大文字、對齊、觸控範圍與字體 | `text-clipping.mjs`、`alignment.mjs`、`m3-tokens.mjs` |
| 單站排名與選取、底圖、立體切換和全線圓圈淡化（Angular 開發模式） | `map-design.mjs` |
| 發布版本、逐時雙向人次、排行差距與展示截圖 | `release-check.mjs` |
| 字標字重、繁中字型預載與字型下載失敗 | `fonts.mjs` |
| 首頁選站、保留搜尋、查詢重試、返回排行與視角工具 | `guided-query.mjs` |
| 手機選單、焦點與無障礙名稱 | `mobile-menus.mjs`、`menu-conflicts.mjs`、`mobile-a11y.mjs` |
| 逐時播放與底圖斷線恢復 | `playback-mobile.mjs`、`basemap-recovery.mjs` |

在全新的 Linux 主機部署正式環境（需 Docker 與 Compose）：

```bash
./deploy/install.sh            # 產生 .env 密碼、編譯前端、建庫匯入並安裝 systemd 排程
./deploy/update-all.sh upgrade # 日後更新版本用
```

CI／Release 工作流程固定所有 GitHub Actions 至 commit SHA：推送 `main` 或 PR 時執行前後端測試、建置與弱掃（gitleaks、hadolint、pip-audit、`npm audit`），推送 `v*` 標籤時額外建置 Release 壓縮檔並透過受限強制指令的專用 SSH 金鑰自動部署 VPS。完整部署手冊見 [deploy/README.md](deploy/README.md)。

## 系統架構

```mermaid
flowchart LR
  subgraph src["資料來源"]
    A["臺北市資料大平臺<br/>OD 分時 CSV"]
    B["OpenStreetMap<br/>路線與車站"]
    C["政府公開資料與 Wikidata<br/>通車日、出口、景點、設施、假日曆"]
  end
  subgraph ops["自動排程與告警"]
    S["systemd 定時排程<br/>deploy/update-all.sh"]
    N["data/alerts.log 本機告警<br/>選用 Webhook / Telegram"]
  end
  subgraph etl["匯入與更新（tools/）"]
    D["setup.py / update_monthly.py<br/>import_od_range.py、import_od.py"]
    E["update_auxiliary.py<br/>build_ref.py、station_info.py"]
    J["fetch-metro-osm.mjs"]
  end
  DB[("PostgreSQL 18<br/>每月一個 schema<br/>加上 exitpulse_ref")]
  subgraph api["FastAPI（apps/api）"]
    F["/api/v1/od/*<br/>限速、快取與同鍵合併"]
    G["分析行程池<br/>query_od.py、analyze_od.py、leaders.py"]
  end
  H["Angular 22 與 MapLibre GL JS<br/>（apps/web）"]
  M["OpenFreeMap Positron / Liberty 3D<br/>國土測繪中心 WMTS · Photon 地點搜尋"]
  A --> D --> DB
  C --> E --> DB
  S --> D
  S --> E
  S --> J
  S -. "任務失敗時記錄" .-> N
  DB --> G --> F --> H
  B --> J -. "靜態檔 metro / releases" .-> H
  M -. 瀏覽器直接取用 .-> H
```

- **匯入與壓縮**：每月資料通過日期、時段與矩陣完整度驗證後才於單一交易內發布，逐時旅次採 `trip_groups` 分組陣列儲存（117 個月由 36.51 GiB 降至 4.15 GiB）。
- **查詢與併發保護**：API 透過常駐 Python 行程池執行分析，同鍵併發請求合併計算，排隊滿載回 429，逾時回 504。詳細端點規格與效能實測見 [docs/API.md](docs/API.md)。
- 文件入口見 [docs/README.md](docs/README.md)。也可直接查 [PRODUCT.md](PRODUCT.md)、[DESIGN.md](DESIGN.md)、[docs/METHODOLOGY.md](docs/METHODOLOGY.md) 與 [docs/DECISIONS.md](docs/DECISIONS.md)。

## 我如何用 AI 開發並驗證

這個專案從頭到尾由我指揮 AI 工具完成，包含程式、測試與文件。以下只寫專案裡查得到的做法：

- **先寫規格再實作**：行為基準、差異規格與驗收情境見 [OpenSpec](openspec/README.md)，產品目標與需求編號見 [PRODUCT.md](PRODUCT.md)，介面細節見 [DESIGN.md](DESIGN.md)。
- **小步提交與人工授權**：40 個以上 Conventional Commits 小步提交，推送、部署與刪除資料均須我明確授權。
- **跨工作階段接力靠文件**：[docs/PROGRESS.md](docs/PROGRESS.md) 記已驗證改動，[docs/NEXT.md](docs/NEXT.md) 收待辦，[docs/DECISIONS.md](docs/DECISIONS.md) 留取捨理由。
- **改動後跑測試**。後端執行 `python -m unittest discover -s tests`，前端執行 `npm --prefix apps/web test` 和 `npm --prefix apps/web run test:e2e`。2.0.1 的後端與部署測試共 128 項，126 項在 Windows 通過，另 2 項分別在 Linux 與獨立 PostgreSQL 測試庫通過。改用 FastAPI 時，也以舊 API 的 27 組回應逐位元比對。
- **不信任 AI 的自我報告**：資安審查以 gitleaks、trivy、hadolint、bandit、semgrep、pip-audit 與本機 OWASP ZAP 實際掃描，每一筆告警皆回到程式碼逐條判讀真問題與誤報。
- **驗收範圍**：這是單人專案，暫不執行實機、螢幕閱讀器與真人使用性測試。正式環境已驗證 `exitpulse_api` 唯讀角色及寫入拒絕。

## 資安現況

ExitPulse 是沒有帳號登入的公開唯讀服務。2026-11-24 完成一輪完整審查與 10 項弱掃，已落實 SQL 全參數化、入口輸入驗證、單一來源 IP 速率限制（僅在直連對端屬內網反向代理時採信 `X-Forwarded-For`）、API 非 root 容器並移除 Linux capability、正式環境改用 `exitpulse_api` 唯讀資料庫角色、嚴格 `script-src 'self'` CSP、`requirements.lock` SHA-256 雜湊鎖定與固定 commit SHA 的 GitHub Actions。

**已知安全限制**
- CSP 的 `style-src` 仍保留 `'unsafe-inline'`（本機 OWASP ZAP 列為 Medium，Angular 與 MapLibre 行內樣式所需的已知取捨，尚未改用 nonce）。
- API 容器尚未啟用唯讀檔案系統，容器基底映像尚未固定 `@sha256`。
- `systemd` 單元檔加固與 Photon 查詢隱私說明待補。

**[SECURITY.md](SECURITY.md)** 列出各層防護、10 項弱點掃描結果與待改善項目。三項資安決策及代價見 **[docs/DECISIONS.md](docs/DECISIONS.md#2026-11-24-資安的三個取捨)**。

## 資料限制與授權

- **環狀線出站限制**：2017-01 至 2026-10 共 118 個月中，有 43 個月涉及環狀線 10 座單線車站目的站紀錄未完整涵蓋。API 回傳 `exitCovered: false`，介面明確標示「資料不足」並補上測試防漏，完整口徑、指標公式與 12 項外部資料授權見 **[docs/METHODOLOGY.md](docs/METHODOLOGY.md)**。
- **程式碼授權**：本專案依 [MIT 授權](LICENSE)釋出。ExitPulse 為獨立開發的資料視覺化專案，與臺北大眾捷運股份有限公司無任何隸屬關係。
