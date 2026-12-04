import Link from 'next/link'
import type { Metadata } from 'next'

import { originBackHref, parseOrigin, type OriginParams } from '@/lib/navigation-origin'

export const metadata: Metadata = {
  title: 'PetVitals 服務說明',
  description: '慢性腎病貓咪居家照護紀錄與回診報告工具——服務說明、價格方案與相關政策'
}

export default async function ServicePage({
  searchParams
}: {
  searchParams: Promise<OriginParams>
}) {
  // 從設定頁或紀錄摘要的免責聲明連結進來時回到原本那一頁（ADR-016）；登入頁或直接開網址時回首頁
  const backHref = originBackHref(parseOrigin(await searchParams, ['settings', 'records']), '/')
  return (
    <div className="mx-auto max-w-2xl space-y-10 p-6 pb-16">
      {/* PWA 以 standalone 開啟時沒有瀏覽器返回鍵，從 App 內連過來的使用者需要回去的路 */}
      <Link
        href={backHref}
        className="inline-block pt-4 text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        ← 返回 PetVitals
      </Link>

      <header className="space-y-2">
        <p className="text-sm font-medium text-primary">PetVitals</p>
        <h1 className="text-2xl font-semibold">慢性腎病貓咪居家照護紀錄與回診報告工具</h1>
        <p className="text-sm text-muted-foreground">
          本服務目前為上線籌備階段，此頁面提供服務說明、價格方案與相關政策資訊。
        </p>
      </header>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">服務說明</h2>
        <p className="text-sm text-muted-foreground">
          PetVitals 是專為確診慢性腎衰竭（IRIS 1–4
          期）家貓設計的居家照護紀錄工具。透過每日打卡記錄輸液量、飲水量與體重，
          自動計算輸液/飲水達成度；記錄血檢數值後，依所設定的 IRIS
          分期自動比對血磷控制建議；並可一鍵匯出回診用 A4 摘要報告，協助飼主與獸醫師溝通。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">價格方案</h2>
        <p className="text-sm text-muted-foreground">
          PetVitals 目前所有功能永久免費，不收取任何訂閱或使用費用。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">隱私權政策</h2>
        <p className="text-sm text-muted-foreground">
          本服務僅蒐集使用者為使用服務所必要提供之資料，包括帳號資訊與使用者自行輸入之貓咪照護紀錄（輸液量、飲水量、體重、
          血檢數值等）。上述資料僅用於提供服務本身（如趨勢圖表與回診報告產出），不會提供第三方作行銷用途。
        </p>
        <p className="text-xs text-muted-foreground">
          （以上為草稿內容，正式上線前建議諮詢專業法律意見以符合個資法相關規範，非正式法律意見。）
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">聯絡方式</h2>
        <p className="text-sm text-muted-foreground">
          客服信箱：<span className="font-medium text-foreground">petvitals.service@gmail.com</span>
        </p>
      </section>

      <section id="medical-disclaimer" className="scroll-mt-6 space-y-2 border-t pt-6">
        <h2 className="text-lg font-semibold">醫療免責聲明</h2>
        <p className="text-xs text-muted-foreground">
          本系統（PetVitals）僅作為飼主居家健康數據記錄、歷史趨勢可視化與日常照護之輔助工具，不具備獸醫臨床診斷功能，
          亦不構成任何醫療處方與治療建議。系統提供之 IRIS
          分期標準與警戒提示僅供參考，毛孩之確切病情、輸液劑量與處方用藥，
          請務必遵循執業獸醫師之醫囑與指導。
        </p>
      </section>
    </div>
  )
}
