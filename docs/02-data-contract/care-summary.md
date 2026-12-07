# CareSummary

Status: Implemented
Introduced: 未定（隨 `feat/ai-care-summary` 發版時補上版本號）
Implementation: `lib/ai/care-summary-input.ts`（輸入）、`lib/ai/care-summary-output.ts`（輸出格式、內容檢查、代號換回名稱）、`lib/ai/care-summary-prompt.ts`、`lib/ai/generate-care-summary.ts`、`lib/data/care-summaries.ts`（保存）、`app/(dashboard)/care-summary-actions.ts`、`supabase/migrations/20261205000000_add_care_summaries.sql`
Tests: `lib/ai/care-summary-input.test.ts`、`lib/ai/care-summary-output.test.ts`、`app/(dashboard)/care-summary-actions.test.ts`、`components/care-summary-panel.test.ts`
決策：[ADR-010](../05-decisions/ADR-010-ai-blood-test-extraction-and-care-summary.md)、[ADR-018](../05-decisions/ADR-018-care-summary-storage-and-medication-codes.md)

## Purpose

定義「AI 回診前整理」送給 AI 的輸入（已去識別化）、AI 的輸出格式，以及保存的摘要。輸入怎麼從原始紀錄算出來，見 [../03-domain-logic/care-summary-input.md](../03-domain-logic/care-summary-input.md)。

## Input Schema（送給 AI 的資料）

以 `CareSummaryInputSchema`（Zod `.strict()`）定義，多出任何欄位就拋錯、不送出。**不包含**貓名、出生年、飼主或協作者資訊、醫院名稱、任何 `notes` 自由文字、`petId` 等識別碼；血檢不含儀器、參考區間、報告原文；用藥不含名稱、劑量、備註。

| 欄位                                 | 內容                                                                                             |
| :----------------------------------- | :----------------------------------------------------------------------------------------------- |
| `period`                             | `{ start, end, days }`，近 6 個月                                                                |
| `irisStage`                          | 飼主依獸醫診斷設定的分期                                                                         |
| `careTargets`                        | 目標體重、每日飲水目標、醫囑單次輸液量與每日次數                                                 |
| `logging`                            | 期間內有紀錄的天數、期間天數                                                                     |
| `weight`、`subQFluid`、`waterIntake` | `TrendMetric`：`first30Avg`、`recent30Avg`、`changePct`，資料不足時為 null                       |
| `appetite`、`vomit`                  | 最近 30 天與前一段 30 天的筆數                                                                   |
| `weeklySeries`                       | 每週體重、平均輸液、平均飲水                                                                     |
| `bloodTests`                         | 期間內的血檢：`{ testDate, results: { analyte, value }[] }`，只有標準單位的數值                  |
| `analytes`                           | 出現過的項目代碼 → 名稱與單位（讓摘要寫「肌酸酐」而不是代碼）                                    |
| `bloodPressure`                      | 醫院量的收縮壓 `{ date, systolicMmHg, isTreating }[]` 與在家量的次數；期間內沒有時為 null        |
| `urineProtein`                       | 有 UPC 的尿檢 `{ testDate, upc, inflammationSigns }[]`；沒有時為 null                            |
| `medications`                        | `{ code, kind, startDate, endDate }[]`，`code` 如 `[藥物A]`、`[處方飼料A]`                       |
| `ruleResults`                        | 規則引擎的結果：血磷狀態、分期提示、體重警報、血壓與尿蛋白子分期區間（各自取最新一筆，不限期間） |

伺服器另外保留「代號 → 名稱」的對照（`MedicationCodeMap`），不送給 AI。

## AI Output Schema

structured output 固定格式，伺服器端再用 `CareSummaryOutputSchema`（Zod）驗證：

```ts
type CareSummaryOutput = {
  recentChanges: {
    metric:
      | 'WEIGHT'
      | 'SUBQ_FLUID'
      | 'WATER'
      | 'APPETITE'
      | 'VOMIT'
      | 'BLOOD_TEST'
      | 'BLOOD_PRESSURE'
      | 'URINE_PROTEIN'
      | 'MEDICATION'
    text: string
  }[] // 0–6 項
  systemAlerts: { source: 'PHOSPHORUS' | 'STAGE_HINT' | 'WEIGHT_ALERT'; text: string }[] // 0–3 項
  questionsForVet: string[] // 1–5 題
  dataNote: string // 沒有時為空字串
}
```

字數分成兩層（`CARE_SUMMARY_LIMITS`）：prompt 給模型的目標字數，刻意比檢查上限短。模型對中文字數掌握不精準，兩者用同一個數字時，稍微寫長就整份被丟掉、還扣次數（2026-12-04 實測：第 5 條近期變化超過 120 字）。

| 欄位                             | prompt 目標 | 檢查上限 |
| :------------------------------- | ----------: | -------: |
| recentChanges、systemAlerts 每項 |       80 字 |   160 字 |
| questionsForVet 每題             |       50 字 |   100 字 |
| dataNote                         |       80 字 |   160 字 |

## Validation（伺服器端，AI 回傳後）

任何一項不通過，整份摘要都不顯示也不保存，記為 `INVALID`，提示「目前無法產生摘要，請稍後再試」。API 已經處理並收費，所以**計入使用次數**（見 [ai-usage-log.md](./ai-usage-log.md)）：

1. 符合 `CareSummaryOutputSchema`（格式、項目數、字數上限），否則 `SCHEMA_MISMATCH`；回應被截斷時為 `TRUNCATED`。伺服器 log 另外記錄不符合的位置與錯誤種類（例如 `recentChanges.4.text:too_big`），不記錄內容。
2. `systemAlerts` 的每個 `source` 都必須在 `ruleResults` 確實觸發：`phosphorus.status` 為 `HIGH` 或 `LOW`、`stageHint` 不為 null、`weightAlert.isAlert`。否則 `UNTRIGGERED_ALERT`。
3. **禁用寫法**（`BANNED_PATTERNS`），否則 `BANNED_PATTERN`。比對的是寫法，不是單一詞彙：

   | 類別 | 擋下的寫法（示意）                                                                                                        | 不擋的例子                                                                                 |
   | :--- | :------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------- |
   | 診斷 | `診斷為`、`確診`、`已進入第 N 期`、`已經是第 N 期`                                                                        | 「已進入第 3 週」、「目前設定為第 2 期」                                                   |
   | 預後 | `存活`、`預後`、`剩下…天／個月／年`                                                                                       | 「近 30 天」                                                                               |
   | 處方 | `建議…120 ml`（單位後接 `/dL`、`/L` 的檢驗數值不算）、`mg/kg`、`建議改吃／換成／停用／停藥／加藥／增加／減少／調高／調低` | 「輸液劑量是否需要調整？」、「醫囑輸液量 100 ml」、「建議和獸醫確認血磷 5.4 mg/dL 的意義」 |
   | 因果 | `因為／由於／多虧…[藥物A]`、`[藥物A]…使得／導致／造成／改善了／有效／奏效／見效`                                          | 「[藥物A] 開始後的這段期間，血磷由 5.4 降到 4.6」                                          |
   | 產品 | 寵物食品、藥品品牌                                                                                                        | —                                                                                          |

4. **用藥代號**：文字中的代號都必須是這次送出的；沒加方括號的代號（例如「藥物A」）也不合格。否則 `UNKNOWN_MEDICATION_CODE`。

禁用寫法的白話版本（`BANNED_WRITING_RULES`）同時寫進 system prompt，讓模型先避開。這是最後一道保險，主要的控制仍是 prompt 與結構化輸出。

## Stored Summary（`care_summaries`）

| Field                   | Type     | Description                                                                                            |
| :---------------------- | :------- | :----------------------------------------------------------------------------------------------------- |
| petId                   | UUID     | 主鍵，每隻貓一份                                                                                       |
| content                 | jsonb    | `StoredCareSummarySchema`：同輸出格式，但代號已換成「「名稱」」、`dataNote` 沒有時為 null              |
| periodStart / periodEnd | date     | 摘要涵蓋的期間                                                                                         |
| generatedAt             | datetime | 產生時間：記為讀取輸入資料的時間（不是 AI 回應的時間），產生期間新增的紀錄才會觸發「有新增的紀錄」提示 |

- 再產生時覆蓋（upsert）。不保存輸入、AI 原始回應、模型或 token 數（token 數記在 `ai_usage_logs`）。
- RLS：飼主與 accepted caregiver 都能讀寫刪（`owns_cat_profile` / `is_accepted_caregiver`）。刪除貓咪時一併刪除。
- `content` 必須是 JSON 物件、大小不超過 20,000 bytes；`periodEnd` 不早於 `periodStart`。
- 讀取時內容不符合格式（例如日後改格式）就當作沒有摘要，讓使用者重新產生。

## Business Rules

- 期間固定為含今天往前 6 個月（`getPeriodStartDate('6m', today)`）。伺服器上的「今天」用台北日期，和使用次數的計算基準相同。
- 期間內有紀錄的天數少於 7 天、而且沒有任何血檢時，不呼叫 AI，直接顯示「資料不足，至少需要 7 天的照護紀錄或 1 筆血檢」，不計入次數。
- 臨床判斷（`ruleResults`）一律由現有規則計算後傳入，AI 只能引用。
- 保存失敗時仍顯示這次的結果，並提示「沒有保存成功，離開這一頁後就不會留下」。

## Related

- [../03-domain-logic/care-summary-input.md](../03-domain-logic/care-summary-input.md)
- [ai-usage-log.md](./ai-usage-log.md)
- [../01-requirements/report.md](../01-requirements/report.md#ai-回診前整理)、[../01-requirements/dashboard.md](../01-requirements/dashboard.md)
