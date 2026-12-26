-- LPH Golf: quita la entrada de invitados con teléfono y contraseña, sustituida por el enlace (enlace-invitados.sql).
-- Ejecutar DESPUÉS de publicar la app nueva: la anterior todavía usa guest_card(). La lista de invitados comunes y sus teléfonos se quedan.

drop function if exists public.guest_card(text, text);

create or replace function public.admin_common_save(p_id text, p_name text, p_short text, p_hcp numeric, p_license text, p_prefix text, p_phone text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name,''), '\s+', ' ', 'g'));
  v_short text := btrim(regexp_replace(coalesce(p_short,''), '\s+', ' ', 'g'));
  v_lic text := nullif(upper(regexp_replace(coalesce(p_license,''), '\s+', '', 'g')), '');
  v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  v_pre text := regexp_replace(coalesce(p_prefix,''), '\D', '', 'g');
  v_id text := p_id; v_old jsonb; v_base text; n int := 1;
begin
  if not is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if length(v_name) not between 2 and 60 or length(v_short) not between 1 and 20 then raise exception 'bad_name' using errcode = '22023'; end if;
  if length(v_phone) not between 6 and 14 or length(v_pre) not between 1 and 4 then raise exception 'bad_phone' using errcode = '22023'; end if;
  if p_hcp is not null and p_hcp not between -10 and 54 then raise exception 'bad_hcp' using errcode = '22023'; end if;
  if exists (select 1 from private.commons c where c.id is distinct from p_id and (c.phone in (v_phone, v_pre || v_phone) or c.full_phone in (v_phone, v_pre || v_phone))) then
    raise exception 'dup_phone' using errcode = '23505'; end if;
  if v_id is null then
    v_base := coalesce(nullif(btrim(regexp_replace(translate(lower(v_name), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc'), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'invitado');
    v_id := v_base;
    while exists (select 1 from docs where col = 'commons' and id = v_id) or exists (select 1 from private.commons c where c.id = v_id) loop
      n := n + 1; v_id := v_base || '-' || n; end loop;
    v_old := '{}'::jsonb;
  else
    select data into v_old from docs where col = 'commons' and id = v_id for update;
    if v_old is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  end if;
  insert into private.commons(id, phone, full_phone) values (v_id, v_phone, v_pre || v_phone)
    on conflict (id) do update set phone = excluded.phone, full_phone = excluded.full_phone;
  insert into docs(col, id, data, updated_by) values ('commons', v_id,
      (v_old - 'license') || jsonb_build_object('name', v_name, 'short', v_short, 'hcp', p_hcp) || case when v_lic is null then '{}'::jsonb else jsonb_build_object('license', v_lic) end, auth.uid())
    on conflict (col, id) do update set data = excluded.data, updated_at = now(), updated_by = excluded.updated_by;
  return v_id;
end $$;

alter table private.commons drop column if exists pw;
