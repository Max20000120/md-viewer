# Markdown檢視器

專門用來**看** Markdown 的 Windows 程式，不會改動你的檔案。適合看 AI 產生、會一直更新的文件：檔案一變畫面就更新，並標出改了哪裡。

## 操作

| 動作 | 方法 |
|---|---|
| 開啟 | 雙擊 `.md`、拖進視窗，或按 `Ctrl+O` |
| 搜尋這份文件 | `Ctrl+F`，`Enter` 下一個，`Shift+Enter` 上一個 |
| 搜尋整個資料夾 | `Ctrl+Shift+F`，找檔名和內文，點結果跳到那一行，`Esc` 清除 |
| 下一處／上一處修改 | `N`／`P` |
| 看完了，清除標示 | `X` |
| 字級 | `Ctrl` 加 `+`、`-`、`0` |
| 重新讀取檔案和圖片 | `F5` |
| 換主題和配色 | 右上角的「AA」，深色有 19 組配色 |

綠色是新增，橘色是修改，紅色小標籤是刪除（滑鼠移上去看原文）。標示是跟「上次按看完了」時比較，關掉程式後重新計算。

## 開發

需要 Node.js、Rust 和 Visual Studio C++ 編譯工具。

```powershell
npm install
npm run tauri dev
npm test
npm run tauri build
```

安裝檔會在 `src-tauri/target/release/bundle/nsis/`。

- `src/render.ts`：Markdown 轉換與安全過濾
- `src/diff.ts`、`src/changes.ts`：比對與標示修改
- `src/palettes.ts`：深色配色，加一行就多一組
- `src/find.ts`、`src/folder-find.ts`：文件內搜尋、資料夾搜尋
- `src/main.ts`：視窗操作
- `src-tauri/src/`：讀檔、檔案樹、資料夾搜尋、圖片、監看變動
