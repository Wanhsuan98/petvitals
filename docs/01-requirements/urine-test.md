# 尿檢紀錄 (Urine Test)

Status: Implemented
Introduced: 未定（隨 `feat/ai-features` 發版時補上版本號）

## Purpose

讓照顧者記錄回診時的尿比重（USG）與尿蛋白／肌酸酐比（UPC），之後作為 IRIS 蛋白尿子分期的依據（ADR-011 決策 7，第 3b 步）。

## Behavior

### 尿檢詳細頁與摘要卡片（ADR-012）

- 摘要頁（`/records`）的「尿檢」卡片顯示最新的 USG／UPC、日期、次數與「治療中」，點進詳細頁 `/records/urine-tests`，右上角有「新增尿檢」。
- 跟著詳細頁的時間篩選，由新到舊列出期間內的紀錄。每筆顯示：
  - 檢驗日期、結果（例如「USG 1.020・UPC 0.15」，USG 固定顯示 3 位小數），正在用降蛋白尿藥物時加上「治療中」標籤，有填醫院時顯示醫院。
  - 一行補充說明：採樣方式、有沒有發炎或出血（「不確定」都不顯示），以及備註。例如「膀胱穿刺・有發炎或出血跡象・沉渣有紅血球」。
  - 整列可點，進入編輯頁；刪除在編輯頁底部，刪除後回到詳細頁。
- 還沒有任何紀錄時顯示「尚無尿檢紀錄。回診驗了尿比重（USG）或 UPC 後，可以記在這裡。」；期間內沒有紀錄時顯示「這段期間沒有尿檢紀錄。」，篩選不是「全部」時多一個「查看全部紀錄」按鈕。
- 詳細頁最上方是「IRIS 蛋白尿子分期參考」：最近一次 UPC 落在哪個區間、次數與間隔，以及 IRIS 的取樣建議；有發炎或出血跡象時另外加警示（第 3c 步，規則見 [iris-substage.md](../03-domain-logic/iris-substage.md)）。
- UPC 趨勢圖的背景是 IRIS 蛋白尿子分期色帶，有發炎或出血跡象的那次畫成三角形。USG 不畫圖，它不是子分期的依據。
- 紀錄摘要頁的尿檢卡片顯示最近一次 UPC 的區間標籤。

### 新增與編輯（`/records/urine-tests/new`、`/records/urine-tests/[id]/edit`）

- 欄位：檢驗日期、醫院（選填）、尿比重 USG、UPC、採樣方式（膀胱穿刺／自然排尿／導尿／不確定）、發炎或出血（沒有／有跡象／不確定）、「目前正在使用降蛋白尿藥物」勾選框、備註（選填）。
- 檢驗日期：新增時預設為裝置的今天，編輯時為原本的日期。
- 尿比重與 UPC 上方說明「尿比重與 UPC 至少填一項，沒驗的留白」；UPC 下方說明「報告寫『<0.1』時填 0.1，並在備註註明」。
- 發炎或出血下方說明「例如尿沉渣有紅血球、白血球或細菌。有發炎或出血時，UPC 可能偏高，判讀蛋白尿前需要先排除」。
- 「目前正在使用降蛋白尿藥物」下方說明「例如 benazepril、telmisartan；依獸醫師告知勾選，清單上會加註『治療中』」。
- 返回與儲存後都回到尿檢詳細頁原本的時間篩選。驗證規則見 [../02-data-contract/urine-test.md](../02-data-contract/urine-test.md)。

### 權限

飼主與 accepted caregiver 都能新增、編輯、刪除，與血檢、血壓相同。伺服器端由 RLS 把關，新增時的貓由伺服器依登入者決定。編輯網址帶到不是目前這隻貓的紀錄時顯示找不到頁面。

## Related Documents

- 資料契約：[../02-data-contract/urine-test.md](../02-data-contract/urine-test.md)
- 決策：[../05-decisions/ADR-011-kidney-monitoring-data-model.md](../05-decisions/ADR-011-kidney-monitoring-data-model.md)
- 參考標準：[../99-reference/iris.md](../99-reference/iris.md#substaging子分期貓)
