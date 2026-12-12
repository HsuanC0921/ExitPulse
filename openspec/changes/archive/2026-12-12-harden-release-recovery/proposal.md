## Why

2.0.0 的備份工具無法讀取 PostgreSQL 18，月更新失敗時可能只撤回目錄。部署也可能帶入較新的 main 或蓋掉排程產物。

## What Changes

- 驗證備份及故障回復，保留本機告警。
- 以標籤提交部署，保留靜態比較和前一版資源。用正式建置驗收地圖視角。

## Capabilities

### Modified Capabilities
- `security-and-ops`: 月更新回復、告警與版本一致性。

## Impact

影響維運腳本、API 映像、發布工作流程與驗收測試。沿用既有 API。
