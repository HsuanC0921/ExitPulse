# 進階旅次探索

## Purpose

使用者可按日期與時段查閱旅次，也可透過歷年趨勢、站間互搭表與站群彙總比較結果。查詢結果標示所用期間、旅次方向及資料涵蓋，方便核對兩組資料是否可比。

## Requirements

### Requirement: 查詢日期與分時人次

系統 SHALL 提供日期檢視及分時資料，使使用者能分辨有效時段與無紀錄的小時。

#### Scenario: 查詢單日站對逐時明細
- **WHEN** 呼叫 `GET /api/v1/od/relation-hours` 查詢已涵蓋的日期和站對
- **THEN** 系統 SHALL 回傳 24 個時段，分列去程、回程及 `recorded`，未記錄時段的人次以 `null` 表示

#### Scenario: 查看月份的日期分布
- **WHEN** 查詢 `GET /api/v1/od/calendar`
- **THEN** 系統 SHALL 依查詢範圍回傳該月分日紀錄

### Requirement: 查詢互搭表與站群

系統 SHALL 提供站對矩陣及站群旅次查詢，並明示缺少涵蓋的起站或迄站。

#### Scenario: 互搭表查到部分涵蓋
- **WHEN** `GET /api/v1/od/matrix` 的車站缺少起站或迄站紀錄
- **THEN** 系統 SHALL 提供 `missingOrigins` 或 `missingDestinations`，介面 SHALL 在受影響格子顯示「資料不足」

#### Scenario: 查詢站群旅次
- **WHEN** 呼叫 `GET /api/v1/od/group-flow` 並指定起站與迄站群組
- **THEN** 系統 SHALL 合併同組中指向同一車站的別名，再回傳各期 `daily`。該期有任一站缺少所屬方向的資料時，`daily` SHALL 為 `null`

### Requirement: 查看歷年變化與榜單

系統 SHALL 提供歷年趨勢與最繁忙車站及站對榜單。比較期適用時，成長榜以兩期皆具可比較資料的車站計算。

#### Scenario: 查詢歷年與榜單
- **WHEN** 使用者在相應檢視查看歷年走勢或榜單
- **THEN** 系統 SHALL 依選定條件使用 `GET /api/v1/od/trend` 或 `GET /api/v1/od/leaders` 顯示查詢結果

## 追溯

- [API 執行方式與效能](../../../docs/API.md)
- `tests/test_query_od.py`、`tests/test_api_db.py`、`tests/test_leaders.py`
