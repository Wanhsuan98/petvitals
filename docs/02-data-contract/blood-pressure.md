# BloodPressureReading

Status: Implemented
Introduced: 未定（隨 `feat/ai-features` 發版時補上版本號）
Implementation: `lib/schemas.ts`（`BloodPressureReadingSchema`、`BloodPressureWriteSchema`）、`lib/data/blood-pressure.ts`（讀寫）、`lib/blood-pressure.ts`（顯示文字）、`app/(dashboard)/records/blood-pressure/`（表單、Server Action）、`supabase/migrations/20261202000000_add_blood_pressure_readings.sql`
Tests: `lib/blood-pressure.test.ts`、`app/(dashboard)/records/blood-pressure/actions.test.ts`、`app/(dashboard)/records/records-client.test.ts`
決策：[ADR-011](../05-decisions/ADR-011-kidney-monitoring-data-model.md) 決策 7、第 3a 步

## Purpose

記錄貓咪的血壓（收縮壓），作為 IRIS 血壓子分期（第 3c 步）的依據。一筆紀錄是一次量測：獸醫通常會連續量 5 到 7 次、去掉第一次再取平均，所以記平均值與次數，和病歷的寫法一致。

## Fields

| Field        | Type     | Required | Description                                                                 |
| :----------- | :------- | :------- | :-------------------------------------------------------------------------- |
| id           | UUID     | No       | Record ID                                                                   |
| petId        | UUID     | Yes      | Cat profile ID，由伺服器依登入者的貓決定，不接受 client 傳入                |
| measuredAt   | datetime | Yes      | 測量時間（ISO）。表單以裝置本地時間輸入，送出時轉成 ISO                     |
| systolicMmHg | integer  | Yes      | 收縮壓（mmHg）。量了多次時填平均值，四捨五入到整數                          |
| readingCount | integer  | No       | 平均了幾次讀數；不知道時留空                                                |
| method       | enum     | No       | `DOPPLER`（都卜勒）\| `OSCILLOMETRIC`（示波法）\| `UNKNOWN`，預設 `UNKNOWN` |
| setting      | enum     | No       | `CLINIC`（在醫院量）\| `HOME`（在家量），預設 `CLINIC`                      |
| isTreating   | boolean  | No       | 目前是否正在使用降血壓藥物（IRIS 的「treating」），預設 false               |
| notes        | string   | No       | 備註，例如「量測時很緊張」                                                  |
| createdAt    | datetime | No       | 建立時間                                                                    |

資料表 `blood_pressure_readings` 的欄位名稱為 snake_case（`systolic_mmhg`、`reading_count`、`is_treating`…），其餘對應相同。

## Validation

Zod 與資料庫 check 各有一份，調整時兩邊要一起改：

- `systolicMmHg`：50–350 的整數。**只擋打錯字，不是判讀門檻**（暫定，待獸醫確認）；小數顯示「請四捨五入到整數」。
- `readingCount`：1–20 的整數。
- `measuredAt`：不能晚於現在（容許 10 分鐘的時鐘誤差，避免「剛剛量的」被擋下）。這條只在寫入時檢查（`BloodPressureWriteSchema`）；讀取用的 `BloodPressureReadingSchema` 只檢查形狀，資料庫裡一筆異常資料不會讓紀錄頁讀取失敗（和血檢的 `StoredBloodTestSchema` 做法相同）。伺服器擋下時回傳「測量時間不能晚於現在，請確認手機或電腦的時間是否正確」，裝置時鐘比伺服器快很多時使用者看得出原因。
- `notes`：最多 200 字，空白存成 null。

## Business Rules

- **只記收縮壓**：IRIS 子分期只看收縮壓，貓最常用的都卜勒也量不準舒張壓（使用者決定，2026-12-02）。之後需要再加欄位，不影響既有資料。
- **權限**：飼主與 accepted caregiver 都能新增、編輯、刪除（RLS 用 `owns_cat_profile` / `is_accepted_caregiver`，與血檢相同）。編輯與刪除在 RLS 擋下時回傳 0 筆，資料層會回報「找不到這筆血壓紀錄」，不會假裝成功。
- **刪除貓咪時**，血壓紀錄一併刪除（`on delete cascade`）。
- **時間顯示**：清單依裝置本地時間顯示日期與時間；伺服器渲染時（還不知道裝置時區）改用台北日期，避免深夜的紀錄落在不同日期、造成 hydration 不一致。
- **判讀在第 3c 步**：子分期參考只採計 `setting = CLINIC` 的紀錄，規則見 [iris-substage.md](../03-domain-logic/iris-substage.md)。

## Related Documents

- 需求：[../01-requirements/blood-pressure.md](../01-requirements/blood-pressure.md)
- IRIS 子分期門檻：[../99-reference/iris.md](../99-reference/iris.md#substaging子分期貓)
- 架構：[../04-architecture/backend.md](../04-architecture/backend.md)
