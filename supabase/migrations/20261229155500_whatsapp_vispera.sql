-- Aviso de la víspera a las 19:00 de Madrid si falta gente para coger hora. Se llama a las 17 y a las 18 UTC (verano e invierno); la función comprueba la hora y lo manda una vez.
insert into public.wa_config(key, value) values ('eve', 'hora') on conflict (key) do update set value = excluded.value;
select cron.schedule('lph-vispera', '0 17,18 * * *', $$
  select net.http_post('https://otuckuurhklniifmimtk.supabase.co/functions/v1/whatsapp-webhook', '{"action":"tick"}'::jsonb, '{}'::jsonb,
    jsonb_build_object('Content-Type','application/json','x-admin-key',(select value from public.wa_config where key = 'admin_key')), 60000)
$$);
