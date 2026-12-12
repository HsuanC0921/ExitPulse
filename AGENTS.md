# ExitPulse

動手前先讀 [專案約定](CONTRIBUTING.md) 與 [OpenSpec 規格導覽](openspec/README.md)，再定位本次涉及的主規格與驗收情境。

會改變對外行為時，先在 `openspec/changes/` 寫好差異規格與驗收情境，驗證規格後再改程式。修復既有行為或重構時，沿用主規格的驗收情境。測試與瀏覽器實測結果應能對回該情境。

## Angular 與 Material Design 3 Expressive 開發規範

開發 UI 元件、修改樣式或設計前端架構前，必須讀取並遵守下列技能及任務所需的參考資料。

這三份技能不進版本庫，要先安裝到 `.agents/skills/`：Angular 官方技能來自 [angular/skills](https://github.com/angular/skills)，Angular Material 技能來自 [mofirojean/angular-ui-skills](https://github.com/mofirojean/angular-ui-skills)，Material 3 Expressive 技能來自 [abhixv/google-m3-expressive-design-skill](https://github.com/abhixv/google-m3-expressive-design-skill)。

1. **框架架構**：讀取 [Angular 官方技能](.agents/skills/angular-official/SKILL.md)。使用 Angular 22 以上的 Standalone Components、Signals、`linkedSignal`、`httpResource` 和 `@if`、`@for` 內建控制流程，禁止使用 `NgModule` 與舊版結構型指令。
2. **元件實作**：讀取 [Angular Material 技能](.agents/skills/angular-ui-skills/SKILL.md)。使用 `@angular/material` 22.2 以上版本，並透過 `mat.<component>-overrides` 和 CSS Design Tokens 客製樣式，禁止用 `::ng-deep` 覆寫內部樣式。
3. **視覺與動態**：讀取 [Material 3 Expressive 技能](.agents/skills/google-m3-expressive/SKILL.md)。介面須遵循語意色彩、高對比焦點、形狀漸變與物理彈簧動態規範。Angular Material 尚未支援的互動，優先評估 `Mat Expressive`，或依技能參考資料以 CSS／Web Animations API 實作。
