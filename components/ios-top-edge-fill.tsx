// iOS 26 起，加入主畫面的 App 會在狀態列下方畫一層模糊（scroll edge effect），停在頁面最上面時
// 也會蓋到標題。WebKit 只在「畫面頂端中央有固定、不透明、幾乎全寬的元素」時改用它的顏色填色、
// 不畫模糊，網頁沒有其他開關（見 https://github.com/rexdotsh/ios-pwa-top-blur）。
// 高度 16px 剛好蓋在頁面原本的上方留白（p-4）上，版面不變；底色用頁面背景，不能半透明。
// 每個有自己 layout 的路由群組（dashboard、export）都要各放一個，少放的頁面就會出現模糊。
// pointer-events-none：它只負責畫色，不能攔截點擊，否則會吃掉頁面頂端按鈕往外撐的觸控範圍
export function IosTopEdgeFill() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-40 h-4 bg-background print:hidden"
    />
  )
}
