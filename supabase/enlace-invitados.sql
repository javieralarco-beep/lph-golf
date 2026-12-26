-- LPH Golf: enlace sin contraseña para cada invitado común, uno por día de juego.
-- Con él ve la tarjeta de su partido y el ranking del día, y puede meter golpes en su partido. Solo vale ese día (hora de Madrid).
-- Instalar ANTES de publicar la app. Después de publicarla, supabase/quitar-entrada-telefono.sql.

create table if not exists private.guest_links(
  guest_id text primary key,                                                      -- docs/guests: hay uno por invitado y día
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  created_by uuid, created_at timestamptz not null default now());

-- El administrador pide el enlace de un invitado. Siempre es el mismo para ese invitado y ese día.
create or replace function public.guest_link(p_guest text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare v_token text;
begin
  if not coalesce(is_admin(), false) then raise exception 'not_admin' using errcode = '42501'; end if;
  if not exists (select 1 from docs where col = 'guests' and id = p_guest and data ? 'cg') then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into private.guest_links(guest_id, created_by) values (p_guest, auth.uid()) on conflict (guest_id) do nothing;
  select token into v_token from private.guest_links where guest_id = p_guest;
  return v_token;
end $$;

-- Lo que ve el invitado: solo lo de su día. Antes de ese día, solo la fecha; después, nada.
create or replace function public.guest_day(p_token text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_day text := to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD');
  v_id text; v_name text; v_date text; v_mine text[]; v_games jsonb; v_courses jsonb; v_who jsonb;
begin
  select i.id, i.data->>'name', i.data->>'date' into v_id, v_name, v_date
    from private.guest_links l join docs i on i.col = 'guests' and i.id = l.guest_id where l.token = p_token;
  if v_id is null or v_date < v_day then return jsonb_build_object('ok', false); end if;

  select coalesce(array_agg(g.id), '{}') into v_mine from docs g
   where g.col = 'games' and g.data->>'date' = v_day and g.data->'players' ? v_id;
  if v_date > v_day or cardinality(v_mine) = 0 then
    return jsonb_build_object('ok', true, 'me', v_id, 'name', v_name, 'date', v_date, 'today', v_date = v_day, 'mine', '[]'::jsonb, 'games', '[]'::jsonb);
  end if;

  -- su partido y los del ranking del día; los partidos en directo de otros no salen
  with gs as (
    select g.id, g.data from docs g
     where g.col = 'games' and g.data->>'date' = v_day
       and (g.id = any(v_mine) or coalesce(g.data->>'draw', '') not in ('directo', 'tarjeta')))
  select
    (select jsonb_agg(jsonb_build_object('id', gs.id) || (
        select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(gs.data) e
         where e.key in ('date','courseId','xc','order','status','players','hcp','scores','stbFinal','retired','startHole','teeTime','draw')
            or (gs.id = any(v_mine) and e.key in ('setup','askTeams','scoreBy'))) order by gs.id) from gs),
    (select jsonb_object_agg(c.id, jsonb_build_object('name', c.data->'name', 'par', c.data->'par', 'si', c.data->'si'))
       from docs c where c.col = 'courses' and c.id in (select gs.data->>'courseId' from gs)),
    (select jsonb_object_agg(p.id, jsonb_strip_nulls(jsonb_build_object('name', p.data->'name', 'short', p.data->'short', 'guest', case when p.col = 'guests' then true end)))
       from docs p where p.col in ('players','guests') and p.id in (select jsonb_array_elements_text(gs.data->'players') from gs))
    into v_games, v_courses, v_who;
  return jsonb_build_object('ok', true, 'me', v_id, 'name', v_name, 'date', v_date, 'today', true, 'mine', to_jsonb(v_mine),
    'games', v_games, 'courses', coalesce(v_courses, '{}'::jsonb), 'who', coalesce(v_who, '{}'::jsonb));
end $$;

-- Meter o corregir los golpes de un hoyo, solo en su partido de hoy y mientras esté en juego. Es lo único que puede escribir.
-- Devuelve 'ok' o el motivo por el que no se guarda.
create or replace function public.guest_score(p_token text, p_game text, p_player text, p_hole int, p_strokes int) returns text
language plpgsql security definer set search_path to 'public' as $$
declare
  v_day text := to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD');
  v_id text; g jsonb; h text := p_hole::text; v_by text; v_old jsonb; v_patch jsonb; v_start int;
begin
  if p_hole is null or p_hole not between 1 and 18 or p_strokes is null or p_strokes not between 0 and 15 then return 'bad_value'; end if;   -- 0: bola levantada (X)
  select i.id into v_id from private.guest_links l join docs i on i.col = 'guests' and i.id = l.guest_id
   where l.token = p_token and i.data->>'date' = v_day;
  if v_id is null then return 'bad_link'; end if;
  select data into g from docs where col = 'games' and id = p_game for update;
  if g is null or g->>'date' is distinct from v_day or not coalesce(g->'players' ? v_id, false) or not coalesce(g->'players' ? p_player, false) then return 'bad_link'; end if;
  if g->>'status' is distinct from 'playing' then return 'closed'; end if;
  if coalesce((g->>'setup')::boolean, false) or g->>'courseId' is null then return 'setup'; end if;
  v_start := coalesce((g->>'startHole')::int, 1);
  if coalesce(jsonb_typeof(g#>array['stbFinal', p_player]), 'null') <> 'null'
     or (p_hole - v_start + 18) % 18 >= ((g#>>array['retired', p_player, 'from'])::int - v_start + 18) % 18 then return 'closed'; end if;
  -- las apuestas y el dobles se preguntan a un miembro antes del primer golpe
  if coalesce((g->>'askTeams')::boolean, false) and not exists (
      select 1 from jsonb_each(coalesce(g->'scores', '{}'::jsonb)) s where jsonb_typeof(s.value) = 'object' and s.value <> '{}'::jsonb) then return 'bets'; end if;

  v_old := g#>array['scores', p_player, h]; v_by := g#>>array['scoreBy', p_player, h];
  v_patch := jsonb_build_object('scores', jsonb_build_object(p_player, jsonb_build_object(h, p_strokes)),
                                'scoreBy', jsonb_build_object(p_player, jsonb_build_object(h, v_id)));
  if v_by <> v_id and jsonb_typeof(v_old) = 'number' and v_old <> to_jsonb(p_strokes) then      -- aviso para quien lo metió, igual que entre miembros
    v_patch := v_patch || jsonb_build_object('changes', jsonb_build_object(p_player || '_' || h || '_' || replace(gen_random_uuid()::text, '-', ''),
      jsonb_build_object('orig', v_by, 'by', v_id, 'p', p_player, 'hole', p_hole, 'from', v_old, 'to', p_strokes, 'at', (extract(epoch from clock_timestamp()) * 1000)::bigint)));
  end if;
  update docs set data = jsonb_deep_merge(data, v_patch), updated_at = now(), updated_by = null where col = 'games' and id = p_game;
  return 'ok';
end $$;

revoke all on function public.guest_link(text) from public, anon;
grant execute on function public.guest_link(text) to authenticated;
revoke all on function public.guest_day(text), public.guest_score(text, text, text, int, int) from public;
grant execute on function public.guest_day(text), public.guest_score(text, text, text, int, int) to anon, authenticated;
