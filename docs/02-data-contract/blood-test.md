# BloodTest

Status: Implemented
Introduced: v1.0.0（「一次檢驗 + 多筆項目結果」：未定，見 [ADR-011](../05-decisions/ADR-011-kidney-monitoring-data-model.md) 第 2 階段）
Implementation: `lib/schemas.ts`（`BloodTestWriteSchema`、`StoredBloodTestSchema`、`BLOOD_TEST_ANALYTE_SPECS`）、`lib/data/blood-tests.ts`、`lib/blood-test-results.ts`
Migration: `20261130000000_add_blood_test_results.sql`

## Purpose

記錄每次回診的血檢結果，是血磷判讀、分期提示、趨勢圖與回診報告的資料來源。

一次檢驗（`blood_tests`）可以只驗部分項目，每個有驗的項目存成一筆結果（`blood_test_results`）。**沒有那一筆就代表「未測」**，不用 0 或其他特殊值表示。

## BloodTest（一次檢驗，`blood_tests`）

| Field        | Type              | Required | Description                                                  |
| :----------- | :---------------- | :------- | :----------------------------------------------------------- |
| id           | UUID              | No       | Record ID                                                    |
| petId        | UUID              | Yes      | Cat profile ID，由伺服器依登入者的貓決定，不接受 client 傳入 |
| testDate     | YYYY-MM-DD        | Yes      | 檢驗日期，必須是實際存在的日期                               |
| hospitalName | string            | No       | 醫院名稱，最多 30 字                                         |
| notes        | string            | No       | 備註，最多 100 字                                            |
| results      | BloodTestResult[] | Yes      | 這次檢驗的項目結果，寫入時至少一筆、同一項目只能一筆         |
| verifiedAt   | datetime          | 讀取時有 | 最後一次「整份確認」的時間，見下方核對狀態                   |
| createdAt    | datetime          | No       | 建立時間                                                     |

資料庫另有 `verified_by`（最後確認的使用者，既有資料為 null），畫面目前不顯示。

## BloodTestResult（一個項目，`blood_test_results`）

| Field              | Type                       | Required | Description                                               |
| :----------------- | :------------------------- | :------- | :-------------------------------------------------------- |
| analyte            | 項目代碼                   | Yes      | 見下方項目表                                              |
| value              | number                     | 見規則   | **標準單位**的數值，用於趨勢圖與判讀。大於 0，上限依項目  |
| rawValueText       | string                     | 見規則   | 報告上的原始寫法，例如 `4.6`、`<0.2`、`4.6 H`，最多 30 字 |
| rawUnit            | string                     | No       | 報告上的原始單位，最多 20 字                              |
| referenceRangeText | string                     | No       | 報告上的檢驗室參考區間原文，最多 40 字                    |
| referenceLow       | number                     | No       | 參考區間下限，單位同 `rawUnit`                            |
| referenceHigh      | number                     | No       | 參考區間上限，單位同 `rawUnit`；不能小於下限              |
| measuredAt         | datetime                   | No       | 檢驗時間（同一份報告上各儀器的時間可能不同）              |
| instrument         | string                     | No       | 儀器或檢驗方法，例如 `IDEXX Catalyst One`，最多 40 字     |
| source             | `MANUAL` \| `AI_EXTRACTED` | Yes      | 數值來源，預設 `MANUAL`                                   |

- `value` 與 `rawValueText` 至少要有一個。只有 `rawValueText`（例如報告寫「<0.2」、或使用者沒有換算單位）時，畫面顯示原始寫法，但**不畫進趨勢圖、也不用於判讀**。
- 資料庫另有 `pet_id`，以 `(blood_test_id, pet_id)` 複合外鍵指向 `blood_tests`，保證結果一定屬於同一隻貓；RLS 直接用 `pet_id` 判斷。
- 第 2a 階段的表單只編輯 `value`；原始資料欄位的輸入在 2b、AI 辨識帶入在 2c（ADR-011）。

### 項目與標準單位

| 代碼   | 項目          | 標準單位 | 防手誤上限 | 備註       |
| :----- | :------------ | :------- | ---------: | :--------- |
| `BUN`  | 尿素氮        | mg/dL    |        300 | 既有       |
| `CREA` | 肌酸酐        | mg/dL    |         30 | 既有       |
| `SDMA` | SDMA          | µg/dL    |        100 | 既有       |
| `PHOS` | 血磷          | mg/dL    |         30 | 既有       |
| `HCT`  | 血球容積比    | %        |         70 | 既有       |
| `K`    | 鉀            | mmol/L   |         15 | 新增，暫定 |
| `TCA`  | 總鈣          | mg/dL    |         25 | 新增，暫定 |
| `ICA`  | 游離鈣（iCa） | mmol/L   |          5 | 新增，暫定 |
| `ALB`  | 白蛋白        | g/dL     |         10 | 新增，暫定 |
| `NA`   | 鈉            | mmol/L   |        250 | 新增，暫定 |
| `CL`   | 氯            | mmol/L   |        200 | 新增，暫定 |
| `TCO2` | 總二氧化碳    | mmol/L   |         80 | 新增，暫定 |
| `HCO3` | 碳酸氫根      | mmol/L   |         80 | 新增，暫定 |

- 上限只是防止手誤（例如多打一個 0），**不是臨床判讀用的範圍**。新增項目的上限是暫定值，待獸醫師確認（ADR-011 Consequences）。
- 下限一律「大於 0」：這些指標在活體上不可能為 0，0 幾乎一定是沒填或輸入錯誤。
- 上限在 Zod（`BLOOD_TEST_ANALYTE_SPECS`）與資料庫 CHECK（`blood_test_results_value_range`）各有一份，Postgres 無法引用 TypeScript 常數，調整時兩邊要一起改。
- 防手誤上限擋不住單位錯誤：例如總鈣填了 mmol/L 的 2.5，仍在 mg/dL 的範圍內。所以 `rawUnit` 與 `rawValueText` 要一併保存，供日後核對。

## 單位

程式不做單位換算（ADR-010、ADR-011 決策 3）。報告單位和標準單位不同時，使用者自行換算後填入 `value`；原始數值與單位照樣保存在 `rawValueText`、`rawUnit`。

## 核對狀態

- 表單中有 AI 辨識填入、且使用者沒有改過的數值時，儲存前必須勾選「我已對照報告核對所有數值」。表單會擋，Server Action 也會再檢查一次（`isMissingReportConfirmation()`），結果中有 `AI_EXTRACTED` 卻沒有確認就拒絕儲存。
- 每次儲存都記錄 `verified_at`、`verified_by`。完全手動輸入的檢驗視為輸入當下已核對。
- 整份確認無法證明使用者看過每一格（使用者決定，2026-11-27）；每筆結果仍保留 `source`，哪些數值來自 AI 都查得到。
- **這是提醒使用者核對的設計，不是安全機制**：`source` 由表單決定、送到伺服器，直接呼叫 Server Action 的人可以把 AI 數值標成 `MANUAL` 來略過確認。資料的權限仍由 RLS 把關，不受影響。

### 編輯時如何保留原本的結果

表單欄位轉成結果的規則（`toBloodTestResults()`）：

| 情況                       | 結果                                                                                                                                |
| :------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| 數值沒改                   | 原樣沿用原本的結果，包含 `source` 與原始資料                                                                                        |
| 數值改過，原本有數值       | 視為手動輸入（`MANUAL`）。參考區間、原始單位、儀器、檢驗時間保留；`rawValueText` 清掉，因為改數值多半代表原本抄錯，原始寫法也不可信 |
| 數值改過，原本只有原始寫法 | 視為手動輸入，保留 `rawValueText`：使用者是在補上換算後的數值                                                                       |
| 欄位空白，原本只有原始寫法 | 原樣保留。表單上沒有欄位顯示這類結果，不能因為編輯其他欄位就被刪掉                                                                  |
| 欄位空白，原本有數值       | 使用者清空了這一項，刪除（未測）                                                                                                    |
| 表單上沒有的項目           | 原樣保留                                                                                                                            |

## 讀寫

- **讀取**：`blood_tests` 連同 `blood_test_results` 一起查出（PostgREST 內嵌），結果依項目表的順序排列。讀取用 `StoredBloodTestSchema`，不檢查「至少一個項目」，避免單筆異常資料讓整個紀錄頁打不開。
- **寫入**：一律透過 `save_blood_test()` 資料庫函式，檢驗與所有結果在同一個交易內寫入，任何一筆結果不合法整次都不存。項目結果一律整批取代。函式細節見 [../04-architecture/backend.md](../04-architecture/backend.md#血檢資料結構adr-011)。
- **刪除**：刪除 `blood_tests`，結果透過外鍵 `on delete cascade` 一起刪除。
- 編輯不能更改 `petId`（不能把紀錄搬到另一隻貓）。

## 舊欄位（過渡期）

`blood_tests` 的 `bun`、`creatinine`、`sdma`、`phosphorus`、`hct` 保留一個版本，新程式不再讀取：

- `save_blood_test()` 同時寫入舊欄位（雙寫），新程式出問題時可以退回舊程式。沒驗的項目在舊欄位為 null，所以 `bun`、`creatinine`、`phosphorus` 已改為可空。
- 新版上線前的舊程式只會寫舊欄位，由 trigger `sync_legacy_blood_test_results` 同步到 `blood_test_results`。舊欄位是 null 時只刪除有數值的結果，只有原始寫法的結果保留（`20261130010000_keep_raw_only_results_in_legacy_sync.sql`）：這類結果在舊欄位本來就是 null，舊程式編輯同一筆時不能把它刪掉。
- 既有資料由 migration 轉換：每個大於 0 的舊欄位轉成一筆 `source = MANUAL` 的結果，`verified_at` 設為建立時間。migration 最後會比對筆數與數值，不一致時整個中止。
- 確認沒問題後，再用另一個 migration 刪除舊欄位、雙寫與 trigger。

## Business Rules

- 判讀一律「每個項目各自取最新的一筆」（`findLatestResult()`），並顯示那一筆的檢驗日期：最近一次回診可能沒有驗某個項目，不能假設最新一次檢驗包含所有項目（ADR-011 決策 5）。
- 「最新」先依 `testDate`、同一天再依 `createdAt` 判斷，以後建立的那筆為準（`compareBloodTestsChronologically()`；讀取時資料庫也用同樣的雙排序鍵）。
- 血磷是否在控制目標內由 [Phosphorus Status](../03-domain-logic/phosphorus.md) 依 `CatProfile.irisStage` 計算，非本 schema 自帶邏輯。

## 歷史

- **v1.0**：固定 5 個欄位，BUN、肌酸酐、血磷必填，只存數值。
- **v1.2**：數值改為必須大於 0（`20261030000000_require_positive_blood_test_values.sql`）。v1.2 前表單預設 0，沒填就送出會存成 0，被判讀成「血磷正常」。
- **ADR-011 第 2 階段**：改為一次檢驗 + 多筆項目結果，所有項目都可以不填，至少要有一個。

## Related Domain Logic

- [Phosphorus Status](../03-domain-logic/phosphorus.md)
- [Stage Review Hint](../03-domain-logic/stage-hint.md)

## Related Reference

- [IRIS Reference](../99-reference/iris.md)
