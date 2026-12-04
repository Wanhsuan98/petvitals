# Prescription

Status: Implemented
Introduced: 未定（隨 `feat/medications` 發版時補上版本號）
Implementation: `lib/schemas.ts`（`PrescriptionFieldsSchema`、`PrescriptionSchema`、`PrescriptionWriteSchema`）、`lib/data/prescriptions.ts`（讀寫）、`lib/prescriptions.ts`（狀態、排序、顯示文字）、`app/(dashboard)/settings/prescriptions/`（清單、表單、Server Action）、`supabase/migrations/20261204000000_add_prescriptions.sql`
Tests: `lib/prescriptions.test.ts`、`app/(dashboard)/settings/prescriptions/actions.test.ts`、`app/(dashboard)/settings/prescriptions/prescription-list.test.ts`、`app/(export)/report/[petId]/report-view.test.ts`
決策：[ADR-015](../05-decisions/ADR-015-prescriptions-and-settings-groups.md)

## Purpose

記錄獸醫師開的藥物、處方飼料與其他照護指示，讓首頁與回診報告列出「目前用藥與飲食」，之後的 AI 照護摘要也能參考。一筆是一個項目（例如「降磷劑」），不是一次給藥。

## Fields

| Field     | Type       | Required | Description                                                                         |
| :-------- | :--------- | :------- | :---------------------------------------------------------------------------------- |
| id        | UUID       | No       | Record ID                                                                           |
| petId     | UUID       | Yes      | Cat profile ID，由伺服器依登入者的貓決定，不接受 client 傳入                        |
| name      | string     | Yes      | 名稱，例如「降磷劑」「腎臟處方飼料」                                                |
| kind      | enum       | No       | `MEDICATION`（藥物）\| `PRESCRIPTION_DIET`（處方飼料）\| `OTHER`，預設 `MEDICATION` |
| dosage    | string     | No       | 劑量與頻率，照獸醫師的指示原文記錄，例如「1/4 顆，每天 2 次」                       |
| startDate | YYYY-MM-DD | No       | 開始日期                                                                            |
| endDate   | YYYY-MM-DD | No       | 停用日期；有填且早於今天就是「已停用」                                              |
| notes     | string     | No       | 備註                                                                                |
| createdAt | datetime   | No       | 建立時間                                                                            |

資料表 `prescriptions` 的欄位名稱為 snake_case（`start_date`、`end_date`…），其餘對應相同。

## Validation

Zod 與資料庫 check 各有一份，調整時兩邊要一起改：

- `name`：去掉前後空白後 1–40 字。
- `dosage` 最多 60 字、`notes` 最多 200 字，空白存成 null。
- `startDate`、`endDate`：實際存在的日期，**可以是未來**（預定開始、預定停藥）。
- 兩個日期都有填時，停用日期不能早於開始日期，可以是同一天。錯誤掛在停用日期欄位：「停用日期不能早於開始日期」。

## Business Rules

- **只記錄、不判斷**：`dosage` 是自由文字，App 不解析、不檢查劑量，也不提醒交互作用。畫面與報告註明「依獸醫師指示，以病歷為準」。
- **停藥填停用日期，不刪除**：停用的項目保留在清單的「已停用」裡，回診時看得到用藥歷史。刪除只用在記錯的項目。
- **狀態**依裝置本地日期判斷，規則見 [prescription-status.md](../03-domain-logic/prescription-status.md)。
- **權限**：飼主與 accepted caregiver 都能新增、編輯、刪除（RLS 用 `owns_cat_profile` / `is_accepted_caregiver`，與血檢、血壓、尿檢相同，ADR-007）。編輯與刪除在 RLS 擋下時回傳 0 筆，資料層會回報「找不到這個項目」。
- **刪除貓咪時**，清單一併刪除（`on delete cascade`）。
- **和貓咪資料的「醫囑單次輸液量、每日次數」分開**：那兩個數字用來計算每日進度，維持在貓咪資料裡；這份清單只記錄，不影響任何計算。

## Related Documents

- 需求：[../01-requirements/prescription.md](../01-requirements/prescription.md)
- 回診報告：[../01-requirements/report.md](../01-requirements/report.md)
- 架構：[../04-architecture/backend.md](../04-architecture/backend.md)
