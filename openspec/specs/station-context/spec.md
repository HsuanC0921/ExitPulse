# 車站與周邊資訊

## Purpose

車站資訊提供基本資料、出入口沿革及附近地點。正式通車日和最早旅次紀錄分開標示，查閱歷史出入口時也可依期間核對。使用者可搜尋地點，找出附近的車站。

## Requirements

### Requirement: 車站資訊區分通車與旅次紀錄

系統 SHALL 分開呈現正式通車日期與最早旅次紀錄。車站資訊可包含出入口、周邊設施及已收錄的站區背景。

#### Scenario: 查閱車站資訊
- **WHEN** 使用者開啟車站資訊
- **THEN** 系統 SHALL 顯示 `GET /api/v1/od/station-info` 的可用內容，並分開標示正式通車日期與最早旅次紀錄

#### Scenario: 查閱歷史出入口
- **WHEN** 使用者切換站卡的查詢期間
- **THEN** 系統 SHALL 依已確認的出口開放、封閉或重開資料呈現，史料不全的現況座標 SHALL 另作標示

### Requirement: 地點搜尋與最近站

系統 SHALL 提供地點搜尋，並依所選地點與車站座標的直線距離提示最近站。

#### Scenario: 外部地點服務暫時失敗
- **WHEN** `GET /api/v1/map/places` 的外部服務失敗且本地站名可比對
- **THEN** 系統 SHALL 提供本地車站搜尋結果

## 追溯

- [車站脈絡與地圖設計](../../../DESIGN.md)
- `tests/test_station_info.py`、`tests/test_station_hubs_wikidata.py`、`tests/test_station_hospitals_ntpc.py`、`tests/test_api.py`
