import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'

import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { findResult, formatResultValue, getResultValue } from '@/lib/blood-test-results'
import {
  evaluatePhosphorusStatus,
  isPhosphorusOutOfTarget,
  PHOSPHORUS_STATUS_LABELS
} from '@/lib/clinical'
import { getBloodTest } from '@/lib/data/blood-tests'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { BLOOD_TEST_ANALYTE_SPECS, type BloodTest, type BloodTestAnalyte } from '@/lib/schemas'

import { BLOOD_TEST_FORM_GROUPS } from '../blood-test-form-results'
import { parseReportContext, reportBackHref, toReportQuery } from '../report-origin'
import { DeleteReportButton } from './delete-report-button'

// 報告上的原始資料，一行摘要：檢驗室參考區間、儀器、報告上的寫法與單位（和數值不同時才列）
function describeResultDetails(test: BloodTest, analyte: BloodTestAnalyte): string {
  const result = findResult(test, analyte)
  if (!result) return ''
  const spec = BLOOD_TEST_ANALYTE_SPECS[analyte]
  const raw = [result.rawValueText, result.rawUnit].filter(Boolean).join(' ')
  const isRawDifferent =
    result.value !== undefined &&
    raw !== '' &&
    raw !== `${result.value} ${spec.unit}` &&
    raw !== String(result.value)
  return [
    isRawDifferent ? `報告上為 ${raw}` : undefined,
    result.referenceRangeText ? `參考 ${result.referenceRangeText}` : undefined,
    result.instrument
  ]
    .filter(Boolean)
    .join('・')
}

// 血檢報告內頁（ADR-012）：完整 13 項中有驗的項目、血磷判讀、編輯與刪除
export default async function BloodTestReportPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string | string[]; range?: string | string[] }>
}) {
  const { id } = await params
  // 從腎指標或血磷詳細頁點進來時，返回與刪除後回到那一頁；否則回到血檢報告清單
  const context = parseReportContext(await searchParams)
  const backHref = reportBackHref(context)
  const { supabase, catProfile } = await requireCatProfile()
  if (!z.string().uuid().safeParse(id).success) notFound()

  const test = await getBloodTest(supabase, id)
  // RLS 已經擋掉別人的貓，這裡再比對一次是避免網址帶到「自己有權限但不是目前這隻貓」的紀錄
  if (!test || test.petId !== catProfile.id) notFound()

  const phosphorus = getResultValue(test, 'PHOS')
  const phosphorusStatus =
    phosphorus === undefined ? null : evaluatePhosphorusStatus(catProfile.irisStage, phosphorus)
  const groups = BLOOD_TEST_FORM_GROUPS.map((group) => ({
    title: group.title,
    analytes: group.analytes.filter((analyte) => findResult(test, analyte) !== undefined)
  })).filter((group) => group.analytes.length > 0)
  const hasAiValues = test.results.some((result) => result.source === 'AI_EXTRACTED')

  return (
    <div className="space-y-4">
      <PageHeader
        title="血檢報告"
        backHref={backHref}
        action={
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={`/records/${id}/edit${toReportQuery(context)}`}>編輯</Link>}
          />
        }
      />

      <div className="space-y-1">
        <p className="text-lg font-semibold">{test.testDate}</p>
        {test.hospitalName && <p className="text-sm text-muted-foreground">{test.hospitalName}</p>}
      </div>

      {phosphorusStatus && (
        <div className="space-y-1.5">
          <Badge
            variant={
              isPhosphorusOutOfTarget(phosphorusStatus.status)
                ? 'destructive'
                : phosphorusStatus.status === 'INVALID'
                  ? 'outline'
                  : 'secondary'
            }
          >
            {`血磷${PHOSPHORUS_STATUS_LABELS[phosphorusStatus.status]}`}
          </Badge>
          <p className="text-xs text-muted-foreground">{phosphorusStatus.message}</p>
        </div>
      )}

      {groups.map((group) => (
        <section key={group.title} className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">{group.title}</h2>
          <Card size="sm">
            <CardContent>
              <dl className="divide-y">
                {group.analytes.map((analyte) => {
                  const spec = BLOOD_TEST_ANALYTE_SPECS[analyte]
                  const result = findResult(test, analyte)
                  const details = describeResultDetails(test, analyte)
                  return (
                    <div key={analyte} className="flex items-start justify-between gap-3 py-2.5">
                      <dt className="text-sm">
                        {spec.label}
                        {details && (
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {details}
                          </span>
                        )}
                      </dt>
                      <dd className="shrink-0 text-right">
                        <span className="font-semibold tabular-nums">
                          {formatResultValue(test, analyte)}
                        </span>
                        {result?.value !== undefined && (
                          <span className="ml-1 text-xs text-muted-foreground">{spec.unit}</span>
                        )}
                        {result?.source === 'AI_EXTRACTED' && (
                          <span className="block text-xs text-muted-foreground">AI 辨識</span>
                        )}
                      </dd>
                    </div>
                  )
                })}
              </dl>
            </CardContent>
          </Card>
        </section>
      ))}

      {test.notes && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">備註</h2>
          <p className="text-sm whitespace-pre-line">{test.notes}</p>
        </section>
      )}

      {hasAiValues && (
        <p className="text-xs text-muted-foreground">
          標示「AI 辨識」的數值由 AI 從報告照片辨識，存檔前已由使用者核對。
        </p>
      )}

      <div className="flex flex-wrap gap-2 pt-2">
        <DeleteReportButton id={id} testDate={test.testDate} returnHref={backHref} />
      </div>
    </div>
  )
}
