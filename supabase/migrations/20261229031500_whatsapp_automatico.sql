-- El bot ya no espera a la media hora: cada 2 minutos se mira en la base de datos (sin llamar a nadie) si hay algo nuevo en el chat o en la app,
-- y se le despierta cuando llevan 3 minutos sin novedades (o a los 10 minutos, si no paran de escribir). Sin novedades, una pasada cada media hora para reintentar envíos fallidos.
insert into public.wa_config(key, value) values ('watch', '{}') on conflict (key) do nothing;
create or replace function private.wa_watch() returns text language plpgsql set search_path = '' as $$
declare w jsonb; v_sig text; v_first timestamptz; v_last timestamptz; v_since timestamptz; v_chg timestamptz; v_day text := private.madrid_today(); why text;
begin
  if coalesce((select value from public.wa_config where key = 'mode'), 'off') = 'off' then return 'off'; end if;
  select coalesce(nullif(value, ''), '{}')::jsonb into w from public.wa_config where key = 'watch' for update skip locked;
  if w is null then return 'ocupado'; end if;
  -- huella de lo que sale en el listado o hace mandar algo; los golpes no entran
  select md5(coalesce(string_agg(x.t, '|' order by x.t), '')) into v_sig from (
    select d.col || d.id || d.data::text t from public.docs d where d.col in ('signups', 'notes', 'days', 'guests') and d.data->>'date' >= v_day
    union all
    select d.id || jsonb_build_array(d.data->'status', d.data->'players', d.data->'teeTime', d.data->'courseId', d.data->'setup', d.data->'order')::text from public.docs d
     where d.col = 'games' and d.data->>'date' >= to_char(v_day::date - 7, 'YYYY-MM-DD')) x;
  select min(at), max(at) into v_first, v_last from public.wa_recent where not coalesce(processed, false);
  v_since := (w->>'since')::timestamptz; v_chg := (w->>'chg')::timestamptz;      -- primer y último cambio en la app aún sin atender
  if v_sig is distinct from w->>'sig' then v_chg := now(); v_since := coalesce(v_since, now()); end if;
  why := case
    when least(v_first, v_since) < now() - interval '10 minutes' then 'siguen escribiendo'
    when greatest(v_last, v_chg) < now() - interval '3 minutes' then 'novedades'
    when v_last is null and v_chg is null and coalesce((w->>'ran')::timestamptz, '-infinity') < now() - interval '30 minutes' then 'repaso' end;
  update public.wa_config set value = jsonb_strip_nulls(jsonb_build_object('sig', v_sig, 'why', coalesce(why, w->>'why'), 'ran', case when why is null then w->>'ran' else now()::text end,
    'since', case when why is null then v_since end, 'chg', case when why is null then v_chg end))::text where key = 'watch';
  if why is not null then
    perform net.http_post('https://otuckuurhklniifmimtk.supabase.co/functions/v1/whatsapp-webhook', '{"action":"tick"}'::jsonb, '{}'::jsonb,
      jsonb_build_object('Content-Type', 'application/json', 'x-admin-key', (select value from public.wa_config where key = 'admin_key')), 60000);
  end if;
  return coalesce(why, 'nada');
end $$;
revoke all on function private.wa_watch() from public, anon, authenticated;
select cron.schedule('lph-whatsapp', '*/2 * * * *', 'select private.wa_watch()');
