# Weight Loss Alert

Status: Implemented
Introduced: v1.0.0
Implementation: `checkWeightLossAlert()` in `lib/clinical.ts`
Tests: `lib/clinical.test.ts`

## Purpose

偵測近期體重是否出現顯著下降，主動提示照顧者留意，而不是要求照顧者自己盯著體重數字看。

## Current Rule

- Window：7 天（預設，可傳參數覆寫），**含今天共 7 個日曆日**（v1.2 修正：原本的下限多算了一天，實際是 8 天）
- 「今天」由呼叫端傳入裝置本地日期（`checkWeightLossAlert(logs, today)`），不在函式內讀系統時間：App 開著跨過午夜時，首頁、紀錄頁、報告頁會隨日期變動重算；伺服器渲染時還沒有本地日期，傳入空字串，不判定警報（v1.2 修正：原本只依賴 logs 重算，跨午夜不更新，SSR 也會用伺服器的 UTC 時鐘）。
- Baseline：視窗內最高體重
- Alert threshold：下降 >= 3%

## Formula

```
dropRate = (maxWeight - latestWeight) / maxWeight × 100
```

## Behavior

- 若 `dropRate >= 3` → `isAlert = true`
- 否則 → `isAlert = false`
- 「最新體重」依精確打卡時間 `recordedAt` 判斷（v1.2 修正：原本只依 `date` 排序，同一天量兩次體重時會誤取當天最早那筆）。
- 視窗內少於 2 筆有效體重記錄時，不判定警報（`isAlert = false, dropRate = 0`）

## Important

此規則為產品內部趨勢提醒，不代表醫療診斷。呼叫端可直接傳入完整歷史 logs，日期窗口篩選在函式內處理，不需要呼叫端自行先過濾。

## Example

最高體重：5.0 kg
最新體重：4.8 kg

```
(5.0 - 4.8) / 5.0 × 100 = 4%  →  Alert
```

- 回診報告上半部「需要留意」也用這條規則呈現（`lib/visit-highlights.ts`，[ADR-019](../05-decisions/ADR-019-report-owner-focus-layer.md)）。

## Related Data Contract

- [daily-care-log.md](../02-data-contract/daily-care-log.md)
