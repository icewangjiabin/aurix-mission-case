# AURIX V2.0.2 企業詢價部署與驗收

正式站使用 Vercel Git 整合。整合分支 `feature/v2.0.2-inquiry-integration` 只部署 Preview。
正式版與回滾基準為 `2cea40a2d0221c7c2ccf77e1b7c6f78aa95a4146`，
Vercel deployment `dpl_FnKe2WWJNdEPJUJvnoB2eWKYkC5p`。
保留 V2.0.1 的 14 個 Sitemap 網址，新增 `/privacy`；管理頁不索引。

## 分支整合

以下為 Git 衝突的處理方式：

- `index.html`：保留 V2.0.1 首屏、十區順序、圖片及導覽，只加需求、樣箱與隱私入口。
- `inquiry.html`：保留 V2.0.1 選單與 SEO，採 V1.2 三步驟內容及保密提醒。
- `assets/styles.css`：保留 V2.0.1 的選單斷點及版面，接回 V1.2 詢價與後台樣式。
- `gcs-case.html`、`non-red-supply-chain.html`、`oem-program.html`：
  保留 V2.0.1 導覽與頁面，只接回樣箱開發入口。

## Supabase 與 Vercel

1. Preview 使用 AURIX 組織的獨立 `aurix-inquiry-preview`，僅存放合成資料。
   正式環境使用另一個經核對的 AURIX 獨立專案。依順序套用
   [V1.2 基礎 migration](../supabase/migrations/20261128000100_aurix_inquiries.sql)、
   [V2.0.2 分類 migration](../supabase/migrations/20261128172950_aurix_product_categories.sql)。
   基礎 migration 建立案件、活動、員工、流水號和限流表，以及相關函式及 RLS。
   分類 migration 僅擴充專案類別驗證約束，不改動任何案件或員工資料。
2. 在 Vercel 依 `.env.example` 分別設定兩個環境。伺服器金鑰存於 Vercel Secret。
   `SUPABASE_SERVICE_ROLE_KEY` 可接 Supabase secret key 或既有 service-role JWT。
   `SUPABASE_PUBLISHABLE_KEY` 可接 publishable key 或既有 anon JWT。
   `INQUIRY_SECURITY_SECRET` 使用每個環境各自產生的高熵隨機值，至少 32 字元。
3. Preview 值限定於目前整合分支；不可使用舊分支專屬的設定或 Production 的資料庫金鑰。
   設定 `INQUIRY_MODE=preview`，管理通知寄至受控的 `INQUIRY_PREVIEW_EMAIL`，
   客戶確認寄至受控的 `INQUIRY_PREVIEW_CUSTOMER_EMAIL`（未設定時沿用前者），永不使用表單輸入的地址寄信。
   設定核准後才在 Production 使用 `INQUIRY_MODE=production`。
   Production 使用 `INQUIRY_TO_EMAIL` 與客戶填寫的 Email 分別寄送。兩個環境的 Supabase 設定必須隔離。
4. 確認 Resend 寄件網域在後台顯示 Verified，`INQUIRY_FROM_EMAIL` 使用該網域，並以合成詢價確認兩封測試信實際抵達。
5. 從案件詳細頁重送時，已成功交給 Resend 的收件對象會跳過。Resend 接受表示已受理寄送，
   收件結果需在測試信箱或 Resend 郵件事件確認。若前次因逾時未收到回應，
   建議先查 Resend 郵件記錄再重送。供應商冪等保護期間為 24 小時。

## 啟用員工

在各 Supabase 專案關閉一般註冊，啟用 Email 登入，將對應的
`https://部署網域/admin/inquiries` 加入 Auth Redirect URLs，並設定環境自己的 Site URL
（可直接設為此後台網址）及寄信 SMTP。從 Supabase Auth 邀請指定員工。
在員工開啟邀請連結前，用 Auth 使用者 UUID 建立對應授權：

```sql
insert into public.inquiry_staff (user_id, display_name, role)
values ('員工 Auth UUID', '員工顯示名稱', 'admin');
```

`admin` 可匯出 CSV。一般受邀員工使用 `staff`。停權時將該筆 `active` 設為
`false`，現有登入下次存取即失效。保留歷史指派與異動紀錄。員工從邀請連結設定密碼，
再於 `/admin/inquiries` 登入。此登入階段最長一小時，逾時後重新登入。

## Analytics 與隱私

- 設定 Vercel Production 的 `GA4_MEASUREMENT_ID`。在該 GA4 資源將
  `generate_lead` 標記為關鍵事件，選擇每次事件計數。停用該資料串流的自動加強型評估，
  以避免額外傳送完整網址或表單互動。使用 DebugView 驗證同意分析後的單筆成功送出。
  UTM 留在案件來源資料，不送入 GA4，避免使用者自行填入的網址參數包含可識別資訊。
- 上架前核對網站公開法人是否為個資管理者、服務商實際處理地區，以及隱私頁中暫擬的結案後兩年
  保存期。指定負責人執行案件、CSV、郵件及備份的個資保存與清理流程。確認後，如有修改，同步調整政策版本。
- 預先備妥可用的還原備份，驗收兩種員工角色、實際寄信、資料落地、隱私告知與 GA4 後，才合併
  至 `main`。若需回滾，將正式部署回復至上方已知版本，保留已建立的詢價與資料表。

## 本機可重複驗收

```sh
npm ci
npm test
npm run test:browser
```

測試會啟動臨時 PostgreSQL 17 及本機 HTTP 服務。PostgreSQL 使用 Supabase 角色和 Auth UID
的測試替身，Resend、Supabase Auth HTTP 與 GA4 使用合成測試環境。
若未安裝 Google Chrome，可用 `BROWSER_EXECUTABLE` 指向本機 Chromium。
