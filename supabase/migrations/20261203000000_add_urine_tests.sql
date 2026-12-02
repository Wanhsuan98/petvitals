-- ADR-011 第 3b 步：尿檢紀錄（見 docs/02-data-contract/urine-test.md）
-- 只新增一張資料表，不改動既有資料表：正式環境仍在執行舊程式時先套用也不受影響

create table if not exists urine_tests (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references cat_profiles (id) on delete cascade,
  test_date date not null,
  hospital_name text check (hospital_name is null or char_length(hospital_name) <= 30),
  -- 尿比重與尿蛋白／肌酸酐比。範圍只擋打錯字，不是判讀門檻（暫定，待獸醫確認）
  usg numeric(4, 3) check (usg is null or usg between 1.000 and 1.100),
  upc numeric(5, 2) check (upc is null or upc between 0 and 30),
  sample_method text not null default 'UNKNOWN'
    check (sample_method in ('CYSTOCENTESIS', 'FREE_CATCH', 'CATHETER', 'UNKNOWN')),
  -- UPC 的前提是沒有泌尿道發炎或出血（IRIS），由使用者依報告或獸醫師說明填寫
  inflammation_signs text not null default 'UNKNOWN'
    check (inflammation_signs in ('NONE', 'PRESENT', 'UNKNOWN')),
  -- 是否正在使用降蛋白尿藥物（IRIS 的「treating」）
  is_treating boolean not null default false,
  notes text check (notes is null or char_length(notes) <= 200),
  created_at timestamptz not null default now(),
  -- 至少要有一項結果，否則這筆紀錄沒有內容
  constraint urine_tests_has_result check (usg is not null or upc is not null)
);

-- 紀錄頁與子分期都是依貓、由新到舊查詢
create index if not exists urine_tests_pet_test_date_idx
  on urine_tests (pet_id, test_date desc);

alter table urine_tests enable row level security;

-- 權限與血檢、血壓相同：飼主與 accepted caregiver 都能新增、編輯、刪除（ADR-007）
drop policy if exists "Owners and caregivers can manage urine tests" on urine_tests;
create policy "Owners and caregivers can manage urine tests"
  on urine_tests
  for all
  using (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  )
  with check (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  );

grant select, insert, update, delete on table urine_tests to authenticated;
grant select, insert, update, delete on table urine_tests to service_role;
