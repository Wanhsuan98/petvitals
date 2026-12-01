-- 血檢改為「一次檢驗 + 多筆項目結果」（ADR-011 第 2 階段，見 docs/02-data-contract/blood-test.md）。
--
-- blood_tests 只保留這次檢驗的共通資訊；每個項目存成 blood_test_results 的一列，
-- 沒有那一列就代表「未測」，不再用 0 或必填欄位表示。
--
-- 舊的 bun / creatinine / sdma / phosphorus / hct 欄位保留一個版本：
--   1. 新程式讀取全部改用 blood_test_results
--   2. 新程式寫入由 save_blood_test 同時寫新表與舊欄位，新程式出問題時可以退回舊程式，資料不會少
--   3. 舊程式（新版上線前的正式站）只會寫舊欄位，由 trigger 同步到 blood_test_results，
--      所以這個 migration 可以比新程式早套用，期間新增、編輯的血檢新程式都看得到
--   4. 確認沒問題後，再用另一個 migration 刪除舊欄位、雙寫與 trigger
--
-- 注意：新程式存的「部分結果」（例如只驗血磷）在舊欄位會是 null，舊程式讀到會無法顯示。
-- 新版上線前，只用測試帳號的貓測試部分結果，不要在真實使用者的貓上存。
--
-- 套用前請先在資料副本演練；最後一段會比對轉換前後的筆數，不一致時整個 migration 中止。

-- ==========================================
-- 1. blood_tests：舊欄位改為可空，新增核對資訊
-- ==========================================
alter table blood_tests alter column bun drop not null;
alter table blood_tests alter column creatinine drop not null;
alter table blood_tests alter column phosphorus drop not null;

-- 存檔前整份確認（ADR-011 決策 4）。完全手動輸入的檢驗視為輸入當下已核對；
-- 既有資料都是手動輸入，以建立時間當作核對時間，核對者不明
alter table blood_tests add column if not exists verified_at timestamptz;
alter table blood_tests
  add column if not exists verified_by uuid references auth.users (id) on delete set null;
update blood_tests set verified_at = created_at where verified_at is null;
alter table blood_tests alter column verified_at set not null;
alter table blood_tests alter column verified_at set default now();

-- 讓結果表可以用 (blood_test_id, pet_id) 複合外鍵，保證結果的 pet_id 一定跟所屬檢驗相同
alter table blood_tests drop constraint if exists blood_tests_id_pet_id_key;
alter table blood_tests add constraint blood_tests_id_pet_id_key unique (id, pet_id);

-- ==========================================
-- 2. blood_test_results：一個項目一列
-- ==========================================
-- 數值上限只是防止手誤（例如多打一個 0），不是臨床判讀用的範圍。
-- 與 lib/schemas.ts 的 BLOOD_TEST_ANALYTE_SPECS 對應，Postgres 無法引用 TypeScript 常數，調整時兩邊要一起改。
-- 新增項目（K 之後）的上限為暫定值，待獸醫師確認（ADR-011 Consequences）
create table if not exists blood_test_results (
  id uuid primary key default gen_random_uuid(),
  blood_test_id uuid not null,
  pet_id uuid not null,
  analyte text not null check (
    analyte in (
      'BUN', 'CREA', 'SDMA', 'PHOS', 'HCT',
      'K', 'TCA', 'ICA', 'ALB', 'NA', 'CL', 'TCO2', 'HCO3'
    )
  ),
  -- 標準單位的數值；報告上是「<0.2」這類無法換成數字的寫法、或使用者沒有換算時為 null
  value numeric,
  raw_value_text text check (raw_value_text is null or char_length(raw_value_text) <= 30),
  raw_unit text check (raw_unit is null or char_length(raw_unit) <= 20),
  reference_range_text text check (
    reference_range_text is null or char_length(reference_range_text) <= 40
  ),
  reference_low numeric,
  reference_high numeric,
  measured_at timestamptz,
  instrument text check (instrument is null or char_length(instrument) <= 40),
  source text not null default 'MANUAL' check (source in ('MANUAL', 'AI_EXTRACTED')),
  created_at timestamptz not null default now(),

  constraint blood_test_results_blood_test_fkey
    foreign key (blood_test_id, pet_id) references blood_tests (id, pet_id) on delete cascade,
  -- 一次檢驗的每個項目只有一筆
  constraint blood_test_results_analyte_key unique (blood_test_id, analyte),
  -- 至少要有數值或原始寫法其中之一，不存空列
  constraint blood_test_results_has_value check (value is not null or raw_value_text is not null),
  constraint blood_test_results_value_range check (
    value is null
    or (
      value > 0
      and value <= case analyte
        when 'BUN' then 300
        when 'CREA' then 30
        when 'SDMA' then 100
        when 'PHOS' then 30
        when 'HCT' then 70
        when 'K' then 15
        when 'TCA' then 25
        when 'ICA' then 5
        when 'ALB' then 10
        when 'NA' then 250
        when 'CL' then 200
        when 'TCO2' then 80
        when 'HCO3' then 80
      end
    )
  ),
  constraint blood_test_results_reference_order check (
    reference_low is null or reference_high is null or reference_low <= reference_high
  )
);

-- 趨勢圖與「各項目取最新一筆」都是依貓 + 項目查詢
create index if not exists blood_test_results_pet_analyte_idx
  on blood_test_results (pet_id, analyte);

alter table blood_test_results enable row level security;

-- 權限與 blood_tests 相同：飼主與 accepted caregiver 都能新增、編輯、刪除（ADR-007）。
-- 用既有的 security definer 函式判斷，避免跨表 RLS 互相查對方造成無限遞迴
create policy "Owners and caregivers can manage blood test results"
  on blood_test_results
  for all
  using (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  )
  with check (
    owns_cat_profile(pet_id, auth.uid())
    or is_accepted_caregiver(pet_id, auth.uid())
  );

grant select, insert, update, delete on table blood_test_results to authenticated;
grant select, insert, update, delete on table blood_test_results to service_role;

-- ==========================================
-- 3. 既有資料轉換
-- ==========================================
-- 20261030000000 之後舊欄位不會有 0；仍只轉大於 0 的值，0 代表 v1.2 前「沒填」，改成「未測」
insert into blood_test_results (blood_test_id, pet_id, analyte, value, source, created_at)
select id, pet_id, 'BUN', bun, 'MANUAL', created_at from blood_tests where bun > 0
union all
select id, pet_id, 'CREA', creatinine, 'MANUAL', created_at from blood_tests where creatinine > 0
union all
select id, pet_id, 'SDMA', sdma, 'MANUAL', created_at from blood_tests where sdma > 0
union all
select id, pet_id, 'PHOS', phosphorus, 'MANUAL', created_at from blood_tests where phosphorus > 0
union all
select id, pet_id, 'HCT', hct, 'MANUAL', created_at from blood_tests where hct > 0
on conflict (blood_test_id, analyte) do nothing;

-- 比對轉換前後：舊欄位每個大於 0 的值都要有一筆數值相同的結果，否則中止整個 migration
do $$
declare
  expected_count integer;
  converted_count integer;
  mismatch_count integer;
begin
  select
    count(*) filter (where bun > 0)
    + count(*) filter (where creatinine > 0)
    + count(*) filter (where sdma > 0)
    + count(*) filter (where phosphorus > 0)
    + count(*) filter (where hct > 0)
  into expected_count
  from blood_tests;

  select count(*) into converted_count from blood_test_results;

  select count(*) into mismatch_count
  from blood_test_results r
  join blood_tests t on t.id = r.blood_test_id
  where r.value is distinct from case r.analyte
    when 'BUN' then t.bun
    when 'CREA' then t.creatinine
    when 'SDMA' then t.sdma
    when 'PHOS' then t.phosphorus
    when 'HCT' then t.hct
  end;

  if converted_count <> expected_count or mismatch_count > 0 then
    raise exception
      'blood_test_results 轉換結果不一致：預期 % 筆，實際 % 筆，數值不同 % 筆',
      expected_count, converted_count, mismatch_count;
  end if;

  raise notice 'blood_test_results 轉換完成：% 筆', converted_count;
end $$;

-- 舊程式寫入舊欄位時同步到 blood_test_results（見檔案開頭第 3 點）。
-- 舊欄位有值就新增或更新該項目；被清空就刪除該項目。數值有改時視為手動輸入。
-- save_blood_test 也會觸發這個 trigger，但它接著會整批取代結果，最後以它寫入的為準
create or replace function sync_legacy_blood_test_results()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  legacy record;
begin
  for legacy in
    select v.analyte, v.value
    from (
      values
        ('BUN', new.bun),
        ('CREA', new.creatinine),
        ('SDMA', new.sdma),
        ('PHOS', new.phosphorus),
        ('HCT', new.hct)
    ) as v(analyte, value)
  loop
    if legacy.value is null or legacy.value <= 0 then
      delete from blood_test_results
      where blood_test_id = new.id and analyte = legacy.analyte;
    else
      insert into blood_test_results (blood_test_id, pet_id, analyte, value, source)
      values (new.id, new.pet_id, legacy.analyte, legacy.value, 'MANUAL')
      on conflict (blood_test_id, analyte) do update
        set value = excluded.value,
            source = 'MANUAL'
        where blood_test_results.value is distinct from excluded.value;
    end if;
  end loop;
  return null;
end;
$$;

drop trigger if exists sync_legacy_blood_test_results on blood_tests;
create trigger sync_legacy_blood_test_results
  after insert or update of bun, creatinine, sdma, phosphorus, hct on blood_tests
  for each row
  execute function sync_legacy_blood_test_results();

-- ==========================================
-- 4. 儲存一次檢驗（新增或編輯）
-- ==========================================
-- 檢驗與所有項目結果在同一個交易內寫入：任何一筆結果不合法，整次都不會存。
-- security invoker：沿用呼叫者的 RLS，權限規則只寫在 policy 一處。
--
-- p_id 為 null 時新增到 p_pet_id；有值時編輯該筆（不會更改 pet_id，紀錄不能搬到另一隻貓），
-- 項目結果一律整批取代。p_results 是 JSON 陣列，每個元素的欄位與 blood_test_results 相同（snake_case）。
-- 每次儲存都記錄核對時間與核對者：表單有 AI 填入的數值時，前端要求勾選「已對照報告核對」才能送出
create or replace function save_blood_test(
  p_id uuid,
  p_pet_id uuid,
  p_test_date date,
  p_hospital_name text,
  p_notes text,
  p_results jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  caller uuid := auth.uid();
  saved_id uuid;
  saved_pet_id uuid;
  legacy_bun numeric;
  legacy_creatinine numeric;
  legacy_sdma numeric;
  legacy_phosphorus numeric;
  legacy_hct numeric;
begin
  if caller is null then
    raise exception 'BLOOD_TEST_UNAUTHENTICATED';
  end if;

  if p_results is null
    or jsonb_typeof(p_results) <> 'array'
    or jsonb_array_length(p_results) = 0 then
    raise exception 'BLOOD_TEST_RESULTS_REQUIRED';
  end if;

  -- 舊欄位雙寫（保留一個版本，見檔案開頭）
  select
    max(r.value) filter (where r.analyte = 'BUN'),
    max(r.value) filter (where r.analyte = 'CREA'),
    max(r.value) filter (where r.analyte = 'SDMA'),
    max(r.value) filter (where r.analyte = 'PHOS'),
    max(r.value) filter (where r.analyte = 'HCT')
  into legacy_bun, legacy_creatinine, legacy_sdma, legacy_phosphorus, legacy_hct
  from jsonb_to_recordset(p_results) as r(analyte text, value numeric);

  if p_id is null then
    insert into blood_tests (
      pet_id, test_date, hospital_name, notes,
      bun, creatinine, sdma, phosphorus, hct,
      verified_at, verified_by
    )
    values (
      p_pet_id, p_test_date, p_hospital_name, p_notes,
      legacy_bun, legacy_creatinine, legacy_sdma, legacy_phosphorus, legacy_hct,
      now(), caller
    )
    returning id, pet_id into saved_id, saved_pet_id;
  else
    -- RLS 擋下時 update 不會報錯而是 0 筆，所以用回傳的 id 判斷是否真的有更新到
    update blood_tests
    set test_date = p_test_date,
        hospital_name = p_hospital_name,
        notes = p_notes,
        bun = legacy_bun,
        creatinine = legacy_creatinine,
        sdma = legacy_sdma,
        phosphorus = legacy_phosphorus,
        hct = legacy_hct,
        verified_at = now(),
        verified_by = caller
    where id = p_id
    returning id, pet_id into saved_id, saved_pet_id;

    if saved_id is null then
      raise exception 'BLOOD_TEST_NOT_FOUND';
    end if;
  end if;

  -- 整批取代：編輯時清掉原本的結果；新增時清掉 sync_legacy_blood_test_results 剛同步進來的結果
  delete from blood_test_results where blood_test_id = saved_id;

  insert into blood_test_results (
    blood_test_id, pet_id, analyte, value, raw_value_text, raw_unit,
    reference_range_text, reference_low, reference_high, measured_at, instrument, source
  )
  select
    saved_id, saved_pet_id, r.analyte, r.value, r.raw_value_text, r.raw_unit,
    r.reference_range_text, r.reference_low, r.reference_high, r.measured_at, r.instrument,
    coalesce(r.source, 'MANUAL')
  from jsonb_to_recordset(p_results) as r(
    analyte text,
    value numeric,
    raw_value_text text,
    raw_unit text,
    reference_range_text text,
    reference_low numeric,
    reference_high numeric,
    measured_at timestamptz,
    instrument text,
    source text
  );

  return saved_id;
end;
$$;

revoke execute on function save_blood_test(uuid, uuid, date, text, text, jsonb) from public, anon;
grant execute on function save_blood_test(uuid, uuid, date, text, text, jsonb) to authenticated;
