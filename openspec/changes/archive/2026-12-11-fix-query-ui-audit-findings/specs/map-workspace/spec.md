## MODIFIED Requirements

### Requirement: 提供桌機與手機的地圖操作

桌機 SHALL 支援地圖與面板操作，手機 SHALL 可在地圖與分析結果之間切換。系統 SHALL 遵循瀏覽器的減少動態效果偏好。

手機選取兩站後，地圖自動調整視角時 SHALL 為起站與迄站的站名留出空間。

#### Scenario: 手機從分析結果返回地圖
- **WHEN** 使用者在手機上切換至「地圖」
- **THEN** 系統 SHALL 顯示目前查詢的地圖及適用控制項

#### Scenario: 使用者偏好減少動態效果
- **WHEN** 瀏覽器回報 `prefers-reduced-motion: reduce`
- **THEN** 系統 SHALL 以靜態地圖圖層保留流量資訊

#### Scenario: 手機選取站對後切換期別
- **WHEN** 使用者在寬 320px 或 390px 的視窗選取兩站，地圖自動調整視角後，使用者再手動切換月份
- **THEN** 起站與迄站的站名 SHALL 完整顯示在地圖內。切換月份時，地圖 SHALL 保留原視角
