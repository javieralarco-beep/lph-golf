-- Segundo grupo de WhatsApp (handicap): también se leen allí los resultados, y recibe el PDF de handicaps.
alter table public.wa_recent add column if not exists chat text;      -- grupo del que viene; null: el de apuntarse
