# 後端架構 (Supabase / RLS / 推播)

Status: Living document
Last Updated: v1.2.0

## Supabase 與 RLS（現行，v1.0）

- 認證：Supabase Auth（Magic Link + Google OAuth），透過 `proxy.ts`（Next.js 16 把 `middleware.ts` 改名為 `proxy.ts`）在每個 request 刷新 session 並依登入狀態導向。
  - 登入回跳：Magic Link 與 Google 都回到 `/auth/callback`，用 `?code=` 換 session（PKCE）後**一律導回首頁**，不接受 `?next=` 之類的導向參數。舊版有 `next` 並檢查「以 `/` 開頭、不以 `//` 開頭」，但 `/\evil.com` 會被瀏覽器解析成 `//evil.com`，檢查可被繞過；站內沒有任何地方需要 `next`，所以直接移除。
  - 登入失敗時導回 `/login?error=<代碼>`（`auth_callback_failed`：callback 沒有 code 或換 session 失敗；`google_oauth_failed`：取不到 Google 登入網址），登入頁只依已知代碼顯示固定的中文說明（`app/(auth)/login/login-errors.ts`），不把網址參數內容顯示到畫面上。`auth_callback_failed` 最常見的原因是 PKCE 魔法連結在另一個瀏覽器開啟（例如 iPhone 主畫面 App 發起、信件連結在 Safari 打開），說明文字會提示使用者在同一個瀏覽器開啟連結。
  - 回跳網址的網域取自 `NEXT_PUBLIC_SITE_URL`（只取 origin，容忍結尾斜線），正式環境必須設定，否則會退回信任 request header（`lib/site-url.ts`）。Supabase 後台的 Redirect URLs 白名單要與之一致。
  - 安全性回應標頭（`next.config.ts`）：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Content-Security-Policy: frame-ancestors 'none'`、`Referrer-Policy: strict-origin-when-cross-origin`。完整 CSP（限制 script 來源，需搭配 nonce）尚未導入。
- 資料表：`cat_profiles`、`daily_care_logs`、`blood_tests`。（`subscriptions` 表還在，但已經沒有任何程式碼使用，見 [ADR-002](../05-decisions/ADR-002-subscription-tier-model.md) 的「徹底移除 ECPay 訂閱機制」。）
- RLS 模型：`cat_profiles.owner_id = auth.uid()`；`daily_care_logs`/`blood_tests` 透過 EXISTS 子查詢比對 `cat_profiles.owner_id = auth.uid()`。目前只認得單一 owner，不認得協作者。
- **重要維運提醒**：這個專案裡透過 SQL Editor 建立的資料表，不會自動繼承預設的 GRANT 權限。每張新表都要記得補上明確的 `grant ... to <role>` 給每個會用到它的角色（`authenticated`、`service_role`），否則會出現 `permission denied for table X` 這類 runtime 才會發現的錯誤。這是本專案已經踩過的坑（例如 `cat_profiles`/`daily_care_logs`/`blood_tests` 一開始都漏了 `service_role` 的 grant）。

## RLS 模型變更（v1.2：多照護者協作，migration 已寫好，見 `supabase/migrations/20260918*`）

開放協作者後，`daily_care_logs`/`blood_tests` 的政策需要新增「你是這隻貓的 accepted caregiver」條件。20260922 曾把協作者限制為只有 `select`/`insert`（避免任何協作者直接刪光病史，見 `20260922000000_restrict_caregiver_delete.sql`），**後來改為協作者也能 `update`/`delete`**（`20261016000000_allow_caregivers_edit_delete_care_data.sql`，決策見 [ADR-007](../05-decisions/ADR-007-caregivers-edit-delete-care-data.md)）。`cat_profiles`、`pet_caregivers` 的政策不變，協作者仍然不能改貓咪資料或管理協作者：

```sql
-- owner：for all（不變）
exists (
  select 1 from cat_profiles
  where cat_profiles.id = daily_care_logs.pet_id
    and cat_profiles.owner_id = auth.uid()
)

-- caregiver：分開的 select / insert / update / delete 政策，都用同一個條件
exists (
  select 1 from pet_caregivers
  where pet_caregivers.pet_id = daily_care_logs.pet_id
    and pet_caregivers.user_id = auth.uid()
    and pet_caregivers.status = 'ACCEPTED'
)
```

> **產品決策變更**：這個功能最初設計成綁定訂閱狀態（owner 訂閱要 active，第 2 位起的協作者才有存取權），後來改成跟核心記錄功能一樣永久免費，不再檢查訂閱——只保留人數上限。決策脈絡見 [ADR-002](../05-decisions/ADR-002-subscription-tier-model.md)。上面這段 SQL 是拿掉訂閱檢查後的最終版本（見 `20260918050000_remove_caregiver_subscription_gate.sql`），跟訂閱狀態相關的舊版本 SQL 跟坑已經不適用，不再贅述。

**實作時抓到的坑（已修正）**：`cat_profiles` 的協作者讀取政策查 `pet_caregivers`，`pet_caregivers` 的 owner 管理政策又查 `cat_profiles`——這兩張表的 RLS 互相查對方，Postgres 偵測到會無限展開，直接報錯 `infinite recursion detected in policy for relation cat_profiles`。而且不只協作者會踩到：一般 owner 查自己的貓時，Postgres 仍然會一併評估協作者那條政策（多個 permissive 政策是用 OR 組合，不會因為第一條就成立而跳過），所以這個 bug 一度讓**所有人**都讀不到 `cat_profiles`，不只協作者功能壞掉。修法是用 `security definer` 函式（`owns_cat_profile`、`is_invited_caregiver`）打斷循環——函式內部查詢用「建立函式的角色」執行（這裡是 table owner，預設略過自己表的 RLS），不再用「目前登入的使用者」身分觸發對方表的 RLS（見 `20260918030000_fix_cat_profiles_caregiver_rls_recursion.sql`）。**這是一類值得記住的坑：只要兩張表的 RLS 政策互相查對方（不限於單向鏈），就會觸發這個錯誤，設計新政策時要留意雙向依賴，不只檢查單向。**

角色邊界：

- **owner**：唯一能邀請或移除協作者的角色；資料庫權限上也只有 owner 能刪除貓咪檔案，但目前 App 沒有刪除貓咪的功能（刪除會連同協作者看得到的日誌、血檢一併 cascade 刪除且無法復原，要做需另外設計確認流程）。owner 的權限完全來自 `cat_profiles.owner_id`，`pet_caregivers` 表裡沒有 owner 自己的資料列。
- **caregiver**：可讀寫 `daily_care_logs` / `blood_tests`，可讀（不能寫）`cat_profiles`，但不能寫入 `pet_caregivers`（只能把自己的邀請從 `PENDING` 改成 `ACCEPTED`，且有 trigger 擋下順便偷改 `pet_id`/`user_id` 的權限升級風險）。
- 人數上限（`MAX_CAREGIVERS_PER_PET = 3`，owner 隱含算 1 人 + `pet_caregivers` 的 `ACCEPTED`/`PENDING` 筆數）**同時在應用層跟 DB 層檢查**。應用層（`countActiveCaregiverSeats`）只是先做一次友善的預先檢查；真正擋住併發邀請超過上限的是 `pet_caregivers` 的 `before insert` trigger（`enforce_caregiver_cap`），用 `pg_advisory_xact_lock` 把同一隻貓的併發新增序列化，避免兩個併發邀請都通過應用層檢查、都寫入成功（code review 抓到的 TOCTOU 競態條件，修正見 `20260922010000_enforce_caregiver_cap_in_db.sql`）。**這個上限數字目前在 `lib/schemas.ts` 的 `MAX_CAREGIVERS_PER_PET` 跟這個 trigger 裡各寫一份，Postgres 沒辦法直接引用 TypeScript 常數，之後調整上限要記得兩邊一起改。**

詳細需求見 [../01-requirements/caregivers.md](../01-requirements/caregivers.md)，資料契約見 [../02-data-contract/pet-caregiver.md](../02-data-contract/pet-caregiver.md)，決策脈絡見 [../05-decisions/ADR-003-caregiver-cap.md](../05-decisions/ADR-003-caregiver-cap.md)。

### 邀請時把 email 換成 user id

`auth.users` 不透過 PostgREST 對外開放查詢（也不該開放，裡面有密碼雜湊等敏感欄位）。邀請協作者時，owner 只有 email，需要一個方式換成 `auth.users.id` 才能寫進 `pet_caregivers.user_id`。做法是一個 `security definer` 的 Postgres 函式 `find_user_id_by_email(text)`，只 `grant execute` 給 `service_role`，一般使用者連呼叫都不行（見 `20260918020000_caregiver_invite_lookup.sql`）。若查不到，代表對方還沒有 PetVitals 帳號，依產品設計請對方先註冊/登入，不做站外邀請連結。

比對用 `lower(email) = lower(lookup_email)`（見 `20260922020000_case_insensitive_caregiver_email_lookup.sql`）——一開始是大小寫敏感的 `=`，owner 打的大小寫跟帳號實際註冊的不同就查不到人，錯誤訊息卻說「找不到帳號」，誤導使用者以為對方沒註冊（code review 抓到）。

### `getCatProfile()` 現在也認得協作者

`lib/data/cat-profile.ts` 的 `getCatProfile(supabase, userId)` 原本只查 `owner_id = userId`。開放協作者後，一個純協作者（自己沒養貓）會被這個查詢判定「沒有貓」，導致 `requireCatProfile()` 把他導去 `/settings` 重新填貓咪資料表單，永遠進不去打卡/首頁/血檢頁——等於功能做完卻沒人用得到。現在改成：先查自己擁有的貓，找不到才查自己是 `accepted` caregiver 的貓（取最早接受邀請的一筆）。一個人同時擁有自己的貓又是別人協作者的情況，目前只會看到自己的貓，這跟多隻貓咪管理是同一個未來要解的問題（見 [../00-product/roadmap.md](../00-product/roadmap.md)）。

連動地，`settings/page.tsx` 也要判斷「這隻貓是不是我自己的」：不是自己的貓時，貓咪資料改成唯讀顯示（不能透過表單誤觸發建立一筆屬於自己的新貓咪資料），「管理協作者」連結也只有 owner 看得到。

### 應用層流程

- 邀請/移除協作者：`app/(dashboard)/settings/caregivers/actions.ts`，只有 owner 能呼叫。owner 身分檢查抽成 `lib/data/cat-profile.ts` 的 `getOwnedCatProfile()`（回傳「自己擁有的貓」，不是自己的一律當 null），兩個 action 共用，不再各自重複寫 `catProfile.ownerId !== user.id`（code review 抓到的重複邏輯）。邀請時依序檢查：owner 身分 → email 格式 → 人數上限預先檢查 → 用 `find_user_id_by_email` 把 email 換成 user id → 寫入時再被 DB trigger 兜底檢查一次人數上限。不檢查訂閱狀態。
- 接受邀請：`app/(dashboard)/settings/actions.ts` 的 `acceptCaregiverInvitationAction`，任何登入者都能呼叫，實際限制交給 RLS（只能把自己的 `PENDING` 改成 `ACCEPTED`）。`acceptCaregiverInvitation()` 的 UPDATE 會 `.select('id')` 確認真的有更新到資料列——邀請如果已經被 owner 移除或已經處理過，RLS 會讓這個 UPDATE 比對 0 筆但不會回傳 error，不檢查回傳筆數的話會誤報成功（code review 抓到）。接受後要 `revalidatePath` 首頁/打卡/血檢頁，因為這個使用者能看到的貓整個變了。
- UI：邀請通知顯示在 `/settings` 主頁（`pending-invitations-section.tsx`），協作者管理顯示在 `/settings/caregivers`（owner-only，非 owner 存取會被導回 `/settings`）。

## 主動提醒推播的基礎設施（v1.2）

- 資料表：`reminder_schedules`（貓的共用設定，owner 管理、accepted caregiver 唯讀，跟 `cat_profiles` 同一套權限模型，用 `owns_cat_profile`/`is_accepted_caregiver` 兩個 security definer 函式判斷）、`push_subscriptions`（純個人裝置資料，只有本人能讀寫，不受任何協作關係影響）。見 `20260930000000_add_reminder_infrastructure.sql`。
- 需要一組 VAPID 金鑰對（`npx web-push generate-vapid-keys` 產生），公鑰給前端訂閱用（`NEXT_PUBLIC_VAPID_PUBLIC_KEY`）、私鑰僅存在伺服器端環境變數（`VAPID_PRIVATE_KEY`，絕對不能加 `NEXT_PUBLIC_` 前綴）。另外還需要 `VAPID_SUBJECT`（`mailto:` 開頭的聯絡信箱，web-push 規範要求）。
- **排程觸發：cron-job.org（第二次架構反轉，v1.2 開發期間）**：
  1. 最初規劃用 Vercel Cron，查證後確認 Hobby 方案只能一天觸發一次（且時間誤差可達 ±59 分鐘），完全不夠用，Pro 方案要付費升級。
  2. 改用 GitHub Actions 的 `schedule` 排程（設定 `*/5 * * * *`，官方文件標示最小間隔 5 分鐘、免費）。**實際上線後實測發現嚴重不準**：設定每 5 分鐘觸發一次，實測連續 5 次執行的間隔卻是 4-5 小時，GitHub 官方文件只提到「高負載時段可能延遲」，沒有提到會延遲到這種程度——這代表 GitHub Actions 的 `schedule` 對低流量的免費方案 repo 不保證接近設定的間隔執行，對一個「該打輸液了」這種時效性要求高的健康提醒功能是不可接受的。
  3. 最終改用 [cron-job.org](https://cron-job.org/)（免費、最短 1 分鐘間隔、非中國服務、營運超過 15 年的專職排程觸發服務），設定 1 分鐘打一次 `api/cron/send-reminders`，用自訂 header 帶 `Authorization: Bearer $CRON_SECRET`。這類專職排程服務比「拿 CI 平台的 `schedule` 事件順便做排程」可靠得多。
- `api/cron/send-reminders` 從「只有受信任排程服務會呼叫」變成「對外可公開打的網址」，用環境變數 `CRON_SECRET` 當共用密鑰驗證，比對不符就直接拒絕，避免任何人都能觸發推播。
- `api/cron/send-reminders` 的邏輯：把現在時間轉成 Asia/Taipei 時區，無條件捨去到最近的 5 分鐘（跟排程粒度對齊），查出這個時間點所有 `enabled = true` 的排程；逐筆檢查 `last_sent_on` 是否已經是今天（是的話跳過，避免重複推播），通過才組出收件人清單（owner + accepted caregivers）並用 `web-push` 發送；是否重送改由 `push_deliveries` 逐台判斷（不再跳過 `last_sent_on` 為今天的排程），`last_sent_on` 只在至少一台送達時更新為摘要。每天 03:00 清除 30 天前的投遞紀錄。`api/push/ack` 不要求登入（Service Worker 背景喚醒時 session 可能過期），以 `deliveryId` 驗證，列在 middleware 的公開路徑。這個功能永久免費，不檢查訂閱狀態。
- 排程時間（`reminder_schedules.time_of_day`）只接受 5 分鐘整數倍：既然 cron 比對邏輯是捨去到最近 5 分鐘，非整數倍的時間永遠不會被匹配到；`settings/reminders` 的新增表單改用小時/分鐘兩個下拉選單（而非原生 `<input type="time">`），因為手機瀏覽器（尤其 iOS Safari）對原生時間輸入框的 `step` 屬性支援不一致，無法可靠限制選項。
- `lib/data/reminder-schedules.ts` 的 `listReminderSchedulesForPet`/`listDueReminders` 用 `safeParse` 而非會丟錯的 `parse`：單一資料列不符合 schema（例如 schema 收緊後，既有資料變成不合法）只記錄 log 並跳過那一筆，不會讓一筆壞資料拖垮整份清單或整次 cron 掃描。
- `lib/push/send.ts` 的 `sendToSubscription()` 對單一裝置發送並回傳結果；cron 對每台裝置先用 `claimReminderDelivery()`（`lib/data/push-deliveries.ts`）搶下投遞權再發送，結果寫入 `push_deliveries`，單一裝置失敗（含資料庫錯誤）不影響其他裝置，見 [ADR-008](../05-decisions/ADR-008-push-delivery-log.md)；遇到 `WebPushError` 且 `statusCode` 是 404/410（代表瀏覽器那端的訂閱已失效）就直接刪除該筆 `push_subscriptions`，避免之後每次都重複浪費一次注定失敗的請求。
- 應用層：`app/(dashboard)/settings/reminders/`（排程管理頁 + 推播訂閱開關，owner 可管理、accepted caregiver 唯讀）、`app/api/push/subscribe`／`app/api/push/unsubscribe`（登入使用者自己裝置的推播憑證登記/刪除，走一般 RLS 不是 service-role）、`app/api/cron/send-reminders`（上述 cron 邏輯，用 service-role 略過 RLS）、`public/sw.js` 的 `push`/`notificationclick` 事件監聽。排程本體設定在 cron-job.org 帳號裡，不在 repo 裡。
- iOS Safari 對 Web Push 有平台限制（需 iOS 16.4+，且僅限已加入主畫面的 PWA），已在提醒設定頁明確告知使用者裝置相容性。

詳細需求見 [../01-requirements/notification.md](../01-requirements/notification.md)。

## 通知中心第一版（v1.2）

通知中心不新增資料表或變更 RLS。本人 session 查詢既有 `pet_caregivers` 的 PENDING 邀請，沿用接受邀請 action；推播憑證沿用 `push_subscriptions` 及現有 subscribe/unsubscribe API。第一版沒有提醒歷史與已讀資料，見 [ADR-004](../05-decisions/ADR-004-notification-center-mvp.md)。

## 血檢資料結構（ADR-011）

一次檢驗存在 `blood_tests`，每個項目存成 `blood_test_results` 的一列（`20261130000000_add_blood_test_results.sql`）。欄位與規則見 [../02-data-contract/blood-test.md](../02-data-contract/blood-test.md)，決策見 [ADR-011](../05-decisions/ADR-011-kidney-monitoring-data-model.md)。

- **RLS**：`blood_test_results` 自己存一份 `pet_id`，用 `owns_cat_profile` / `is_accepted_caregiver` 判斷，與 `blood_tests` 相同（飼主與 accepted caregiver 都能讀寫刪）。不在政策裡查 `blood_tests`，避免跨表 RLS 互相查詢（見上方的無限遞迴坑）。`pet_id` 由 `(blood_test_id, pet_id)` 複合外鍵保證與所屬檢驗一致。已補 `authenticated`、`service_role` 的 GRANT。
- **寫入：`save_blood_test(p_id, p_pet_id, p_test_date, p_hospital_name, p_notes, p_results jsonb)`**
  - `security invoker`：沿用呼叫者的 RLS，權限規則只寫在 policy 一處。
  - 檢驗與所有結果在同一個交易內寫入；任何一筆結果違反 CHECK 或重複，整次都不存。
  - `p_id` 為 null 時新增到 `p_pet_id`，有值時編輯（不改 `pet_id`）。RLS 擋下時 update 不會報錯，函式用回傳的 id 判斷，找不到時丟出 `BLOOD_TEST_NOT_FOUND`，資料層轉成 `BloodTestNotFoundError`。
  - 結果一律整批取代（先刪後寫）。每次儲存都更新 `verified_at`、`verified_by`。
  - 只 `grant execute` 給 `authenticated`。
- **讀取**：PostgREST 內嵌 `blood_tests(..., blood_test_results(...))`，一次查出。資料層用 Zod 驗證回傳形狀，不用 `as` 斷言。
- **過渡期的舊欄位**：`blood_tests.bun` 等 5 個欄位保留一個版本。`save_blood_test` 雙寫舊欄位，讓新程式出問題時可以退回舊程式；trigger `sync_legacy_blood_test_results` 把舊程式寫入的舊欄位同步到 `blood_test_results`，所以 migration 可以比新程式早套用。舊欄位是 null 時只刪除有數值的結果，「只有原始寫法」的結果保留（`20261130010000_keep_raw_only_results_in_legacy_sync.sql`）。之後用另一個 migration 刪除舊欄位、雙寫與 trigger。
- **上線順序**：
  1. 在 SQL Editor 套用 migration（最後會比對轉換前後的筆數與數值，不一致時整個中止）。
  2. 部署新程式。
  3. 1、2 之間正式站的舊程式照常可用，新增、編輯都會同步到新表。但新程式存的「部分結果」在舊欄位是 null，**舊程式讀到會無法顯示那隻貓的紀錄頁**。新版上線前，部分結果只在測試帳號的貓上測試。
- **本機驗證方式**（2026-11-30）：用本機 Docker 的 `postgres:18-alpine`，加上 `auth.uid()`、`auth.users` 與角色的簡化版，依序跑完所有 migration 再測試函式、RLS 與 trigger。這不是 Supabase 本身，正式套用前仍要在 Supabase 上確認。

## 血壓紀錄（ADR-011 第 3a 步）

`blood_pressure_readings`（`20261202000000_add_blood_pressure_readings.sql`），欄位與規則見 [../02-data-contract/blood-pressure.md](../02-data-contract/blood-pressure.md)。

- **RLS**：`owns_cat_profile` / `is_accepted_caregiver`，與 `blood_test_results` 相同（飼主與 accepted caregiver 都能讀寫刪）。已補 `authenticated`、`service_role` 的 GRANT。
- **上線順序**：只新增資料表、不動既有資料表，migration 可以比新程式早套用，正式站的舊程式不受影響。
- **本機驗證**（2026-12-02）：同上方的 Docker postgres 做法，依序套用全部 26 個 migration 後，用飼主、accepted caregiver、pending caregiver、無關使用者四種身分測過讀寫刪；也測過欄位 check、刪除貓咪時連帶刪除，以及 migration 重複執行。

## 尿檢紀錄（ADR-011 第 3b 步）

`urine_tests`（`20261203000000_add_urine_tests.sql`），欄位與規則見 [../02-data-contract/urine-test.md](../02-data-contract/urine-test.md)。

- **RLS**：`owns_cat_profile` / `is_accepted_caregiver`，與血壓相同。已補 `authenticated`、`service_role` 的 GRANT。
- **上線順序**：只新增資料表、不動既有資料表，migration 可以比新程式早套用；但新程式的紀錄頁會讀這張表，**部署新程式前一定要先套用**，否則紀錄頁會讀取失敗。
- **本機驗證**（2026-12-02）：同上方的 Docker postgres 做法，依序套用全部 27 個 migration 後，用四種身分測過讀寫刪，也測過「至少一項結果」、USG／UPC 範圍、選項與長度的 check、刪除貓咪時連帶刪除，以及 migration 重複執行。

## 醫囑與用藥（ADR-015）

`prescriptions`（`20261204000000_add_prescriptions.sql`），欄位與規則見 [../02-data-contract/prescription.md](../02-data-contract/prescription.md)。

- **RLS**：`owns_cat_profile` / `is_accepted_caregiver`，與尿檢相同。已補 `authenticated`、`service_role` 的 GRANT。
- **上線順序**：只新增資料表、不動既有資料表，migration 可以比新程式早套用；但新程式的設定頁與回診報告會讀這張表，**部署新程式前一定要先套用**，否則兩頁都會讀取失敗。首頁的用藥卡片讀取失敗時只會不顯示，不影響首頁其餘部分。
- **本機驗證**（2026-12-04）：同上方的 Docker postgres 做法，依序套用全部 migration 後，用飼主、accepted caregiver、pending caregiver、無關使用者四種身分測過讀寫刪；也測過名稱（含全空白）、類型、長度、停用日期早於開始日期的 check，邊界值（40／60 字、同一天開始與停用）、刪除貓咪時連帶刪除，以及 migration 重複執行。
- 應用層：`app/(dashboard)/current-prescriptions-card.tsx`（首頁卡片）、`app/(dashboard)/settings/prescriptions/`（清單、新增、編輯，Server Action 依登入者的貓決定 `pet_id`）、`app/(export)/report/[petId]/`（目前用藥與飲食）。

## 回診前整理的保存（ADR-018）

`care_summaries`（`20261205000000_add_care_summaries.sql`），欄位與規則見 [../02-data-contract/care-summary.md](../02-data-contract/care-summary.md)。

- **RLS**：`owns_cat_profile` / `is_accepted_caregiver`，飼主與 accepted caregiver 都能讀寫刪。主鍵是 `pet_id`，產生時 upsert 覆蓋。已補 `authenticated`、`service_role` 的 GRANT。
- **上線順序**：只新增資料表，migration 可以比新程式早套用；**部署新程式前一定要先套用**，否則首頁與報告的 AI 區塊會顯示成「還沒有摘要」、產生後保存失敗。
- **本機驗證**（2026-12-04）：同上方的 Docker postgres 做法，依序套用全部 migration 後，用飼主、accepted caregiver、pending caregiver、無關使用者四種身分測過讀取、upsert 覆蓋、更新、刪除；也測過內容必須是物件、大小上限、期間順序的 check，刪除貓咪時連帶刪除，以及 migration 重複執行。
- **請求流程**（`app/(dashboard)/care-summary-actions.ts`）：確認登入 → 讀取五種紀錄 → `buildCareSummaryInput()` 去識別化 → 資料不足時直接回傳（不占名額）→ `claim_ai_usage()` → 呼叫 API → 格式與內容檢查（`checkCareSummaryOutput()`）→ `finish_ai_usage()` → 代號換回名稱 → upsert 保存 → 刷新首頁與報告。回診報告頁設 `maxDuration = 60`（產生只在這一頁），AI client 逾時 45 秒，這個請求**不重試**（`maxRetries: 0`）：SDK 逾時也會重試，45 秒 × 2 次會超過 maxDuration，平台中斷時使用紀錄會停在 `PENDING` 而被計次。
- **畫面讀取**：回診報告用 `lib/data/care-summary-view.ts` 讀摘要、剩餘次數、各表最新一筆的建立時間（判斷是否有新紀錄）；首頁入口只讀摘要（日期與問題數）。都是輔助資訊，讀取失敗時降級，不讓首頁或報告整頁壞掉。

## AI 功能（見 ADR-010、ADR-018）

Status: Implemented

血檢報告辨識與回診前照護摘要的後端設計。需求見 [../01-requirements/blood-test.md](../01-requirements/blood-test.md#ai-血檢報告辨識)、[../01-requirements/report.md](../01-requirements/report.md#ai-回診前整理)，決策見 [ADR-010](../05-decisions/ADR-010-ai-blood-test-extraction-and-care-summary.md)。

- **呼叫位置**：只從 Server Action 呼叫 Claude API（`@anthropic-ai/sdk`），瀏覽器不直接接觸 API。`lib/ai/anthropic.ts`、`extract-blood-test.ts`、`blood-test-extraction-prompt.ts` 開頭引用 `server-only`，前端元件不小心引用時會在建置階段報錯；測試環境透過 `vitest.config.mts` 的 alias 指向空模組。金鑰放在 `ANTHROPIC_API_KEY`，**不能加 `NEXT_PUBLIC_` 前綴**。
- **模型**：`claude-opus-5-5`，`effort` 在辨識用 `low`、在摘要用 `medium`；開啟 server-side fallback（`fallbacks: "default"`）。輸出用 structured output 固定格式，伺服器端再用 Zod 驗證一次。
- **實測數據**（2026-11-27，本機 dev server，虛構的測試報告圖片）：一次辨識從送出到回應約 5.5 秒，輸入約 3,900 token、輸出約 220 token，費用約 US$0.02。民國年日期、µg/dL、報告上的其他項目（ALT）都正確處理；SI 制單位的報告全部留白並提示換算。真實報告的照片品質、版面差異較大，正式上線前要再用實際報告測試。
- **照片大小**：照片經由 Server Action 上傳，Server Action 的 request body 預設上限是 1MB（專案目前沒有設定 `serverActions.bodySizeLimit`）。前端要壓縮到 900 KB 以下，並在轉成 JPEG 時去除 EXIF，見 [../02-data-contract/blood-test-extraction.md](../02-data-contract/blood-test-extraction.md)。
- **請求流程**：確認登入 → `claim_ai_usage()` 占名額（內部檢查權限、每天上限與總嘗試上限）→ 呼叫 API → `finish_ai_usage()` 記錄狀態與 token 數 → 回傳結果。資料表與函式見 [../02-data-contract/ai-usage-log.md](../02-data-contract/ai-usage-log.md)。
- **不保存內容**：照片、prompt、AI 原始回應都不寫入資料庫、Storage 或 log。唯一的例外是回診前整理：通過檢查、用藥代號換回名稱後的摘要內容保存在 `care_summaries`（每隻貓一份，ADR-018）。錯誤 log 只記錄錯誤代碼，不記錄請求內容（照片 base64 和照護數據都可能出現在錯誤物件裡，log 前要剝除）。
- **Anthropic 端的資料處理**（2026-11-27 查證官方頁面，細節與來源見 ADR-010 第 5 節）：一般 API 的輸入輸出在 30 天內刪除（被標記違規者最長保存 2 年）；商業 API 預設不用於訓練；`claude-opus-5-5` 不是 Covered Model；`inference_geo` 只有 `global` 與 `us` 兩種，資料一定會在台灣境外處理。
- **新增資料表** `ai_usage_logs`：沿用本文件開頭的維運提醒，記得補 `authenticated`、`service_role` 的 GRANT。`claim_ai_usage` 用 `pg_advisory_xact_lock` 序列化併發請求，做法與 `enforce_caregiver_cap` 相同。
