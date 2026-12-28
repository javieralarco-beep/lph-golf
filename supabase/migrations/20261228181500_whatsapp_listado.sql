-- Listado de apuntados en el grupo: los mensajes se guardan al llegar y se procesan cada media hora.
alter table public.wa_recent add column processed boolean not null default false;
insert into public.wa_config values ('tick_lock',''),('last_sent','{}'),('snapshot','[]'),('dropped','[]'),('preview','') on conflict (key) do nothing;
select cron.schedule('lph-whatsapp', '*/30 * * * *', $$
  select net.http_post('https://otuckuurhklniifmimtk.supabase.co/functions/v1/whatsapp-webhook', '{"action":"tick"}'::jsonb, '{}'::jsonb,
    jsonb_build_object('Content-Type','application/json','x-admin-key',(select value from public.wa_config where key = 'admin_key')), 60000)
$$);
