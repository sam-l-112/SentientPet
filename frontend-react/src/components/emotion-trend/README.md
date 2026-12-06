# 中、長期對話包（emotion-trend）

情緒分析面板的「中、長期對話」分頁。最初依《情緒變化介面重新設計需求書（中、長期對話）》實作；之後改為「同一張圖三條曲線 + 增量式 sliding window」，需求書中 K 線、長條圖與紅色門檻的規定已不適用。

## 兩包的結構

```
components/
├─ emotion-panel/    外殼：拖曳寬度、標題、分頁切換、錯誤邊界（不放圖表邏輯）
├─ emotion-single/   單一對話包（樣式沿用 styles/app.css 的 .ec-*）
└─ emotion-trend/    中、長期對話包（本資料夾）
```

- 外殼用 `import.meta.glob("../emotion-*/index.js")` 自動載入分頁包；移走任一包的資料夾，另一包仍能編譯與顯示。
- 兩包互不 import；共用的只有唯讀的 `history`（本包只取 `analyzedAt` 與 `score`）和專案全域色票。
- 每包各自包一層錯誤邊界：一邊出錯不會讓另一邊或聊天畫面跟著白畫面。

## 本資料夾的檔案

| 檔案 | 內容 |
|---|---|
| `index.js` | 分頁註冊（key、標籤、排序、元件），載入本包樣式 |
| `TrendView.jsx` | 分頁本體：頂部摘要、「?」使用說明、時間設定、曲線圖 |
| `WindowSettings.jsx` | 三條線的時間設定（短期、中期、長期各一個輸入框） |
| `useWindowSettings.js` | 三條線的分鐘數：讀寫瀏覽器 localStorage、限制在 1～30 的整數 |
| `TrendCharts.jsx` | 曲線圖外框：圖例、Y 軸、提示框 |
| `LineChart.jsx` | 三條曲線（SVG）；`monotonePath()` 是單調三次 Hermite 插值 |
| `Guide.jsx` | 3 步導覽（localStorage 記錄已看過） |
| `calc.js` | 純計算：增量式 sliding window（`createSlidingWindow()`）、每分鐘的點、狀態詞、摘要、Y 軸範圍 |
| `useNow.js` | 目前時間（定時檢查 + 回到前景時更新） |
| `constants.js` | 可調參數：`SHORT_WINDOW_MINUTES`、`MID_WINDOW_MINUTES`、`LONG_WINDOW_MINUTES`、`MIN_VIEW_MINUTES`、`LABEL_STEPS`… |
| `emotionTrendCopy.js` | 所有文字 |
| `emotion-trend.css` | 本包樣式（`.et-*`） |
| `fixtures.js` | 測試用假資料（只在開發模式） |

## 計算方式（增量式 sliding window）

1. **每分鐘一個桶子**：桶子收「這一分鐘內」的訊息，記下分數總和與則數。「現在」那一分鐘（還沒滿 1 分鐘）也是一個桶子。
2. **三條線各自滑動**：每條線維護一個 running 總和與則數，從左往右一分鐘一分鐘滑：
   - 進到下一分鐘 → **加入最右邊**新進來的桶子，**去掉最左邊**滑出視窗的桶子
   - 平均 = running 總和 ÷ running 則數（簡單算術平均，四捨五入到整數）
   - 每移動一步只做一次加法和一次減法，不必每次重新加總整個視窗
3. **三條線**：
   - **短期線（紫）**：預設最近 1 分鐘（1 個桶子）的平均，反應最快、起伏最大
   - **中期線（藍）**：預設最近 5 分鐘的平均
   - **長期線（灰紫）**：預設最近 10 分鐘的平均，最平滑
   - 三條線的分鐘數可以在分頁上自己調整（1～30）
4. **不斷線**：視窗內沒有訊息時，延續這條線上一個算出來的平均；只有第一則訊息之前沒有線。
5. **曲線畫法**：點和點之間用單調三次 Hermite 插值（monotone cubic interpolation）連成平滑曲線。切線用 Fritsch & Butland (1984) 的加權調和平均（與 MATLAB `pchip`、SciPy `PchipInterpolator` 相同），符合 Fritsch & Carlson (1980) 證明的單調條件，所以曲線一定經過每個算出來的點，且不會畫出高於或低於相鄰兩點的假波峰，不會改變數值本身。
6. **X 軸**：長度等於長期線的分鐘數（最少 5 分鐘），右端是「現在」，時間往前走時整張圖往左移，不能往回拖曳。

對話很稀疏時（例如幾分鐘才一則），移動平均只有在訊息進出視窗時才會變，所以曲線會呈現「平台 → S 形轉折 → 平台」的樣子；訊息越密，曲線越接近連續起伏。

## 目前的設定值

| 項目 | 值 | 位置 |
|---|---|---|
| 三條線的時間 | 使用者可在分頁上自己輸入 1～30 分鐘的整數，且必須 短期 < 中期 < 長期（超出時改成最接近的合法值），記在瀏覽器（`sentientpet.emotionTrend.windows`）；下面三列是預設值 | `MIN_WINDOW_MINUTES` / `MAX_WINDOW_MINUTES` |
| 短期視窗 | 最近 1 分鐘 | `SHORT_WINDOW_MINUTES` |
| 中期視窗 | 最近 5 分鐘 | `MID_WINDOW_MINUTES` |
| 長期視窗 | 最近 10 分鐘 | `LONG_WINDOW_MINUTES` |
| 桶子／取點間隔 | 每 1 分鐘 | `SAMPLE_MINUTES` |
| X 軸長度 | 等於長期線的分鐘數，最少 5 分鐘（不能往回拖曳） | `MIN_VIEW_MINUTES` |
| 時間標籤 | 依 X 軸長度：10 分鐘以內每 1 分鐘、20 分鐘以內每 2 分鐘、其他每 5 分鐘；面板太窄時自動加大間隔 | `LABEL_STEPS` / `LABEL_MIN_PX` |
| Y 軸 | 0–100，圖上的值超出時自動延伸（負數完整畫出，並畫 0 線）；只看圖上的值 | `SCORE_MIN` / `SCORE_MAX` |
| 狀態詞 | ≤20 很負面、≤40 偏負面、<60 中性、<80 偏正面、≥80 很正面 | `STATUS_CUTS` |
| 目前綜合分數 | 短期線的最新值（預設最近 1 分鐘平均）；這段沒有訊息時是延續的值並標註 | `calc.js` `buildSummary` |
| 趨勢句 | 短期線現在的值和 10 分鐘前相比，差距 < 5 算差不多；任一方是延續值時顯示資料不足 | `TREND_SAME_RANGE` / `TREND_COMPARE_MINUTES` |
| 時間來源 | 情緒紀錄的 `analyzed_at` | `calc.js` `toPoints` |
| 線的顏色 | 短期 `--sp-lilac-500`（紫）、中期 `--sp-sky-500`（藍）、長期 `--sp-ink-soft`（灰紫），不隨主題色變、不用紅色 | `emotion-trend.css` |

注意：`emotionTrendCopy.js` 裡的文字寫的是「3分鐘」「10分鐘」「30分鐘」，改視窗長度時要一起改文字。

## 測試用假資料

`npm run dev` 後在網址加上 `?trendDemo=<名稱>`，例如 `http://localhost:5173/?trendDemo=many`。
登入後打開情緒面板，切到「中、長期對話」，摘要下方會顯示「測試資料：<名稱>」。正式打包（`npm run build`）不會啟用。

| 名稱 | 情境 |
|---|---|
| `empty` | 空資料 |
| `one` | 只有 1 則 |
| `negative` | 有負分數（含 -38、-27） |
| `gaps` | 中間有空格 |
| `idle` | 很久沒對話（最後一則在 2 小時前） |
| `many` | 大量訊息（最近 3 小時、每分鐘 1–3 則，給老師 Demo） |
| `story` | 照手繪草圖的走勢：最近 30 分鐘、每分鐘 2–3 則，平穩 → 小幅下滑 → 大幅下沉 → 慢慢回升到正面（最適合看三條曲線的差別） |
| `live` | 先放 30 分鐘歷史，之後每 10 秒自動加入一則假訊息，可以看曲線隨時間即時移動 |

## 手動測試步驟

1. **單一對話不受影響**：切到「單一對話」，畫面和行為與改版前相同。
2. **兩包獨立**：把 `emotion-trend/` 暫時移出 `src/components/`，執行 `npm run build` 與 `npm run dev`，單一對話仍正常；放回後改移 `emotion-single/`，中、長期仍正常。測完記得放回。
3. **沒有六大情緒**：中、長期分頁沒有六情緒的圖、卡片、圖例。
4. **三條曲線同一張圖**：用 `?trendDemo=many`，看到紫（短期3分鐘）、藍（中期10分鐘）、灰（長期30分鐘）三條平滑曲線，共用 Y 軸，上方有圖例；越長的視窗越平滑。
5. **不斷線**：用 `?trendDemo=gaps`，對話中斷時三條線延續之前的分數，不會斷開；提示框顯示「沒有新訊息，延續」。
6. **時間會走**：X 軸固定是最近 30 分鐘，不傳訊息時整張圖會隨時間往左移。
7. **新訊息立即反映**：送出一則訊息，分析完成後「目前綜合分數」和紫線最右端立刻更新。
8. **提示框**：滑鼠移到線上，顯示該分鐘三條線的平均與則數；最右端顯示「（現在）」。手機改用點擊。
9. **負分數**：用 `?trendDemo=negative`，負數完整畫出，有 0 線，不會被切掉。
10. **導覽**：清除 localStorage（或用無痕視窗）第一次切到中、長期分頁會出現 3 步導覽，看完不再自動出現；按右上角「?」可重開。
11. **不能往回看**：圖上沒有捲軸，也不能拖曳。
12. **重新整理**：有對話紀錄時重新整理頁面，三條線依訊息時間重建。
13. **5 秒測試**：找 2–3 位沒看過的人，先看導覽再看畫面 5 秒，能說出「這是心情隨時間的變化」。

## 之後可以調整的地方

- 視窗長度：改 `constants.js` 的 `SHORT_WINDOW_MINUTES` / `MID_WINDOW_MINUTES` / `LONG_WINDOW_MINUTES`（記得一起改 `emotionTrendCopy.js` 的文字）。
- 計算方式：只要改 `calc.js` 的 `createSlidingWindow()`（例如改成加權平均）。
- 曲線畫法：改 `LineChart.jsx` 的 `monotonePath()`。
- 線的顏色：改 `emotion-trend.css` 的 `.et-line-*`。
