# UrineTest

Status: Implemented
Introduced: 未定（隨 `feat/ai-features` 發版時補上版本號）
Implementation: `lib/schemas.ts`（`UrineTestFieldsSchema`、`UrineTestSchema`、`UrineTestWriteSchema`）、`lib/data/urine-tests.ts`（讀寫）、`lib/urine-test.ts`（顯示文字）、`app/(dashboard)/records/urine-tests/`（表單、Server Action）、`supabase/migrations/20261203000000_add_urine_tests.sql`
Tests: `lib/urine-test.test.ts`、`app/(dashboard)/records/urine-tests/actions.test.ts`、`app/(dashboard)/records/records-client.test.ts`
決策：[ADR-011](../05-decisions/ADR-011-kidney-monitoring-data-model.md) 決策 7、第 3b 步

## Purpose

記錄貓咪的尿檢結果（尿比重 USG、尿蛋白／肌酸酐比 UPC），作為 IRIS 蛋白尿子分期（第 3c 步）的依據。一筆紀錄是一次回診的尿檢。

## Fields

| Field             | Type       | Required | Description                                                                                             |
| :---------------- | :--------- | :------- | :------------------------------------------------------------------------------------------------------ |
| id                | UUID       | No       | Record ID                                                                                               |
| petId             | UUID       | Yes      | Cat profile ID，由伺服器依登入者的貓決定，不接受 client 傳入                                            |
| testDate          | YYYY-MM-DD | Yes      | 檢驗日期                                                                                                |
| hospitalName      | string     | No       | 醫院或檢驗單位                                                                                          |
| usg               | number     | No\*     | 尿比重，例如 1.020                                                                                      |
| upc               | number     | No\*     | 尿蛋白／肌酸酐比，例如 0.15。報告寫「<0.1」時填 0.1，並在備註註明                                       |
| sampleMethod      | enum       | No       | `CYSTOCENTESIS`（膀胱穿刺）\| `FREE_CATCH`（自然排尿）\| `CATHETER`（導尿）\| `UNKNOWN`，預設 `UNKNOWN` |
| inflammationSigns | enum       | No       | 有沒有泌尿道發炎或出血跡象：`NONE` \| `PRESENT` \| `UNKNOWN`，預設 `UNKNOWN`                            |
| isTreating        | boolean    | No       | 目前是否正在使用降蛋白尿藥物（IRIS 的「treating」），預設 false                                         |
| notes             | string     | No       | 備註，例如尿沉渣的結果                                                                                  |
| createdAt         | datetime   | No       | 建立時間                                                                                                |

\* `usg` 與 `upc` 至少要有一項。資料表 `urine_tests` 的欄位名稱為 snake_case（`test_date`、`sample_method`、`inflammation_signs`…），其餘對應相同。

## Validation

Zod 與資料庫 check 各有一份，調整時兩邊要一起改：

- `usg`：1.000–1.100，最多到小數第 3 位（資料庫 `numeric(4, 3)`）。
- `upc`：0–30，最多到小數第 2 位（資料庫 `numeric(5, 2)`）。
- 兩個範圍都**只擋打錯字，不是判讀門檻**（暫定，待獸醫確認）。
- `usg` 與 `upc` 都空白時，錯誤掛在尿比重欄位：「請至少填寫尿比重或 UPC 其中一項」。
- `testDate`：實際存在的日期，且不能晚於今天。表單用裝置的今天檢查；伺服器（Vercel 為 UTC）放寬到「UTC 的明天」，涵蓋所有時區。伺服器擋下時回傳「檢驗日期不能晚於今天，請確認手機或電腦的日期是否正確」。
- 「不能晚於今天」只在寫入時檢查（`UrineTestWriteSchema`）；讀取用的 `UrineTestSchema` 只檢查形狀，一筆異常資料不會讓紀錄頁讀取失敗（同血壓）。
- `hospitalName` 最多 30 字、`notes` 最多 200 字，空白存成 null。

## Business Rules

- **記日期加醫院，不記時間**：尿檢通常是回診時做，一天內的時間點不影響判讀（使用者決定，2026-12-02）。
- **只存數字**：「<0.1」這類結果填 0.1 並在備註註明；0.1 與 <0.1 都屬於無蛋白尿（< 0.2），不影響子分期（使用者決定，2026-12-02）。
- **發炎或出血用欄位記錄**：IRIS 要求 UPC 的前提是沒有泌尿道發炎或出血。第 3c 步據此提醒「這次 UPC 可能受發炎或出血影響」（使用者決定，2026-12-02）。
- **權限**：飼主與 accepted caregiver 都能新增、編輯、刪除（RLS 用 `owns_cat_profile` / `is_accepted_caregiver`，與血檢、血壓相同）。編輯與刪除在 RLS 擋下時回傳 0 筆，資料層會回報「找不到這筆尿檢紀錄」。
- **刪除貓咪時**，尿檢紀錄一併刪除（`on delete cascade`）。
- **判讀在第 3c 步**：只採計有 `upc` 的紀錄，`inflammation_signs = PRESENT` 時加警示，規則見 [iris-substage.md](../03-domain-logic/iris-substage.md)。

## Related Documents

- 需求：[../01-requirements/urine-test.md](../01-requirements/urine-test.md)
- IRIS 子分期門檻：[../99-reference/iris.md](../99-reference/iris.md#substaging子分期貓)
- 架構：[../04-architecture/backend.md](../04-architecture/backend.md)
