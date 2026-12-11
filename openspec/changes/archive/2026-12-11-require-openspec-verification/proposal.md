## Why

目前 CI 只在前端工作檢查 OpenSpec 主規格與進行中的變更。後端測試可先跑，封存變更也沒有同樣的 CI 檢查。

## What Changes

- 前後端共用 OpenSpec 檢查。主規格、進行中的變更和封存變更驗證通過後，才執行前後端測試與建置。
- 貢獻流程記錄每次變更所依據的需求與驗收情境，並留下實測結果。

## Capabilities

### Modified Capabilities

- `security-and-ops` 新增 CI 規格驗證情境。

## Impact

調整共用 CI 工作流程及專案文件。原有產品行為與測試門檻維持原樣。
