# ExitPulse 規格導覽

`openspec/specs/` 是現行規格。進行中的變更與驗收清單在 `openspec/changes/`，已封存的變更在 `openspec/changes/archive/`。

產品需求看 [PRODUCT.md](../PRODUCT.md)，色票與版型看 [DESIGN.md](../DESIGN.md)。資料口徑、部署與實測紀錄見 [文件導覽](../docs/README.md)。

| 能力 | 行為範圍 |
| --- | --- |
| [查詢模式](specs/query-modes/spec.md) | 三種主檢視、分享、匯出、收藏與查詢恢復 |
| [資料完整性](specs/data-integrity/spec.md) | 月份發布、工作日、站名、有效天數與資料涵蓋 |
| [地圖工作台](specs/map-workspace/spec.md) | 底圖、圖層、主題及桌機與手機操作 |
| [進階旅次探索](specs/exploration/spec.md) | 逐日逐時、互搭表、站群、趨勢與榜單 |
| [車站與周邊資訊](specs/station-context/spec.md) | 車站沿革、出口、附近地點與最近站 |
| [安全與營運](specs/security-and-ops/spec.md) | 查詢防護、機密設定、更新與驗收 |

1. 先找出主規格中的需求與情境。若要改變系統行為，在 `openspec/changes/` 寫好提案、設計、差異規格和驗收清單，先跑 `openspec validate <change> --strict`。修復既有行為或重構沿用主規格。缺少可判定預期行為的情境時，先把預期寫清楚。
2. 依情境實作並驗收。用自動測試、真實資料或瀏覽器操作核對預期。驗收清單記錄對應情境、命令或操作、結果和未驗證範圍，測試結果應能回指需求。
3. 合併差異並封存後，重跑 `openspec validate --all --strict` 與 `openspec validate --archived`。CI 也先跑這兩項，通過後才執行前後端測試及前端建置。規格檢查負責文件結構，情境驗收負責確認實際行為。

六份主規格的情境、實作、測試與待驗證項目見 [驗收追溯](../docs/ACCEPTANCE.md)。

`tests/test_spec_traceability.py` 隨後端測試執行。新增、移動或重新命名主規格情境時，同步更新追溯表中的行號、實作和證據。

文件敘述採台灣繁體中文。保留 OpenSpec 結構標題、`SHALL`、`WHEN`、`THEN`、程式識別字及命令原文。比較口徑、測試件數與資料涵蓋，以對應的實測或資料紀錄為準。
