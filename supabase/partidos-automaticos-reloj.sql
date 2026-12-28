-- Encender: 00:01 en Madrid son las 23:01 UTC en invierno y las 22:01 UTC en verano; gen_midnight() descarta la que no toca.
select cron.schedule('lph-partidos', '1 22,23 * * *', 'select private.gen_midnight()');
-- Apagar: select cron.unschedule('lph-partidos');
