// 跟 app/globals.css 的 --primary 保持一致（Sleek 設計定案的鼠尾草綠）
export const BRAND_COLOR = '#557a63'

// AI 結果區塊正下方的提示文字（ADR-010、docs/99-reference/medical-disclaimer.md）。
// 「AI for Pets 創新徵件計畫」注意事項「使用者提示與專業諮詢」段落指定的文字，逐字照抄（2026-12-02 使用者提供），
// 不要改寫：比賽規定要使用指定文字，並和 AI 結果放在同一個畫面
export const AI_HEALTH_NOTICE =
  '本作品提供之資訊僅供輔助參考，不能取代獸醫師之診斷、治療或專業建議。貓犬之健康與營養需求可能因個體狀況而異，如有健康疑慮或需要調整飲食與照護方式，請諮詢合格獸醫師。'

// 照片送出前的告知文字。保存期間依 Anthropic 官方說明，不能寫得比官方更絕對（見 ADR-010 第 5 節）
export const AI_PHOTO_CONSENT_ITEMS = [
  '照片會送到境外的 AI 服務（Anthropic）辨識。一般情況下 30 天內刪除（違反服務使用政策等特殊情況可能保存更久），不用於訓練模型。',
  'PetVitals 不保存照片，上傳前也會移除照片內的位置等拍攝資訊（EXIF）。',
  '建議先裁掉報告上的飼主姓名、電話、晶片號碼等個人資料。'
] as const

// 回診前照護摘要送出前的告知文字（ADR-010 第 3、5 節，ADR-018）。保存期間同上，不能寫得比官方更絕對
export const AI_SUMMARY_CONSENT_ITEMS = [
  '送出的是去識別化的數值與日期，不含貓名、飼主資訊、醫院名稱與備註；用藥只送類型、日期與代號，不送名稱與劑量。',
  '資料會送到境外的 AI 服務（Anthropic）處理。一般情況下 30 天內刪除（違反服務使用政策等特殊情況可能保存更久），不用於訓練模型。',
  '產生的摘要會保存在 PetVitals，這隻貓的飼主與協作者都看得到；重新產生會覆蓋上一份。'
] as const

// 回診報告上「AI 回診前整理」區塊的錨點，首頁的入口連結直接跳到這裡（ADR-018）
export const CARE_SUMMARY_ANCHOR = 'ai-summary'
