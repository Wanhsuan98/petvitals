# 前端路由設計 (Next.js 16 App Router)

Status: Living document
Last Updated: v1.2.0

```
app/
├── (auth)/
│   ├── login/page.tsx               # Magic Link / Google 登入
│   └── layout.tsx
├── (dashboard)/                     # PWA 應用核心，底部手機導航列 (Tab Bar: 首頁 / 打卡 / 紀錄 / 設定；回診報告入口在首頁卡片與紀錄頁右上角)
│   ├── layout.tsx
│   ├── page.tsx                     # 首頁：今日照護（進度、狀態、打卡按鈕）+ 目前用藥（ADR-015）+ AI 回診前整理入口（ADR-018）+ 體重卡片 + 捷徑（ADR-013）
│   ├── loading.tsx                  # 首頁骨架畫面
│   ├── notifications/
│   │   ├── page.tsx                 # 待處理協作邀請、本裝置推播與提醒設定入口
│   │   ├── loading.tsx
│   │   └── error.tsx                # 讀取失敗可重試
│   ├── log/
│   │   ├── page.tsx                 # 今日進度 + 打卡表單 (React Hook Form + Zod) + 今日紀錄（ADR-013）
│   │   ├── [id]/edit/page.tsx       # 編輯打卡紀錄（刪除在編輯頁）
│   │   └── loading.tsx
│   ├── records/
│   │   ├── page.tsx                 # 摘要頁：每類資料一張卡片（ADR-012）
│   │   ├── loading.tsx
│   │   ├── kidney/ phosphorus/ weight/   # 詳細頁：時間篩選 + 趨勢圖 + 歷次數值
│   │   ├── analytes/                # 其他血檢項目：選單切換項目的趨勢圖（ADR-017，`?item=`）
│   │   ├── blood-pressure/ urine-tests/  # 詳細頁 + new/、[id]/edit/（刪除在編輯頁）
│   │   ├── blood-tests/page.tsx     # 血檢報告清單（依年份分組）
│   │   ├── [id]/page.tsx            # 血檢報告內頁（編輯、刪除）
│   │   ├── [id]/edit/page.tsx       # 編輯血檢
│   │   └── new/
│   │       ├── page.tsx             # 新增血檢報告表單（含 AI 辨識）
│   │       └── loading.tsx
│   └── settings/
│       ├── page.tsx                 # 分組清單（ADR-015）：貓咪資料、照護、通知與說明、帳號
│       ├── loading.tsx
│       ├── settings-list.tsx        # 分組清單的群組與列元件
│       ├── prescriptions/           # 醫囑與用藥清單 + new/、[id]/edit/（刪除在編輯頁）、loading.tsx
│       ├── caregivers/page.tsx      # 協作者邀請/移除管理頁（永久免費）
│       └── reminders/page.tsx       # 提醒排程設定頁（永久免費）
│   ├── care-summary-actions.ts      # AI 回診前整理的 Server Action（在回診報告產生，ADR-018）
│   ├── care-summary-link.tsx        # 首頁的 AI 回診前整理入口（一列連結到報告 #ai-summary）
├── (export)/
│   ├── layout.tsx                   # 只放 iOS 頂端填色（components/ios-top-edge-fill.tsx），報告頁不在底部 Tab 版面內
│   ├── error.tsx
│   └── report/
│       └── [petId]/
│           ├── page.tsx             # 回診報告：上半部「這次回診的重點」（不列印，ADR-019）＋下半部給獸醫的 A4 列印佈局
│           ├── loading.tsx          # 骨架畫面＋返回鍵；動態路由有它才會部分預載，點連結會立刻切換
│           ├── report-back-button.tsx  # 返回鍵，正式頁與骨架共用（standalone 沒有瀏覽器返回鍵）
│           ├── report-view.tsx
│           └── visit-highlights-card.tsx  # 「需要留意」卡片，規則在 lib/visit-highlights.ts
└── api/
    ├── push/                        # 推播訂閱憑證登記/刪除
    │   ├── subscribe/route.ts
    │   └── unsubscribe/route.ts
    └── cron/
        └── send-reminders/route.ts  # cron-job.org 排程觸發，掃描到期提醒並發送 Web Push
```

> 紀錄頁時間篩選（[ADR-009](../05-decisions/ADR-009-records-period-filter-and-charts.md)）：篩選狀態放在各詳細頁的網址參數（例如 `/records/kidney?range=`），`records/records-period.tsx` 的 `useRecordsPeriod` 用 `useSearchParams` 讀取、`window.history.replaceState` 切換（Next.js 會同步到 `useSearchParams`，不觸發伺服器請求）；篩選與彙總在 client 端對已取得的資料計算，不另外發查詢。區間計算在 `lib/records-period.ts`。新增與編輯頁從 `?range=` 取回篩選，只接受合法值後再組回詳細頁網址。趨勢圖在 `records/trend-charts.tsx`，時間軸使用 `chartjs-adapter-date-fns` 與 `date-fns`（皆為 MIT 授權的開源套件，非中國來源）。切換篩選時保留網址上的其他參數（例如 `?from=`）。

> 返回路徑（[ADR-016](../05-decisions/ADR-016-back-to-origin-navigation.md)）：有多個入口的頁面，入口連結帶 `?from=<來源>`，頁面用 `lib/navigation-origin.ts` 的 `parseOrigin`（只接受該頁的固定入口）與 `originBackHref` 算出返回與儲存後的網址；腎指標、血磷、其他血檢項目頁的「新增血檢」是 client 元件 `records/new-blood-test-link.tsx`，才能帶上目前的時間篩選。血檢報告內頁沿用 `records/report-origin.ts`（ADR-012）。

> `(dashboard)/` 下每個分頁路由都是各自獨立的 Server Component，每次切換分頁都會即時對 Supabase 發查詢；為了避免切換時畫面空白卡頓，每個分頁都補上對應內容形狀的 `loading.tsx` 骨架畫面（v1.2）。回診報告（`(export)/report/[petId]/`）也有骨架：它是動態路由，沒有 `loading.tsx` 時 Next.js 不會預先載入，點連結後畫面要等伺服器整頁畫完才切換，使用者會以為沒點到而重按。骨架上保留返回鍵，standalone 模式下報告載完前也能離開。

## 通知中心（v1.2）

- `/notifications` 僅需登入，不使用 `requireCatProfile()`；沿用本人 session 查詢 `pet_caregivers` 與可存取的貓咪資料。
- 首頁 Server Component 查詢本人待接受邀請，將數量傳入鈴鐺連結；設定頁保留邀請操作並提供通知中心入口。
- 重用 `PendingInvitationsSection` 與 `PushSubscribeToggle`。推播狀態以瀏覽器訂閱與權限為準，檢查逾時可重試；返回前景重新檢查。
- 接受邀請後 `revalidatePath` 通知中心、首頁、設定、打卡、紀錄及提醒頁；送出／移除邀請也讓通知入口重新驗證。跨使用者更新需對方重新導覽或重新整理，不使用 Realtime。
- 通知頁使用「重新整理」重新取得伺服器資料，資料錯誤由 route error boundary 的 `retry()` 重取；沒有邀請為明確空狀態，不當作錯誤。

## Related Documents

- 各功能行為細節：[../01-requirements/](../01-requirements/)
- 後端與資料存取：[backend.md](./backend.md)
