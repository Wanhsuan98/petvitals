# BloodTestExtraction

Status: Implemented
Introduced: 未定（隨 `feat/ai-features` 發版時補上版本號）
Implementation: `lib/ai/blood-test-extraction.ts`（Zod schema、`toBloodTestPrefill()`，前後端共用）、`lib/ai/blood-test-extraction-prompt.ts`（system prompt 與 JSON schema，`server-only`，不打包進瀏覽器）、`lib/ai/extract-blood-test.ts`（呼叫 API）、`lib/image-compress.ts`（前端壓縮）、`app/(dashboard)/records/new/extract-actions.ts`（Server Action）
Tests: `lib/ai/blood-test-extraction.test.ts`、`lib/ai/image-limits.test.ts`、`app/(dashboard)/records/blood-test-prefill-plan.test.ts`（`planPrefill()`：哪些欄位要填）
決策：[ADR-010](../05-decisions/ADR-010-ai-blood-test-extraction-and-care-summary.md)

## Purpose

定義「血檢報告照片 → AI 辨識結果 → 預填表單」這段流程的輸入、AI 輸出格式，以及轉成表單預填值的規則。辨識結果**不會直接寫入** `blood_tests`，使用者確認並送出後，才會走 [BloodTest](./blood-test.md) 的 `BloodTestSchema` 驗證與寫入。

## Input

| 項目     | 規則                                                                                                                                                                                                                                                                                                                                                                                      |
| :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 張數     | 每次 1 張。多頁報告要分次拍，第二次起只填入仍是空白的欄位（見 Business Rules）                                                                                                                                                                                                                                                                                                            |
| 格式     | `<input type="file" accept="image/*">`，手機可以直接拍照。前端用 canvas 重新編碼成 JPEG 後才上傳，**目的之一是去除 EXIF**：手機照片的 EXIF 可能含有 GPS 位置與裝置資訊，不能送出去                                                                                                                                                                                                        |
| 大小     | 前端壓縮到長邊最多 1600 px、檔案 **900 KB 以下**。Server Action 的 request body 預設上限是 1MB（含 multipart 的額外欄位，見 `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/serverActions.md`），所以要保留空間。之後若要放寬，必須同時設定 `serverActions.bodySizeLimit`，並確認部署平台的 request 大小上限。API 單張圖片的上限以實作當時的官方文件為準 |
| 傳送方式 | base64 直接放進 Messages API 請求，不使用 Files API（Files API 的檔案會保存到刪除為止）                                                                                                                                                                                                                                                                                                   |
| 保存     | 不保存。照片只存在這次請求的記憶體裡，不寫入 Supabase Storage，也不寫入 log                                                                                                                                                                                                                                                                                                               |

## AI Output Schema

用 structured output（JSON schema）固定格式，伺服器收到後再用 Zod（`BloodTestExtractionSchema`）驗證一次；不符合時記為 `INVALID`，計入使用次數（API 已經處理並收費，見 [ai-usage-log.md](./ai-usage-log.md)）。

```ts
type ExtractedResult = {
  value: number | null // 結果是一般數字時的數字本身（「4.6 H」→ 4.6），不換算；帶 <、> 或不是數字時為 null
  rawValueText: string | null // 結果欄原文，含符號與高低標記，例如 '4.6'、'<0.2'、'4.6 H'
  unit: string | null // 報告上的單位原文，例如 'mg/dL'、'umol/L'、'%'
  sourceLabel: string | null // 報告上的項目名稱原文，例如 'CREA'、'Cre'、'肌酸酐'
  referenceRange: string | null // 報告上的參考區間原文，例如 '3.1-7.5'
  instrument: string | null // 報告上明確印出的儀器或方法，例如 'Catalyst One'；沒印出時不推測
  measuredAt: string | null // 這一項所屬區塊印出的檢驗時間，YYYY-MM-DDTHH:mm
}

type BloodTestExtraction = {
  isBloodTestReport: boolean // 照片不是血檢報告（例如拍到貓）時為 false，results 為空陣列
  testDate: string | null // YYYY-MM-DD；報告上只有民國年時換算成西元
  hospitalName: string | null
  // 只列出報告上有的項目，analyte 是項目代碼（見 blood-test.md 的項目表）；沒列出的項目視為未辨識到
  results: (ExtractedResult & { analyte: BloodTestAnalyte })[]
}
```

**為什麼用 `results` 陣列**：structured output 有兩個 schema 限制，超過時 API 直接回 400：

- 「可為 null 或聯集型別的參數」最多 16 個（2026-11-27 實測）。
- 編譯出的語法不能太大（「The compiled grammar is too large」，2026-12-02 實測）。2c 一開始讓 13 個項目各一個 7 欄位的物件（共 91 個欄位），就踩到這個限制。

改成陣列後只有一份項目定義，聯集參數只有 `value` 一個，模型也不必為沒驗的項目輸出一堆空值。文字欄位一律用空字串表示「沒有」，Zod 驗證時再轉回 `null`，上面的型別是轉換後的結果。單元測試會檢查聯集參數不超過 16 個；語法大小無法在本機檢查，schema 改大時要實際呼叫一次 API 確認。

Prompt 要求：找不到或不確定是哪一項的不列，不推測；數值看不清楚時 `value` 回 `null`；同一項目出現多次（例如前後兩次檢驗並列）時只列一筆，取最新日期那一欄（模型仍列了兩筆時，程式取第一筆）；`measuredAt` 用空格代替 `T` 時程式一併接受；不做單位換算；TCO₂ 與 HCO₃⁻ 是不同項目，報告只有其中一個時另一個不填；總鈣與游離鈣分開。

## 轉成表單預填值

每個項目**各自判斷**。報告上找得到這一項（`value` 或 `rawValueText` 至少有一個）時，**報告原始資料一律帶入**；數值另外判斷能不能填進數值欄位，不通過時數值留白並顯示原因，不影響其他項目：

| 項目                         | 接受的單位（不分大小寫、忽略空白） | 備註                                            |
| :--------------------------- | :--------------------------------- | :---------------------------------------------- |
| BUN、CREA、PHOS、TCA（總鈣） | `mg/dL`                            |                                                 |
| SDMA                         | `ug/dL`、`µg/dL`、`μg/dL`          |                                                 |
| HCT                          | `%`                                | 報告寫 `L/L`（0.35）時視為單位不同              |
| ALB                          | `g/dL`                             | `g/L` 視為單位不同                              |
| K、NA、CL、TCO2、HCO3        | `mmol/L`、`mEq/L`                  | 一價離子，mEq/L 與 mmol/L 數值相同，不是換算    |
| ICA（游離鈣）                | `mmol/L`                           | 二價離子，mEq/L 是 mmol/L 的 2 倍，視為單位不同 |

數值的判斷順序：

1. `value` 為 `null`，或 `rawValueText` 以 `<`、`>`、`≤`、`≥` 開頭（模型沒照 prompt 回 null 時的防線）：`rawValueText` 有內容（例如「<0.2」）→ 只帶入原始資料，說明「報告上為「<0.2」，不是單純的數字…不會畫進趨勢圖」；兩者都沒有 → 未辨識到。
2. 單位不在上表 → 數值留白，顯示「報告使用 {unit}，請自行換算成 {標準單位} 後填入」。`unit` 為 `null`（報告沒寫單位）也留白，不假設單位。
3. 數值不符合該項目的範圍（大於 0、不超過 `BLOOD_TEST_ANALYTE_SPECS` 的防手誤上限）→ 數值留白，標示超出合理範圍。
4. 通過 → 預填數值，標示「AI 辨識，請對照報告核對」，並顯示 `sourceLabel` 與原始單位。

原始資料的整理：文字超過資料契約的長度上限時截斷（寫法 30、單位 20、參考區間 40、儀器 40 字）；`rawValueText` 沒抄到但有數字時用數字補上；`measuredAt` 格式不對、日期不存在或晚於今天時留白。`testDate` 不是實際存在的日期或晚於今天時留白；`hospitalName` 超過 30 字時截斷。

**儀器與檢驗時間**：上方的值存檔時會套用到「自己沒填」的所有項目，所以只放「表單上每個有結果的項目都相同」的值：

- 上方空著：這次填入的項目全部相同，而且表單上原本就有結果的項目（手動輸入或前一頁）自己也填了同一個值，才填在上方；否則各項目填在自己的原始資料。
- 上方已有值、這次填入的項目都有自己的值：和上方相同的不重複填，不同的填在項目自己的原始資料。
- 上方已有值、這次有項目沒有這個值（報告沒印）：清空上方，原本就有結果、自己沒填的項目改填上方原本的值，存檔結果不變；這次的項目維持空白，不會被記成前一頁的儀器。

**修正 AI 數值**：使用者把 AI 填入的數值改成不同的數字（離開欄位或送出時判斷），代表 AI 讀錯了，AI 帶入的原始寫法一併清空，避免存檔後數值和原始寫法矛盾。單位、參考區間、儀器、檢驗時間保留。

## Business Rules

- **第二次辨識（多頁報告）只填空白的項目**：數值與原始資料都還空著的項目才會填入；任何一格填過或改過，整個項目都不動，避免同一項的數值與原始資料來自不同來源。
- `isBloodTestReport` 為 `false` 時，不預填任何欄位，顯示「這張照片看起來不是血檢報告」。這一次仍計入使用次數（API 已處理）。
- 模型拒答（整條 fallback 鏈都拒答）時記為 `REFUSED`，顯示「目前無法辨識這張照片，請手動輸入」。
- 單位換算一律不交給 AI，也不由程式自動換算。資料契約維持「自行換算」（見 [blood-test.md](./blood-test.md#單位)）。
- **存檔時的來源與確認**：AI 填入（數值，或只有原始寫法）、使用者沒有改過的項目，儲存時記為 `source = AI_EXTRACTED`；改過數值（只有原始寫法的項目：改過寫法）就記為 `MANUAL`。表單中有 AI 填入的項目時，必須勾選「我已對照報告核對所有數值」才能儲存，見 [blood-test.md](./blood-test.md#核對狀態)。

## Related

- [blood-test.md](./blood-test.md)
- [ai-usage-log.md](./ai-usage-log.md)
- [../01-requirements/blood-test.md](../01-requirements/blood-test.md#ai-血檢報告辨識)
