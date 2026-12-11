## MODIFIED Requirements

### Requirement: 保留可重現的發布驗證門檻

版本驗收 SHALL 核對適用的 Python 測試、PostgreSQL 合約測試、`tools/smoke.py`、前端單元測試、正式建置與 Playwright E2E，並如實記錄未執行的項目。

#### Scenario: 驗收後端資料行為
- **WHEN** 驗收者執行 `python -m unittest discover -s tests`
- **THEN** 單元測試 SHALL 全數通過；已設定資料庫時，DB 合約測試 SHALL 實際執行並通過

#### Scenario: 驗收端到端發布行為
- **WHEN** 候選版本進入發布驗收
- **THEN** `python tools/smoke.py`、`npm --prefix apps/web test`、`npm --prefix apps/web run build` 與 `npm --prefix apps/web run test:e2e` SHALL 全數通過

#### Scenario: CI 先驗證 OpenSpec
- **WHEN** CI 開始驗證候選變更
- **THEN** CI SHALL 先驗證主規格、進行中的差異規格與已封存變更。任一項未通過時，前後端測試與前端建置 SHALL 不得啟動
