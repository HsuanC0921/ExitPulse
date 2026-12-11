## 1. 規格與流程

- [x] 1.1 驗證 `security-and-ops` 差異規格「CI 先驗證 OpenSpec」。`openspec validate require-openspec-verification --strict` 在修改 CI 前通過。
- [x] 1.2 更新共用 CI，並在專案指引記錄如何對照規格及留下驗收證據。

## 2. 驗收

- [x] 2.1 核對「CI 先驗證 OpenSpec」情境。解析 CI 與發布工作流程，確認前後端依賴 OpenSpec，發布建置依賴共用 CI。本機用 CI 固定的 OpenSpec 2.3.0 執行 strict 與 archived，封存前分別通過 7 項與 2 項。GitHub Actions 尚未執行。
