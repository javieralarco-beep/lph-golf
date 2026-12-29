-- Los mensajes del chat se atienden al llegar. Esto recoge cada 2 minutos lo cambiado en la app, los mensajes que se quedaran sin atender y, cada media hora, los envíos fallidos.
create or replace function private.wa_watch() returns text language plpgsql set search_path = '' as $$
declare w jsonb; v_sig text; v_day text := private.madrid_today(); why text;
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
  why := case
    when exists (select 1 from public.wa_recent where not coalesce(processed, false) and at < now() - interval '30 seconds') then 'mensaje pendiente'
    when v_sig is distinct from w->>'sig' then 'cambio en la app'
    when coalesce((w->>'ran')::timestamptz, '-infinity') < now() - interval '30 minutes' then 'repaso' end;
  if why is not null then
    update public.wa_config set value = jsonb_build_object('sig', v_sig, 'why', why, 'ran', now())::text where key = 'watch';
    perform net.http_post('https://otuckuurhklniifmimtk.supabase.co/functions/v1/whatsapp-webhook', '{"action":"tick"}'::jsonb, '{}'::jsonb,
      jsonb_build_object('Content-Type', 'application/json', 'x-admin-key', (select value from public.wa_config where key = 'admin_key')), 60000);
  end if;
  return coalesce(why, 'nada');
end $$;
revoke all on function private.wa_watch() from public, anon, authenticated;
