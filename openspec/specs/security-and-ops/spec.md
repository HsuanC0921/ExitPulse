# Spec

## Purpose

定義公開唯讀服務的查詢限制與部署設定，以及資料更新排程、失敗通知和版本驗收方式，讓維護者能核對更新是否成功、哪些檢查已實際執行。

## Requirements

### Requirement: SQL 與輸入驗證不得形成命令或查詢注入

API SHALL 在入口驗證月份、日期、時段、日型與站名。SQL 值 SHALL 全數使用參數化查詢，動態識別字 SHALL 使用安全識別字組合方式，分析程序不得把使用者輸入交給 shell。

#### Scenario: 使用者送出非法或類似命令列選項的站名
- **WHEN** API 收到不合法月份、時段、空白站名或以 `-` 開頭的站名
- **THEN** API SHALL 在執行分析或 SQL 前回傳固定格式的 `400` 錯誤

#### Scenario: 查詢使用外部輸入值
- **WHEN** SQL 查詢需要使用站名、日期或其他請求參數
- **THEN** 資料層 SHALL 以參數化方式傳入值，且不得以字串插值將請求值拼進 SQL

### Requirement: 機密設定與唯讀服務界線

正式服務 SHALL 從環境變數讀取連線與通知設定。`.env` 與資料檔不得進版本庫。公開 API SHALL 維持唯讀且不要求使用者帳號或保存權杖。

#### Scenario: 啟動正式 API
- **WHEN** API 啟動並連接 PostgreSQL
- **THEN** 系統 SHALL 使用 `EXITPULSE_DATABASE_URL` 與唯讀資料庫角色，不得將密碼寫入程式碼或 HTTP 回應

#### Scenario: 儲存介面偏好
- **WHEN** 前端需要保存使用者端偏好
- **THEN** 系統 SHALL 僅將介面偏好與收藏存入 `localStorage`，不得存入帳號憑證或服務密鑰

### Requirement: 公開 API 具備流量與資源上限

API SHALL 驗證輸入、限制單一來源請求速率、限制分析佇列及執行時間，並以固定錯誤回應拒絕超量或逾時請求。

#### Scenario: 單一來源超過速率限制
- **WHEN** 同一來源請求超過設定的 token bucket 額度
- **THEN** API SHALL 回傳 `429` 與 `Retry-After`，且健康檢查不受此限速攔截

#### Scenario: 分析佇列滿載或逾時
- **WHEN** 分析工作超過佇列容量或執行時間上限
- **THEN** API SHALL 回傳 `429` 或 `504`，不得回傳部分分析結果

#### Scenario: 檢查服務與資料庫就緒狀態
- **WHEN** 維運端呼叫 `/health` 或 `/ready`
- **THEN** `/health` SHALL 回報 API 存活，`/ready` SHALL 另外檢查月份目錄可用性

### Requirement: 更新任務原子發布並通知失敗

部署 SHALL 提供 `systemd` 月資料和輔助資料更新排程。月資料通過來源、涵蓋、總量及站點檢查後才發布。更新失敗時 SHALL 保留可用資料。已設定通知管道時，透過 `tools/notify.py` 發送告警。

#### Scenario: 月資料更新排程執行
- **WHEN** `exitpulse-monthly.timer` 啟動月資料檢查任務
- **THEN** 任務 SHALL 在驗證通過後才發布新月份，並執行 `tools/smoke.py` 檢查 API 與可選的網頁端點

#### Scenario: 輔助資料更新失敗
- **WHEN** 外部資料來源、格式驗證或更新步驟失敗
- **THEN** 更新流程 SHALL 保留發生失敗的資料來源原有版本，並依通知設定回報失敗

#### Scenario: 同一次排程檢查兩年假日曆
- **WHEN** 輔助資料更新未指定年份
- **THEN** 更新流程 SHALL 在同一次執行檢查當年及隔年假日曆。任一年有新增時，SHALL 重建參考表一次

### Requirement: 保留可重現的發布驗證門檻

版本驗收 SHALL 核對適用的 Python 測試、PostgreSQL 合約測試、`tools/smoke.py`、前端單元測試、正式建置與 Playwright E2E，並如實記錄未執行的項目。

#### Scenario: 驗收後端資料行為
- **WHEN** 驗收者執行 `python -m unittest discover -s tests`
- **THEN** 單元測試 SHALL 全數通過。已設定資料庫時，DB 合約測試 SHALL 實際執行並通過

#### Scenario: 驗收端到端發布行為
- **WHEN** 候選版本進入發布驗收
- **THEN** `python tools/smoke.py`、`npm --prefix apps/web test`、`npm --prefix apps/web run build` 與 `npm --prefix apps/web run test:e2e` SHALL 全數通過

#### Scenario: CI 先驗證 OpenSpec
- **WHEN** CI 開始驗證候選變更
- **THEN** CI SHALL 先驗證主規格、進行中的差異規格與已封存變更。任一項未通過時，前後端測試與前端建置 SHALL 不得啟動

### Requirement: 月更新備份與失敗回復

正式月更新 SHALL 以相容的工具完成目錄與參考資料備份才發布。靜態比較與月份目錄應在更新失敗後維持原有版本。

#### Scenario: 備份或月更新驗收失敗
- **WHEN** 備份、產生靜態比較、查詢驗收或替換檔案失敗
- **THEN** 系統 SHALL 中止更新，撤回這次新增的月份並保留原靜態檔

#### Scenario: 在 VPS 查詢本機失敗告警
- **WHEN** 自動更新或部署失敗
- **THEN** 升級與更新腳本 SHALL 在標準錯誤及本機持久檔案記錄時間、任務與錯誤碼，不記錄密碼或完整指令

### Requirement: 標籤部署保留版本一致性

正式發布 SHALL 核對觸發提交，保留排程產物和前一版的雜湊資源。

#### Scenario: 標籤與部署提交不同
- **WHEN** 受限 SSH 部署請求的提交不符合標籤或與遠端主分支不同
- **THEN** 部署 SHALL 在更新工作樹與切換網站前停止

#### Scenario: 切換前端發布目錄
- **WHEN** 新版建置完畢並切換前端
- **THEN** 系統 SHALL 保留現行靜態比較與上一版具雜湊檔名的程式及樣式，使用新版入口檔

### Requirement: 更新與重新發布的可見性

系統 SHALL 在更新失敗時保留可用資料，並讓排程辨認失敗。

#### Scenario: 匯入中或檢查失敗時讀取月份
- **WHEN** 排程正在匯入，或對帳、流量、備份、站點檢查未通過
- **THEN** 其他連線 SHALL 仍讀到原月份目錄與參考資料。提交後的驗收失敗也須一併撤回新增月份和相關參考資料

#### Scenario: 輔助更新只有部分來源失敗
- **WHEN** 至少一個來源更新失敗，其他來源可繼續處理
- **THEN** 腳本 SHALL 保留既有資料並回傳非零結束碼，讓排程留下失敗紀錄

#### Scenario: 維護者重新發布同版號
- **WHEN** 遠端標籤和主分支均指向新提交，但部署目錄仍有同名舊標籤
- **THEN** 部署 SHALL 以遠端標籤驗證指定提交，拒絕不符的版本，不得覆寫舊提交或無關的本機修改

## 基準紀錄

- `deploy/systemd/exitpulse-monthly.timer` 每日 `03:30` 檢查月資料，`deploy/systemd/exitpulse-aux.timer` 每週日 `04:15` 更新輔助資料。`deploy/update-all.sh` 以失敗 trap 呼叫 `tools/notify.py`。
- `.github/workflows/ci.yml` 先驗證 OpenSpec 主規格、進行中的變更及封存變更。通過後才執行 Python 測試、前端測試與建置，安全掃描獨立執行。沒有資料庫時會略過 DB 合約測試。`tools/smoke.py` 與 Playwright E2E 另行執行。
- 測試件數、通過與略過情形依當次輸出記錄，驗收紀錄見 [docs/PROGRESS.md](../../../docs/PROGRESS.md)。
