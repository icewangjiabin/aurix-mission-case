# AURIX V1.2 企業詢價部署與驗收

正式站使用 Vercel Git 整合。此分支先進入 Preview。現有正式版基準為
`57ce9e80729072a14ca1161cb49db8ebcaed880f`，Vercel deployment
`dpl_HRhHxHh8jCDtmFRxF1hbA4XijLRu`。

## Supabase 與 Vercel

1. 以隔離的 Supabase 專案或分支驗收 Preview，僅存放合成資料。正式環境使用已核對的獨立專案。分別套用
   [migration](../supabase/migrations/20261128000100_aurix_inquiries.sql)。
   Migration 為單一交易，可在相同 schema 重複套用。建立案件、活動、員工、流水號和限流表及相關函式與 RLS。
2. 在 Vercel 依 `.env.example` 分別設定兩個環境。伺服器金鑰存於 Vercel Secret。
   `SUPABASE_SERVICE_ROLE_KEY` 可接 Supabase secret key 或既有 service-role JWT。
   `SUPABASE_PUBLISHABLE_KEY` 可接 publishable key 或既有 anon JWT。
   `INQUIRY_SECURITY_SECRET` 使用每個環境各自產生的高熵隨機值，至少 32 字元。
3. Preview 分支設定 `INQUIRY_MODE=preview` 及一個可控的 `INQUIRY_PREVIEW_EMAIL`。
   兩種信件都寄到這個測試信箱。設定核准後才在 Production 使用 `INQUIRY_MODE=production`。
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
