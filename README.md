# 第六屆大橘大綠運動會 2.0

GitHub Pages 的新版入口位於 `v2/`。根目錄保留原版 `index.html`，四張新版圖片取自原始 HTML，其解碼後的檔案與 Netlify 舊站素材逐位元相同。

## 本機開發

使用 Node.js 24。在 PowerShell 執行以下命令，然後開啟 http://127.0.0.1:8787/。

    $env:LOCAL_PREVIEW = '1'
    node scripts/extract-assets.mjs
    node backend/server.mjs

預覽資料寫到本機 `preview.sqlite`。沒有設定管理密碼時，管理登入停用。執行 `node --test backend/server.test.mjs` 測試時會建立隔離的 SQLite 檔案，結束後清除。

## 正式發布

1. 將 `Dockerfile` 部署到可掛載持久磁碟的容器服務，使用單個實例。掛載持久磁碟後，將 `DB_PATH` 設為該磁碟上的絕對檔案路徑，例如 `/data/sports2027.sqlite`。保留磁碟與定期備份，在不同環境使用不同的資料庫。
2. 設定 `FRONTEND_ORIGIN=https://veganbrian.github.io`。由主辦人直接在雲端的秘密設定輸入 `ADMIN_PIN`。服務會限制錯誤嘗試，四位數密碼仍容易被猜中。正式服務應只透過 HTTPS 對外提供。
3. 確認後端的公開 `/api/settings` 可以存取，再將 `v2/config.js` 中正式網站使用的空字串改為實際 HTTPS API 位址，包含結尾的 `/api`，不含結尾斜線。這個網址是公開設定，其他私密設定由後端服務保存。
4. 發布工作需先執行 `node scripts/extract-assets.mjs` 產生原圖，再上傳原版 `index.html` 與 `v2/`。在驗證環境檢查手機版、拉霸動畫、雙客戶端同步、無權限管理請求與報名連結，再合併到 GitHub Pages 的發布分支。確認新版路徑可公開存取後，使用管理頁設定主辦單位提供的報名網址。報名網址留空時，報名按鈕不會顯示。

每次運動紀錄可登記 1 至 300 分鐘，同一姓名每天最多自行登記 720 分鐘。愛心依瀏覽器識別，留言牆顯示最近 100 則公開留言。管理員可查閱完整紀錄。
