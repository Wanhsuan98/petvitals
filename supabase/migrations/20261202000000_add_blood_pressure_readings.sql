-- ADR-011 第 3a 步：血壓紀錄（見 docs/02-data-contract/blood-pressure.md）
-- 只新增一張資料表，不改動既有資料表：正式環境仍在執行舊程式時先套用也不受影響

create table if not exists blood_pressure_readings (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references cat_profiles (id) on delete cascade,
  measured_at timestamptz not null,
  -- 收縮壓（mmHg）。多次量測時記平均值；範圍只擋打錯字，不是判讀門檻（暫定，待獸醫確認）
  systolic_mmhg smallint not null check (systolic_mmhg between 50 and 350),
  -- 平均了幾次讀數；不知道時留空
  reading_count smallint check (reading_count is null or reading_count between 1 and 20),
  method text not null default 'UNKNOWN' check (method in ('DOPPLER', 'OSCILLOMETRIC', 'UNKNOWN')),
  setting text not null default 'CLINIC' check (setting in ('CLINIC', 'HOME')),
  -- 是否正在使用降血壓藥物（IRIS 的「treating」），由使用者依獸醫師告知填寫
  is_treating boolean not null default false,
  notes text check (notes is null or char_length(notes) <= 200),
  created_at timestamptz not null default now()
);

-- 紀錄頁與子分期都是依貓、由新到舊查詢
create index if not exists blood_pressure_readings_pet_measured_idx
  on blood_pressure_readings (pet_id, measured_at desc);

alter table blood_pressure_readings enable row level security;

-- 權限與血檢相同：飼主與 accepted caregiver 都能新增、編輯、刪除（ADR-007）
drop policy if exists "Owners and caregivers can manage blood pressure readings"
  on blood_pressure_readings;
create policy "Owners and caregivers can manage blood pressure readings"
  on blood_pressure_readings
  for all
  using (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  )
  with check (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  );

grant select, insert, update, delete on table blood_pressure_readings to authenticated;
grant select, insert, update, delete on table blood_pressure_readings to service_role;
