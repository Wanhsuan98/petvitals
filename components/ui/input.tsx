import * as React from 'react'
import { Input as InputPrimitive } from '@base-ui/react/input'

import { cn } from '@/lib/utils'

// iOS Safari 把日期、時間欄位畫成系統原生控制項：有自己的最小寬度、不吃 width 與 height，
// 會比其他欄位長、超出外框，也比較高。關掉原生外觀（appearance-none）才會照 w-full、h-12 排版；
// 值預設置中，改成靠左跟其他欄位一致。點擊後仍會打開系統的日期時間選擇器
const DATE_TIME_TYPES = new Set(['date', 'datetime-local', 'time', 'month', 'week'])

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  const isDateTime = type !== undefined && DATE_TIME_TYPES.has(type)
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        isDateTime &&
          'block appearance-none text-left [&::-webkit-date-and-time-value]:min-h-[1.5em] [&::-webkit-date-and-time-value]:text-left',
        'h-12 w-full min-w-0 rounded-2xl border-2 border-transparent bg-input px-4 py-1 text-base font-semibold transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:font-normal placeholder:text-muted-foreground focus-visible:border-primary focus-visible:bg-card focus-visible:ring-3 focus-visible:ring-ring/20 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:focus-visible:bg-card dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40',
        className
      )}
      {...props}
    />
  )
}

export { Input }
