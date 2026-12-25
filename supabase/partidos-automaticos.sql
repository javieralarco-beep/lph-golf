-- LPH Golf: partidos automáticos a las 00:01 (hora de Madrid) y sorteo.
-- Los partidos salen «por preparar» (setup = true): el campo si falta, las barras y el handicap se eligen en la app al abrirlos.

create or replace function private.split_sizes(n int, dn int) returns int[]
language plpgsql immutable set search_path to '' as $$
declare k int; r int;
begin
  if n = 2 then return case when dn = 2 then array[2] end; end if;      -- partido de 2 solo si en todo el día son 2
  if n < 3 then return null; end if;
  for k in reverse n / 4 .. 0 loop
    r := n - 4 * k;
    if r % 3 = 0 then return array_fill(3, array[r / 3]) || array_fill(4, array[k]); end if;
  end loop;
  return null;                                                          -- 5: no se puede
end $$;

create or replace function private.madrid_today() returns text
language sql stable set search_path to '' as $$ select to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD') $$;

create or replace function private.new_match(p_day text, p_course text, p_shift text, p_order int, p_players text[], p_by text, p_draw text) returns jsonb
language sql volatile set search_path to '' as $$
  select jsonb_build_object('date', p_day, 'courseId', p_course, 'order', p_order, 'players', to_jsonb(p_players), 'hcp', '{}'::jsonb, 'scores', '{}'::jsonb,
      'status', 'playing', 'setup', true, 'askTeams', true, 'draw', p_draw, 'createdBy', p_by, 'createdAt', (extract(epoch from clock_timestamp()) * 1000)::bigint,
      'seasonId', (select data->'currentSeason' from public.docs where col = 'config' and id = 'app'))
    || case when p_shift is null then '{}'::jsonb else jsonb_build_object('shift', p_shift) end
    || case when cardinality(p_players) = 4 then jsonb_build_object('teams', jsonb_build_array(jsonb_build_array(p_players[1], p_players[2]), jsonb_build_array(p_players[3], p_players[4]))) else '{}'::jsonb end
$$;

-- Apuntados del día que aún no tienen partido, con su campo (null si no hay) y turno.
create or replace function private.loose_signups(p_day text) returns table(sid text, pid text, cid text, cname text, sh text, at numeric)
language sql stable set search_path to '' as $$
  select s.id, s.data->>'pid', c.id, c.data->>'name', nullif(s.data->>'shift', ''), coalesce((s.data->>'at')::numeric, 0)
    from public.docs s left join public.docs c on c.col = 'courses' and c.id = s.data->>'courseId'
   where s.col = 'signups' and s.data->>'date' = p_day
     and exists (select 1 from public.docs p where p.col in ('players', 'guests') and p.id = s.data->>'pid')
     and not exists (select 1 from public.docs g where g.col = 'games' and g.data->>'date' = p_day
                      and coalesce(g.data->>'draw', '') not in ('directo', 'tarjeta') and g.data->'players' ? (s.data->>'pid'))
$$;

-- Genera los partidos de los apuntados que aún no tienen, por campo y turno y en el orden en que se apuntaron. Se puede repetir sin duplicar.
-- Con 5 juegan los 4 primeros: el último pasa al otro turno si allí hay hueco (queda algún partido sin completar); si no, sigue apuntado pero sin partido.
create or replace function private.gen_matches(p_day text, p_by text) returns int
language plpgsql security definer set search_path to '' as $$
declare grp record; crs record; v_from text; sizes int[]; v_order int; v_dn int; v_made int := 0; k int; sz int;
begin
  perform pg_advisory_xact_lock(hashtext('lph-partidos'));
  select coalesce(max((data->>'order')::int), 0) into v_order from public.docs where col = 'games' and data->>'date' = p_day;
  select count(*) into v_dn from public.docs s where s.col = 'signups' and s.data->>'date' = p_day
    and exists (select 1 from public.docs p where p.col in ('players', 'guests') and p.id = s.data->>'pid');
  for crs in
    select l.cid, count(*) filter (where coalesce(l.sh, 'm') = 'm')::int m, count(*) filter (where l.sh = 't')::int t
      from private.loose_signups(p_day) l group by l.cid having bool_or(l.sh = 'm') and bool_or(l.sh = 't')
  loop
    v_from := case when crs.m = 5 and crs.t % 4 <> 0 and private.split_sizes(crs.t + 1, v_dn) is not null then 'm'
                   when crs.t = 5 and crs.m % 4 <> 0 and private.split_sizes(crs.m + 1, v_dn) is not null then 't' end;
    if v_from is null then continue; end if;
    update public.docs set updated_at = now(), data = data || jsonb_build_object('shift', case v_from when 'm' then 't' else 'm' end, 'movedFrom', v_from)
     where col = 'signups' and id = (select l.sid from private.loose_signups(p_day) l
       where l.cid is not distinct from crs.cid and coalesce(l.sh, 'm') = v_from order by l.at desc, l.pid desc limit 1);
  end loop;
  for grp in
    with su as (select * from private.loose_signups(p_day)),
    two as (select cid, bool_or(sh = 'm') and bool_or(sh = 't') both_sh from su group by cid)
    select su.cid, max(su.cname) cname, case when two.both_sh then coalesce(su.sh, 'm') end sh, array_agg(su.pid order by su.at, su.pid) pids
      from su join two on two.cid is not distinct from su.cid            -- con mañana y tarde, los que no han decidido van por la mañana
     group by su.cid, 3 order by max(su.cname) nulls last, 3
  loop
    if cardinality(grp.pids) = 5 then grp.pids := grp.pids[1:4]; end if;
    sizes := private.split_sizes(cardinality(grp.pids), v_dn);
    if sizes is null then continue; end if;
    k := 0;
    foreach sz in array sizes loop
      v_order := v_order + 1;
      insert into public.docs(col, id, data) values ('games', substr(md5(gen_random_uuid()::text), 1, 15),
        private.new_match(p_day, grp.cid, grp.sh, v_order, grp.pids[k + 1 : k + sz], p_by, 'auto'));
      k := k + sz; v_made := v_made + 1;
    end loop;
  end loop;
  return v_made;
end $$;

-- Lo llama el reloj cada hora posible (22:01 y 23:01 UTC); solo actúa cuando en Madrid son las 00:xx, en verano y en invierno.
create or replace function private.gen_midnight() returns int
language plpgsql security definer set search_path to '' as $$
begin
  if extract(hour from now() at time zone 'Europe/Madrid') <> 0 then return 0; end if;
  return private.gen_matches(private.madrid_today(), 'auto');
end $$;

-- Botón «Generar partidos»: solo hoy, para quien se quedó sin partido (se apuntó tarde o a las 00:01 no cuadraban).
create or replace function public.gen_today() returns int
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_member() then raise exception 'not_member' using errcode = '42501'; end if;
  return private.gen_matches(private.madrid_today(), coalesce((select data->>'pid' from public.docs where col = 'links' and id = auth.uid()::text), 'admin'));
end $$;

-- Botón «Sortear partidos»: vuelve a repartir al azar los partidos de hoy de un campo (y turno), con quien esté apuntado sin partido.
create or replace function public.draw_matches(p_course text, p_shift text) returns int
language plpgsql security definer set search_path to '' as $$
declare v_day text := private.madrid_today(); v_by text; gs jsonb; pool text[]; sizes int[]; v_dn int; v_order int; i int; k int := 0; g jsonb; doc jsonb; ps text[]; sb record; ga text; gb text;
begin
  if not public.is_member() then raise exception 'not_member' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('lph-partidos'));
  v_by := coalesce((select data->>'pid' from public.docs where col = 'links' and id = auth.uid()::text), 'admin');
  perform 1 from public.docs where col = 'games' and data->>'date' = v_day for update;
  select jsonb_agg(jsonb_build_object('id', id, 'd', data) order by coalesce((data->>'order')::int, 0)) into gs from public.docs
   where col = 'games' and data->>'date' = v_day and coalesce(data->>'draw', '') not in ('directo', 'tarjeta')
     and coalesce(data->>'courseId', '') = coalesce(p_course, '') and coalesce(data->>'shift', '') = coalesce(p_shift, '');
  if gs is null then raise exception 'sin_partidos'; end if;
  if exists (select 1 from jsonb_array_elements(gs) x where x->'d'->>'status' <> 'playing'
       or exists (select 1 from jsonb_each(coalesce(x->'d'->'scores', '{}')) e where jsonb_typeof(e.value) = 'object' and e.value <> '{}'::jsonb)
       or exists (select 1 from jsonb_each(coalesce(x->'d'->'stbFinal', '{}')) e where e.value <> 'null'::jsonb)
       or exists (select 1 from jsonb_each(coalesce(x->'d'->'retired', '{}')) e where e.value <> 'null'::jsonb))
  then raise exception 'empezado'; end if;
  select array_agg(pid order by random()) into pool from (
    select p pid from jsonb_array_elements(gs) x, jsonb_array_elements_text(x->'d'->'players') p
    union
    select s.data->>'pid' from public.docs s where s.col = 'signups' and s.data->>'date' = v_day
       and coalesce((select c.id from public.docs c where c.col = 'courses' and c.id = s.data->>'courseId'), '') = coalesce(p_course, '')
       and (p_shift is null or coalesce(nullif(s.data->>'shift', ''), 'm') = p_shift)
       and exists (select 1 from public.docs p where p.col in ('players', 'guests') and p.id = s.data->>'pid')
       and not exists (select 1 from public.docs o where o.col = 'games' and o.data->>'date' = v_day
                        and coalesce(o.data->>'draw', '') not in ('directo', 'tarjeta') and o.data->'players' ? (s.data->>'pid'))) q;
  select count(*) into v_dn from public.docs where col = 'signups' and data->>'date' = v_day;
  sizes := private.split_sizes(cardinality(pool), v_dn);
  if sizes is null then raise exception 'no_cuadra'; end if;
  if cardinality(sizes) < 2 then raise exception 'un_partido'; end if;      -- con un solo partido no hay nada que sortear
  select coalesce(max((data->>'order')::int), 0) into v_order from public.docs where col = 'games' and data->>'date' = v_day;
  for i in 1 .. cardinality(sizes) loop
    ps := pool[k + 1 : k + sizes[i]]; k := k + sizes[i]; g := gs->(i - 1);
    if g is null then v_order := v_order + 1; end if;
    doc := private.new_match(v_day, nullif(p_course, ''), nullif(p_shift, ''), coalesce((g->'d'->>'order')::int, v_order), ps, v_by, 'sorteo')
      || jsonb_build_object('drawnBy', v_by, 'drawnAt', (extract(epoch from clock_timestamp()) * 1000)::bigint);
    if g is null then insert into public.docs(col, id, data) values ('games', substr(md5(gen_random_uuid()::text), 1, 15), doc);
    else
      if g->'d'->>'teeTime' is not null then doc := doc || jsonb_build_object('teeTime', g->'d'->'teeTime'); end if;   -- la hora de salida es del hueco, no de los jugadores
      update public.docs set data = doc, updated_at = now(), updated_by = auth.uid() where col = 'games' and id = g->>'id';
    end if;
  end loop;
  delete from public.docs where col = 'games' and id in (select x->>'id' from jsonb_array_elements(gs) with ordinality t(x, n) where n > cardinality(sizes));
  -- partidos por fuera: siguen a sus jugadores; si quedan en el mismo partido o alguno sin él, se quitan
  for sb in select id, data from public.docs where col = 'sidebets' and data->>'date' = v_day loop
    select o.id into ga from public.docs o where o.col = 'games' and o.data->>'date' = v_day and coalesce(o.data->>'draw', '') not in ('directo', 'tarjeta') and o.data->'players' ? (sb.data->>'A') limit 1;
    select o.id into gb from public.docs o where o.col = 'games' and o.data->>'date' = v_day and coalesce(o.data->>'draw', '') not in ('directo', 'tarjeta') and o.data->'players' ? (sb.data->>'B') limit 1;
    if ga is null or gb is null or ga = gb then delete from public.docs where col = 'sidebets' and id = sb.id;
    elsif ga <> sb.data->>'gA' or gb <> sb.data->>'gB' then update public.docs set data = data || jsonb_build_object('gA', ga, 'gB', gb), updated_at = now() where col = 'sidebets' and id = sb.id;
    end if;
  end loop;
  return cardinality(sizes);
end $$;

revoke all on function private.split_sizes(int, int), private.madrid_today(), private.loose_signups(text), private.new_match(text, text, text, int, text[], text, text), private.gen_matches(text, text), private.gen_midnight() from public;
revoke all on function public.gen_today(), public.draw_matches(text, text) from public, anon;
grant execute on function public.gen_today(), public.draw_matches(text, text) to authenticated;
