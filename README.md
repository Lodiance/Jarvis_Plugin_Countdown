# 倒數日（countdown）

Jarvis 的 plugin：首頁卡片列出各個日子還有幾天，最近的在最上面，已經過去的排最後。

- **卡片**：按「新增」加一個日子；點任何一行可以修改或刪除。
- **對話**：直接跟 Jarvis 說，例如「幫我記 1 月 8 日結婚紀念日」「開學還有幾天」「把口試改到 6 月 20 日」「刪掉開學」。
- **所在地**：「今天」是哪一天，看你所在地的時間。nas 上預設用台北；不在台灣的話，到卡片的「設定」改。

最多 100 個日子，名稱最多 40 字。跨過午夜後，卡片大約 5 分鐘內會更新天數。

## 開發

寫法在 SDK 的 `docs/plugin-spec.md`（SDK 放在 `.jarvis-sdk/`，不進版控）。

```bash
node .jarvis-sdk/bin/jarvis-plugin.js dev      # 預覽
node .jarvis-sdk/bin/jarvis-plugin.js check    # 檢查
npm test                                       # 這個 plugin 自己的測試，只需要 Node
```

| 檔案 | 內容 |
|---|---|
| `plugin.js` | 卡片和工具 |
| `dates.js` | 日期和時區的計算 |
| `store.js` | 讀寫 `DATA_DIR/countdown.json` |
| `plugin-kit.js` | SDK 裡的副本，不要改 |

`manifest.json` 裡 `examples` 的順序不能隨便換：修改和刪除的範例用的是前面新增範例產生的 `d1`、`d2`。
