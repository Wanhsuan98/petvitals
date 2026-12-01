-- 修正過渡期 trigger sync_legacy_blood_test_results（20261130000000_add_blood_test_results.sql）。
--
-- 問題：新程式存了「只有原始寫法」的結果（例如 SDMA「<0.2」，value 為 null），舊欄位 sdma 會是 null。
-- 之後正式站的舊程式編輯同一筆時，舊程式會把 sdma 寫回 null，trigger 看到 null 就把這筆結果刪掉，
-- 報告上的原始寫法就不見了。
--
-- 修正：舊欄位是 null 時，只刪除「有數值」的結果（舊程式清空了這一項）；只有原始寫法的結果保留。
-- 其餘行為不變。舊欄位、雙寫與這個 trigger 之後會一起刪除（見原 migration 開頭）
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
      where blood_test_id = new.id
        and analyte = legacy.analyte
        and value is not null;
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
