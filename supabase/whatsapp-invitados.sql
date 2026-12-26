-- LPH Golf: WhatsApp a los invitados comunes. A las 8:30 del día en que juegan, el enlace de su partido; al terminarlo, el PDF del partido (el mismo que «Generar PDF»).
-- Requiere enlace-invitados.sql y la función supabase/functions/wa-invitados. Todo pasa por funciones que solo puede usar el servidor (service_role).
-- Sin las claves de WhatsApp en la función, no se envía nada.

create table if not exists private.wa_sent(                                      -- un envío por invitado y motivo: evita repetirlos
  kind text not null check (kind in ('link', 'result')),
  guest_id text not null,
  ref text not null,                                                              -- link: el día; result: partido y huella de los golpes (si se corrige y se vuelve a terminar, se manda otra vez)
  wamid text, error text, at timestamptz not null default now(),
  primary key (kind, guest_id, ref));
create index if not exists wa_sent_wamid on private.wa_sent(wamid);

insert into private.kv(k, v) select 'wa_cron', encode(extensions.gen_random_bytes(24), 'hex')
 where not exists (select 1 from private.kv where k = 'wa_cron');

create or replace function public.wa_cron_ok(p_secret text) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((select v = p_secret from private.kv where k = 'wa_cron'), false) $$;

-- Invitados comunes que juegan hoy y aún no han recibido su enlace. Los deja apuntados como enviados; si falla, wa_result los libera, y si se
-- quedó a medias (sin wamid) se puede repetir a los 5 minutos.
create or replace function public.wa_take_links() returns table(guest_id text, ref text, phone text, token text)
language plpgsql security definer set search_path to '' as $$
declare v_day text := to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD');
begin
  return query
  with due as (
    select i.id, c.full_phone from public.docs i
      join public.docs k on k.col = 'commons' and k.id = i.data->>'cg'
      join private.commons c on c.id = k.id
     where i.col = 'guests' and i.data->>'date' = v_day and coalesce((k.data->>'noLink')::boolean, false) = false
       and exists (select 1 from public.docs g where g.col = 'games' and g.data->>'date' = v_day and g.data->'players' ? i.id)),
  taken as (insert into private.wa_sent(kind, guest_id, ref) select 'link', due.id, v_day from due on conflict on constraint wa_sent_pkey do update set at = now()
              where wa_sent.wamid is null and wa_sent.at < now() - interval '5 minutes' returning wa_sent.guest_id),
  lk as (insert into private.guest_links(guest_id) select t.guest_id from taken t on conflict on constraint guest_links_pkey do update set guest_id = excluded.guest_id returning guest_links.guest_id, guest_links.token)
  select lk.guest_id, v_day, due.full_phone, lk.token from lk join due on due.id = lk.guest_id;
end $$;

-- Invitados comunes de un partido recién terminado (de hoy o de ayer) a los que falta mandar el PDF.
create or replace function public.wa_take_results(p_game text) returns table(guest_id text, ref text, phone text)
language plpgsql security definer set search_path to '' as $$
declare g jsonb; v_ref text;
begin
  select data into g from public.docs where col = 'games' and id = p_game;
  if g is null or g->>'status' is distinct from 'validated'
     or g->>'date' < to_char((now() at time zone 'Europe/Madrid') - interval '1 day', 'YYYY-MM-DD') then return; end if;
  v_ref := p_game || ':' || md5(coalesce(g->'scores', '{}'::jsonb)::text || coalesce(g->'hcp', '{}'::jsonb)::text);
  return query
  with due as (
    select i.id, c.full_phone from public.docs i
      join public.docs k on k.col = 'commons' and k.id = i.data->>'cg'
      join private.commons c on c.id = k.id
     where i.col = 'guests' and g->'players' ? i.id and coalesce((k.data->>'noResults')::boolean, false) = false),
  taken as (insert into private.wa_sent(kind, guest_id, ref) select 'result', due.id, v_ref from due on conflict on constraint wa_sent_pkey do update set at = now()
              where wa_sent.wamid is null and wa_sent.at < now() - interval '5 minutes' returning wa_sent.guest_id)
  select due.id, v_ref, due.full_phone from due join taken t on t.guest_id = due.id;
end $$;

-- Cómo fue el envío. Si falló, se libera para poder reintentarlo.
create or replace function public.wa_result(p_kind text, p_guest text, p_ref text, p_wamid text, p_error text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if p_wamid is null then delete from private.wa_sent where kind = p_kind and guest_id = p_guest and ref = p_ref;
  else update private.wa_sent set wamid = p_wamid, error = p_error where kind = p_kind and guest_id = p_guest and ref = p_ref; end if;
end $$;

-- Aviso de WhatsApp de que un mensaje aceptado no llegó
create or replace function public.wa_failed(p_wamid text, p_error text) returns void
language sql security definer set search_path to '' as $$ update private.wa_sent set error = left(p_error, 300) where wamid = p_wamid $$;

-- Contestó «no más»: no se le manda nada más hasta que un administrador lo vuelva a activar.
create or replace function public.wa_optout(p_phone text) returns void
language sql security definer set search_path to '' as $$
  update public.docs d set data = d.data || jsonb_build_object('noLink', true, 'noResults', true, 'optOut', (extract(epoch from clock_timestamp()) * 1000)::bigint), updated_at = now(), updated_by = null
    from private.commons c where c.full_phone = regexp_replace(p_phone, '\D', '', 'g') and d.col = 'commons' and d.id = c.id $$;

revoke all on function public.wa_cron_ok(text), public.wa_take_links(), public.wa_take_results(text), public.wa_result(text, text, text, text, text), public.wa_failed(text, text), public.wa_optout(text) from public, anon, authenticated;
grant execute on function public.wa_cron_ok(text), public.wa_take_links(), public.wa_take_results(text), public.wa_result(text, text, text, text, text), public.wa_failed(text, text), public.wa_optout(text) to service_role;

-- A las 8:30 de Madrid, con dos repasos a las 8:40 y 8:50 por si algo falla. El reloj de la base va en UTC, por eso las dos horas.
create or replace function private.wa_morning() returns void
language plpgsql security definer set search_path to '' as $$
begin
  if extract(hour from now() at time zone 'Europe/Madrid') <> 8 then return; end if;
  perform net.http_post(url := 'https://otuckuurhklniifmimtk.supabase.co/functions/v1/wa-invitados', body := '{"do":"links"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-lph-cron', (select v from private.kv where k = 'wa_cron')), timeout_milliseconds := 60000);
end $$;
