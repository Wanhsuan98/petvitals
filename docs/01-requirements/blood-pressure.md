# 血壓紀錄 (Blood Pressure)

Status: Implemented
Introduced: 未定（隨 `feat/ai-features` 發版時補上版本號）

## Purpose

讓照顧者記錄每次回診或在家量到的血壓，之後作為 IRIS 血壓子分期的依據（ADR-011 決策 7，第 3a 步）。

## Behavior

### 血壓詳細頁與摘要卡片（ADR-012）

- 摘要頁（`/records`）的「血壓」卡片顯示最新收縮壓、日期、量測次數與「治療中」，點進詳細頁 `/records/blood-pressure`。
- 詳細頁右上角有「新增血壓」，上方是收縮壓趨勢圖。
- 跟著詳細頁的時間篩選，由新到舊列出期間內的紀錄。每筆顯示：
  - 測量日期與時間、收縮壓（例如「152 mmHg」），正在用降血壓藥物時加上「治療中」標籤。
  - 一行補充說明：平均次數（2 次以上才顯示）、測量方式（不確定時不顯示）、在醫院或在家量，以及備註。例如「平均 5 次・都卜勒・在醫院量・有點緊張」。
  - 整列可點，進入編輯頁；刪除在編輯頁底部，刪除後回到詳細頁。
- 還沒有任何紀錄時顯示「尚無血壓紀錄。獸醫幫貓量完血壓後，可以把收縮壓記在這裡。」；期間內沒有紀錄時顯示「這段期間沒有血壓紀錄。」，篩選不是「全部」時多一個「查看全部紀錄」按鈕（和血檢清單相同）。
- 紀錄頁（`/records`）的標題從「血檢紀錄」改為「健康紀錄」（2026-12-02）。
- 第 3a 步不顯示子分期區間；收縮壓趨勢圖在 ADR-012 改版時加入（見 [ADR-011](../05-decisions/ADR-011-kidney-monitoring-data-model.md)）。

### 新增與編輯（`/records/blood-pressure/new`、`/records/blood-pressure/[id]/edit`）

- 欄位：測量時間、收縮壓、量了幾次（選填）、測量方式（都卜勒／示波法／不確定）、在哪裡量（在醫院／在家）、「目前正在使用降血壓藥物」勾選框、備註（選填）。
- 測量時間：新增時預設為現在，編輯時為原本的時間，都以裝置本地時間顯示。
- 收縮壓下方說明「量了好幾次時，填獸醫算好的平均值（四捨五入到整數）」。
- 「目前正在使用降血壓藥物」下方說明「依獸醫師告知勾選；清單上會加註『治療中』」。
- 返回與儲存後都回到血壓詳細頁原本的時間篩選。
- 驗證規則見 [../02-data-contract/blood-pressure.md](../02-data-contract/blood-pressure.md)。

### 權限

飼主與 accepted caregiver 都能新增、編輯、刪除，與血檢相同。伺服器端由 RLS 把關，新增時的貓由伺服器依登入者決定。編輯網址帶到不是目前這隻貓的紀錄時顯示找不到頁面。

## Related Documents

- 資料契約：[../02-data-contract/blood-pressure.md](../02-data-contract/blood-pressure.md)
- 決策：[../05-decisions/ADR-011-kidney-monitoring-data-model.md](../05-decisions/ADR-011-kidney-monitoring-data-model.md)
- 參考標準：[../99-reference/iris.md](../99-reference/iris.md#substaging子分期貓)
