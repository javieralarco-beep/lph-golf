-- Apuntarse desde WhatsApp: solo las usa la Edge Function (service_role). Sin políticas: la app no las ve.
create table public.wa_config (key text primary key, value text);
create table public.wa_phones (phone text primary key, pid text not null, at timestamptz not null default now());
create table public.wa_recent (id_message text primary key, at timestamptz not null, phone text, name text, text text);      -- contexto de la conversación, 48 h
create table public.wa_log (id_message text primary key, at timestamptz not null default now(), phone text, name text, text text, source text, result jsonb);
alter table public.wa_config enable row level security;
alter table public.wa_phones enable row level security;
alter table public.wa_recent enable row level security;
alter table public.wa_log enable row level security;
revoke all on public.wa_config, public.wa_phones, public.wa_recent, public.wa_log from anon, authenticated;
grant all on public.wa_config, public.wa_phones, public.wa_recent, public.wa_log to service_role;
insert into public.wa_config values
 ('id_instance','710722869614'),('api_url','https://7107.api.greenapi.com'),
 ('webhook_token', encode(extensions.gen_random_bytes(32),'hex')),('admin_key', encode(extensions.gen_random_bytes(32),'hex')),
 ('group_id', null),('mode','observe'),('reply','no');
-- alta atómica: no pisa a quien ya está apuntado
create function public.wa_signup(p_id text, p_data jsonb) returns boolean language plpgsql security invoker set search_path = '' as $$
begin insert into public.docs(col,id,data) values ('signups',p_id,p_data) on conflict (col,id) do nothing; return found; end $$;
revoke all on function public.wa_signup(text,jsonb) from public, anon, authenticated;
grant execute on function public.wa_signup(text,jsonb) to service_role;
