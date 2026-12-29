-- Sorteo pedido desde el grupo de WhatsApp: vale para cualquier día (draw_matches, el de la app, es solo para hoy).
alter table public.wa_recent add column if not exists quoted text;      -- mensaje al que contesta
insert into public.wa_config values ('draws','[]'),('tee_ask',''),('draw','on') on conflict (key) do nothing;
-- Forma al azar los partidos de un día y campo. Si ya los hay, solo los rehace cuando nadie los ha preparado ni empezado.
create or replace function public.wa_draw(p_day text, p_course text) returns integer language plpgsql security definer set search_path = '' as $$
declare v_ids text[]; v_dn int; v_order int; v_made int := 0; two boolean; grp record; pids text[]; sizes int[]; sz int; k int;
begin
  if p_day < private.madrid_today() then raise exception 'pasado'; end if;
  perform pg_advisory_xact_lock(hashtext('lph-partidos'));
  perform 1 from public.docs where col = 'games' and data->>'date' = p_day for update;
  select array_agg(id) into v_ids from public.docs where col = 'games' and data->>'date' = p_day
     and coalesce(data->>'draw', '') not in ('directo', 'tarjeta') and coalesce(data->>'courseId', '') = coalesce(p_course, '');
  if exists (select 1 from public.docs where col = 'games' and id = any(v_ids) and (data->>'status' <> 'playing' or not coalesce((data->>'setup')::boolean, false)
       or exists (select 1 from jsonb_each(coalesce(data->'scores', '{}')) e where jsonb_typeof(e.value) = 'object' and e.value <> '{}'::jsonb)))
     or exists (select 1 from public.docs where col = 'sidebets' and (data->>'gA' = any(v_ids) or data->>'gB' = any(v_ids)))
  then raise exception 'preparado'; end if;
  delete from public.docs where col = 'games' and id = any(v_ids);
  select count(*) into v_dn from public.docs s where s.col = 'signups' and s.data->>'date' = p_day
     and exists (select 1 from public.docs p where p.col in ('players', 'guests') and p.id = s.data->>'pid');
  select coalesce(max((data->>'order')::int), 0) into v_order from public.docs where col = 'games' and data->>'date' = p_day;
  select coalesce(bool_or(sh = 'm') and bool_or(sh = 't'), false) into two from private.loose_signups(p_day) l where l.cid is not distinct from p_course;
  for grp in select case when two then coalesce(l.sh, 'm') end sh, array_agg(l.pid order by l.at, l.pid) pids from private.loose_signups(p_day) l
              where l.cid is not distinct from p_course group by 1 order by 1
  loop
    pids := case when cardinality(grp.pids) = 5 then grp.pids[1:4] else grp.pids end;      -- con 5 se queda fuera el último en apuntarse, como en la app
    sizes := private.split_sizes(cardinality(pids), v_dn); if sizes is null then continue; end if;
    select array_agg(x order by random()) into pids from unnest(pids) x;
    k := 0;
    foreach sz in array sizes loop
      v_order := v_order + 1;
      insert into public.docs(col, id, data) values ('games', substr(md5(gen_random_uuid()::text), 1, 15),
        private.new_match(p_day, p_course, grp.sh, v_order, pids[k + 1 : k + sz], 'admin', 'sorteo') || jsonb_build_object('drawnBy', 'admin', 'drawnAt', (extract(epoch from clock_timestamp()) * 1000)::bigint));
      k := k + sz; v_made := v_made + 1;
    end loop;
  end loop;
  if v_made = 0 then raise exception 'no_cuadra'; end if;      -- deshace también el borrado de los anteriores
  return v_made;
end $$;
revoke all on function public.wa_draw(text,text) from public, anon, authenticated;
grant execute on function public.wa_draw(text,text) to service_role;
