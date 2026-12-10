import { IosTopEdgeFill } from '@/components/ios-top-edge-fill'

// 回診報告不在底部 Tab 版面內，所以要自己放頂端填色，否則加入主畫面後標題列會被 iOS 模糊蓋住
export default function ExportLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <IosTopEdgeFill />
      {children}
    </>
  )
}
