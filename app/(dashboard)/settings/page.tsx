import type { SupabaseClient } from '@supabase/supabase-js'
import { Bell, BellRing, FileText, Pill, Users } from 'lucide-react'

import { PendingInvitationsSection } from '@/components/pending-invitations-section'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { getCatProfile } from '@/lib/data/cat-profile'
import { listPendingInvitationsForUser } from '@/lib/data/pet-caregivers'
import { listPrescriptions } from '@/lib/data/prescriptions'
import { groupPrescriptions, PRESCRIPTIONS_HREF } from '@/lib/prescriptions'
import { createClient } from '@/lib/supabase/server'
import { toTaipeiDateString } from '@/lib/utils'

import { CatProfileForm } from './cat-profile-form'
import { SettingsGroup, SettingsRow } from './settings-list'
import { SignOutButton } from './sign-out-button'

// 「使用中 N 項」只是入口提示：讀取失敗時不顯示數字，不能讓整個設定頁（含登出）跟著壞掉。
// 以伺服器的台北日期判斷；停用日期剛好是今天、跨過午夜這類差一天的情況，點進清單頁會依裝置日期重新分組
async function getActivePrescriptionCount(
  supabase: SupabaseClient,
  petId: string
): Promise<number | null> {
  try {
    const prescriptions = await listPrescriptions(supabase, petId)
    return groupPrescriptions(prescriptions, toTaipeiDateString(new Date())).active.length
  } catch (error) {
    console.error('讀取醫囑與用藥失敗，設定頁先不顯示使用中項目數', error)
    return null
  }
}

// 設定頁（ADR-015 起改成分組清單）：貓咪資料、照護（醫囑與用藥、提醒、協作者）、通知與說明、帳號
export default async function SettingsPage() {
  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()

  const catProfile = user ? await getCatProfile(supabase, user.id) : null
  // 協作者看到的是別人的貓，不能讓對方以為可以編輯貓咪基本資料
  const isOwner = !catProfile || catProfile.ownerId === user?.id
  // 跟「沒有貓咪資料」的空狀態分開判斷：一個人可能已經有自己的貓，同時又收到別人的協作邀請
  const pendingInvitations = user ? await listPendingInvitationsForUser(supabase, user.id) : []
  const activePrescriptionCount = catProfile
    ? await getActivePrescriptionCount(supabase, catProfile.id)
    : null

  return (
    <div className="space-y-5">
      <PendingInvitationsSection invitations={pendingInvitations} />

      <Card>
        <CardHeader>
          <CardTitle>貓咪資料</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!catProfile && (
            <p className="text-sm text-muted-foreground">
              尚未建立貓咪資料，請先填寫下方表單才能開始使用打卡與血檢紀錄功能。
            </p>
          )}
          {catProfile && !isOwner && (
            <p className="text-sm text-muted-foreground">
              你是協作者，{catProfile.name} 的基本資料由飼主管理，這裡僅供查看。
            </p>
          )}
          <CatProfileForm catProfile={catProfile} isReadOnly={!isOwner} />
        </CardContent>
      </Card>

      {catProfile && (
        <SettingsGroup title="照護">
          <SettingsRow
            href={PRESCRIPTIONS_HREF}
            icon={Pill}
            iconClassName="bg-[#F5E5D8] text-[#8A4A26]"
            label="醫囑與用藥"
            detail={activePrescriptionCount ? `使用中 ${activePrescriptionCount} 項` : undefined}
          />
          <SettingsRow
            href="/settings/reminders"
            icon={BellRing}
            iconClassName="bg-[#EAE6EF] text-[#76638C]"
            label="主動提醒排程"
          />
          {/* 協作者只能由飼主管理 */}
          {isOwner && (
            <SettingsRow
              href="/settings/caregivers"
              icon={Users}
              iconClassName="bg-secondary text-primary"
              label="管理協作者"
            />
          )}
        </SettingsGroup>
      )}

      <SettingsGroup title="通知與說明">
        <SettingsRow
          href="/notifications?from=settings"
          icon={Bell}
          iconClassName="bg-secondary text-primary"
          label="通知中心"
          detail={
            pendingInvitations.length > 0 ? `${pendingInvitations.length} 則待處理邀請` : undefined
          }
        />
        <SettingsRow
          href="/service?from=settings#medical-disclaimer"
          icon={FileText}
          iconClassName="bg-muted text-muted-foreground"
          label="服務說明與醫療免責聲明"
        />
      </SettingsGroup>

      <Card>
        <CardHeader>
          <CardTitle>帳號</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {user?.email && (
            <p className="text-sm">
              已登入：<span className="font-medium">{user.email}</span>
            </p>
          )}
          <SignOutButton />
        </CardContent>
      </Card>
    </div>
  )
}
