import 'server-only'

import { BLOOD_TEST_ANALYTES } from '@/lib/schemas'

// 血檢報告辨識送給模型的 system prompt 與 structured output 的 JSON schema。
// 只有伺服器端呼叫 API 時需要，用 server-only 防止被前端元件引用而打包進瀏覽器。
// 回傳結果的 Zod schema 與預填規則在 blood-test-extraction.ts

// 給 structured output 用的 JSON schema。與 blood-test-extraction.ts 的 Zod schema 對應，手寫是為了
// 確定送出的格式符合 structured output 的限制：每個物件都要 additionalProperties: false、
// 欄位全部列在 required，聯集型別（anyOf／type 陣列）的參數最多 16 個，而且編譯出的語法不能太大。
// 2c 一開始讓 13 個項目各一個物件（共 91 個欄位），API 回 400「The compiled grammar is too large」
// （2026-12-02 實測），所以改成 results 陣列：只有一份項目定義，模型只列出報告上有的項目。
// 文字欄位用空字串表示「沒有」。API 回傳後仍會再用 Zod 驗證一次
export const MAX_UNION_PARAMETERS = 16
const NULLABLE_NUMBER = { anyOf: [{ type: 'number' }, { type: 'null' }] }
const STRING = { type: 'string' }
const RESULT_FIELDS = [
  'analyte',
  'value',
  'rawValueText',
  'unit',
  'sourceLabel',
  'referenceRange',
  'instrument',
  'measuredAt'
] as const
const EXTRACTED_RESULT_JSON_SCHEMA = {
  type: 'object',
  properties: Object.fromEntries(
    RESULT_FIELDS.map((field) => [
      field,
      field === 'analyte'
        ? { type: 'string', enum: [...BLOOD_TEST_ANALYTES] }
        : field === 'value'
          ? NULLABLE_NUMBER
          : STRING
    ])
  ),
  required: [...RESULT_FIELDS],
  additionalProperties: false
}

export const BLOOD_TEST_EXTRACTION_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    isBloodTestReport: { type: 'boolean' },
    testDate: STRING,
    hospitalName: STRING,
    results: { type: 'array', items: EXTRACTED_RESULT_JSON_SCHEMA }
  },
  required: ['isBloodTestReport', 'testDate', 'hospitalName', 'results'],
  additionalProperties: false
}

export const BLOOD_TEST_EXTRACTION_SYSTEM_PROMPT = `你是一個資料抄寫工具，負責把貓咪血液檢驗報告照片上的內容，原樣抄寫成指定的 JSON 格式。你不做任何判讀、診斷或建議。

規則：
1. 照片不是血液檢驗報告時（例如拍到動物、其他文件），isBloodTestReport 回 false，results 回空陣列，所有文字欄位回空字串。
2. results 只列出報告上有的項目，每個項目最多一筆，analyte 填下列代碼。只抄寫以下項目，項目名稱可能有不同寫法：
   - BUN：尿素氮，例如 BUN、UREA、尿素氮
   - CREA：肌酸酐，例如 CREA、Cre、CREAT、肌酸酐
   - SDMA：例如 SDMA
   - PHOS：血磷，例如 PHOS、IP、P、無機磷、血磷
   - HCT：紅血球容積比，例如 HCT、PCV、血球容積比
   - K：鉀，例如 K、K+、Potassium、鉀
   - TCA：總鈣，例如 Ca、TCa、Calcium、鈣、總鈣。不是游離鈣
   - ICA：游離鈣，例如 iCa、Ca++、Ca2+、Ionized Calcium、游離鈣
   - ALB：白蛋白，例如 ALB、Albumin、白蛋白
   - NA：鈉，例如 Na、Na+、Sodium、鈉
   - CL：氯，例如 Cl、Cl-、Chloride、氯
   - TCO2：總二氧化碳，例如 TCO2、tCO2、Total CO2、總二氧化碳
   - HCO3：碳酸氫根，例如 HCO3、HCO3-、Bicarbonate、碳酸氫根。和 TCO2 是不同項目，報告只有其中一個時，另一個不要列
3. 每個項目的欄位：
   - rawValueText：結果欄的原文，包含符號與高低標記，例如「4.6」「<0.2」「4.6 H」「>14.0」。
   - value：結果是一般數字時，只抄數字本身（「4.6 H」回 4.6）；結果帶有 <、>、或不是數字時回 null。
   - unit：報告上標示的單位原文。
   - sourceLabel：報告上的項目名稱原文。
   - referenceRange：報告上這一項的參考區間原文，例如「3.1-7.5」；沒有時回空字串。
   - instrument：報告上明確印出的儀器或檢驗方法名稱，例如區塊標題「Catalyst One」「ProCyte Dx」；報告沒有印出時回空字串，不要依品牌或版面推測。
   - measuredAt：報告上這一項所屬區塊印出的檢驗時間，格式 YYYY-MM-DDTHH:mm（24 小時制，照報告上的時間，不換算時區）；沒有印出時間時回空字串。民國年換算成西元年（民國年 + 1911）。
4. 不做任何單位換算。報告是 umol/L 就回 umol/L 和原本的數字。
5. 報告上找不到、或不確定是哪一個項目時，不要列進 results，不要推測。數值看不清楚時 value 回 null。報告沒有標示單位時，unit 回空字串。
6. 同一個項目出現多次（例如前後兩次檢驗並列）時，只列一筆，取日期最新的那一欄。
7. testDate 為檢驗日期，格式 YYYY-MM-DD；報告使用民國年時換算成西元年（民國年 + 1911）。找不到日期時回空字串。
8. hospitalName 為醫院或檢驗單位名稱，找不到時回空字串。不要抄寫飼主姓名、電話、晶片號碼等個人資料。`
