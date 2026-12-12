## 1. 驗收

- [x] 1.1 以 PostgreSQL 18 驗證備份與還原，測試更新失敗回復及本機告警。隔離容器匯出兩個 schema，還原到獨立資料庫並核對兩筆測試資料。另見 tests/test_release_recovery.py、tests/test_setup_and_aux.py。
- [x] 1.2 驗證部署提交限制、靜態檔延續、正式建置地圖視角。Linux 測試涵蓋錯誤標籤、過時提交與連續切版，guided-query.mjs 在 2.0.0 正式站通過。
- [x] 1.3 前端 69 項、後端 126 項與另行執行的 Linux 部署測試通過。正式建置與主規格 strict 通過，驗收追溯已補入 4 個情境。正式站結果另記於 docs/PROGRESS.md。
