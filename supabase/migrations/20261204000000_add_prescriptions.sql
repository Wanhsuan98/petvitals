-- ADR-015：醫囑與用藥清單（見 docs/02-data-contract/prescription.md）
-- 只新增一張資料表，不改動既有資料表：正式環境仍在執行舊程式時先套用也不受影響

create table if not exists prescriptions (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references cat_profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  kind text not null default 'MEDICATION'
    check (kind in ('MEDICATION', 'PRESCRIPTION_DIET', 'OTHER')),
  -- 劑量與頻率照獸醫師寫的原文記錄（例如「1/4 顆，每天 2 次」），App 不解析、不檢查
  dosage text check (dosage is null or char_length(dosage) <= 60),
  -- 開始與停用日期都可以留空（不記得哪天開始、還在使用）；可以是未來日期（預定開始或預定停藥）
  start_date date,
  end_date date,
  notes text check (notes is null or char_length(notes) <= 200),
  created_at timestamptz not null default now(),
  constraint prescriptions_end_after_start
    check (start_date is null or end_date is null or end_date >= start_date)
);

-- 設定頁的清單與回診報告都是依貓查詢
create index if not exists prescriptions_pet_id_idx on prescriptions (pet_id);

alter table prescriptions enable row level security;

-- 權限與血檢、血壓、尿檢相同：飼主與 accepted caregiver 都能新增、編輯、刪除（ADR-007）
drop policy if exists "Owners and caregivers can manage prescriptions" on prescriptions;
create policy "Owners and caregivers can manage prescriptions"
  on prescriptions
  for all
  using (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  )
  with check (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  );

grant select, insert, update, delete on table prescriptions to authenticated;
grant select, insert, update, delete on table prescriptions to service_role;
