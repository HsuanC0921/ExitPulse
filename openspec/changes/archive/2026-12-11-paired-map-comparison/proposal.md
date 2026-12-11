# 兩期地圖切換

## Why

修正前，兩站比較已能在同一張地圖輪播兩個月份。手動切換的按鈕放在人流圖例裡，關閉圖例後就無法選月份，手機上尤其難逐期比較。

## What Changes

- 在「月份輪播」中保留兩個月份按鈕，讓使用者直接選期並暫停輪播。
- 沿用原地圖、流量尺度、查詢條件與版型。雙地圖比較留在 `docs/NEXT.md`。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `map-workspace`：補上兩站比較的同圖切換行為。

## Impact

調整 `apps/web/src/app/radar.html` 的人流控制區。沿用既有 `showMonth()` 與查詢結果。
