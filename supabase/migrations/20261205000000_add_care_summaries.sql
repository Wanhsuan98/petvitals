-- ADR-018：保存最近一次的 AI 回診前照護摘要（見 docs/02-data-contract/care-summary.md）
-- 每隻貓只保存一份，再產生就覆蓋。只新增一張資料表，不改動既有資料表：正式環境仍在執行舊程式時先套用也不受影響

create table if not exists care_summaries (
  pet_id uuid primary key references cat_profiles (id) on delete cascade,
  -- 已通過檢查、藥物代號已換回名稱的摘要內容（recentChanges、systemAlerts、questionsForVet、dataNote）。
  -- 不保存送給 AI 的輸入、也不保存 AI 的原始回應
  content jsonb not null,
  -- 摘要涵蓋的期間（近 6 個月）
  period_start date not null,
  period_end date not null,
  generated_at timestamptz not null default now(),
  constraint care_summaries_content_is_object check (jsonb_typeof(content) = 'object'),
  -- 輸出有項目數與字數上限，正常不到 4 KB；這裡只擋異常資料
  constraint care_summaries_content_size check (pg_column_size(content) <= 20000),
  constraint care_summaries_period_order check (period_end >= period_start)
);

alter table care_summaries enable row level security;

-- 權限與其他照護資料相同：飼主與 accepted caregiver 都能讀取、產生（新增或覆蓋）、刪除（ADR-007、ADR-010）
drop policy if exists "Owners and caregivers can manage care summaries" on care_summaries;
create policy "Owners and caregivers can manage care summaries"
  on care_summaries
  for all
  using (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  )
  with check (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  );

grant select, insert, update, delete on table care_summaries to authenticated;
grant select, insert, update, delete on table care_summaries to service_role;
