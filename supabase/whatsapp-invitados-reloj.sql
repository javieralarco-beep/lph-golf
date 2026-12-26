-- Encender los envíos de las 8:30, cuando WhatsApp esté conectado y probado. Apagar: select cron.unschedule('lph-wa-invitados');
select cron.schedule('lph-wa-invitados', '30,40,50 6,7 * * *', 'select private.wa_morning()');
