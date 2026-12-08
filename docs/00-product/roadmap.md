# Roadmap

Status: Living document
Last Updated: v1.2.0

這份文件只放「還沒做」的前瞻規劃。已完成的交付時程請見 [../06-releases/](../06-releases/)。

## 多隻貓咪管理（預計 v1.3）

**時程：排入 v1.3，v1.2（通知中心）收尾後的下一個版本開發。** 永久免費，不是付費功能（見 [ADR-001](../05-decisions/ADR-001-single-cat-mvp.md) 第二段 Update）。

`cat_profiles` 目前有 `unique (owner_id)` 約束，資料庫層級鎖死一人一貓。開放多貓的步驟：

1. 移除 `cat_profiles_owner_id_key` 這條 unique constraint。
2. 應用層決定貓咪數量上限（例如跟協作者上限一致訂為 3 隻，實際數字屆時再拍板）——PetVitals 已經不收費，不會是訂閱分級的差異化功能，單純是防濫用的上限。
3. 移除 [ADR-005](../05-decisions/ADR-005-single-cat-caregiver-guard.md) 的過渡檢查（`hasAccessibleCat()` 與邀請、接受邀請、建立貓咪三處的阻擋）。
4. 前端需新增貓咪切換 UI（目前所有頁面隱含「使用者只有一隻貓」，`requireCatProfile()` 等輔助函式需要改為接受 `petId` 參數而非隱含推斷）。

決策脈絡見 [ADR-001](../05-decisions/ADR-001-single-cat-mvp.md)。目前不需要動 migration，只需要保留這個路徑不被架構卡死。

## AI 血檢報告辨識與回診前整理（已實作，v1.2.0）

兩個功能：拍照辨識血檢報告來預填表單、把近 6 個月的照護數據整理成回診前摘要。AI 只做資訊整理，不做判斷，臨床提示仍由現有規則計算。觸發點之一是「2026 法國皇家 AI for Pets 創新徵件計畫」（繳件截止 2027/01/06）。決策與限制見 [ADR-010](../05-decisions/ADR-010-ai-blood-test-extraction-and-care-summary.md)；需求見 [blood-test.md](../01-requirements/blood-test.md#ai-血檢報告辨識)、[report.md](../01-requirements/report.md#ai-回診前整理)，資料契約見 [ai-usage-log.md](../02-data-contract/ai-usage-log.md)、[blood-test-extraction.md](../02-data-contract/blood-test-extraction.md)、[care-summary.md](../02-data-contract/care-summary.md)。

## 完整的腎病追蹤（已實作，v1.2.0）

血檢改成「一次檢驗多筆項目結果」：可以只存部分項目，新增鉀、總鈣、iCa、白蛋白、鈉、氯、TCO₂／HCO₃⁻，並保存原始單位、參考區間、儀器與核對狀態。另外新增尿檢、血壓紀錄，以及 IRIS 子分期的顯示。分四個階段進行，四個階段都已完成。決策與分階段計畫見 [ADR-011](../05-decisions/ADR-011-kidney-monitoring-data-model.md)。

## 移除血檢舊欄位與過渡期同步（未排入時程）

ADR-011 第 2 階段把血檢改成 `blood_test_results` 時，為了讓 migration 能比新程式早套用、新程式出問題時也能退回舊程式，`blood_tests` 的舊欄位（BUN、肌酸酐、SDMA、血磷、HCT）先保留一個版本：`save_blood_test` 同時寫新表與舊欄位，舊程式寫入的舊欄位由 trigger `sync_legacy_blood_test_results` 同步到新表（見 `supabase/migrations/20261130000000_add_blood_test_results.sql` 開頭的說明）。

正式站確定不會再退回舊程式後，另開一個 migration 刪除舊欄位、雙寫與 trigger。動手前先確認沒有其他程式還在讀舊欄位，並在本機 Docker 的資料副本演練。

## LINE 整合（未排入時程）

LINE Notify 已於 2025/3/31 停止服務。未來如需 LINE 通知，須改走 LINE Messaging API 官方帳號，需另行申請與審核。對台灣使用者可能有價值，但目前沒有排入任何版本，需要先評估申請流程與維運成本。

## PWA 離線寫入背景同步（未排入時程）

目前離線時只能瀏覽快取內容，無法離線打卡。若要支援離線打卡並於恢復連線後同步，需要 Background Sync／IndexedDB 佇列機制，複雜度較高，暫不排入近期版本。
