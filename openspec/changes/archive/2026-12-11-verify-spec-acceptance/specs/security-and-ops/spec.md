## MODIFIED Requirements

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
