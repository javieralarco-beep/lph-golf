# WhatsApp a los invitados comunes: puesta en marcha

Nada de esto está activado todavía. Orden:

1. **Meta** ([developers.facebook.com](https://developers.facebook.com)): cuenta de empresa, una app con WhatsApp, un número que no esté dado de alta en WhatsApp y un método de pago.
2. **Plantillas** (WhatsApp Manager › Plantillas, categoría Utilidad, idioma Español `es`):
   - `lph_partido_hoy`. Texto: «Este es tu partido de hoy. Si no lo quieres recibir más, contesta "no más", por favor.» Botón de URL dinámica «Ver mi partido»: `https://lphgolf.netlify.app/?inv={{1}}`
   - `lph_resultados`. Cabecera: documento. Texto: «Estos son tus resultados de hoy. Si no los quieres recibir más, contesta "no más".»
3. **Claves**, en Supabase › Edge Functions › Secrets (nunca en el chat ni en el repositorio): `WA_TOKEN` (permanente, de usuario del sistema), `WA_PHONE_ID`, `WA_APP_SECRET` y `WA_VERIFY_TOKEN` (una palabra inventada).
4. **Base de datos:** ejecutar `whatsapp-invitados.sql`.
5. **Función:** publicar `functions/wa-invitados` con `verify_jwt = false`; las comprobaciones van dentro.
6. **Webhook en Meta:** `https://otuckuurhklniifmimtk.supabase.co/functions/v1/wa-invitados`, con el `WA_VERIFY_TOKEN`, suscrito a `messages`.
7. **App:** subir `APP_VER` y publicar `index.html`.
8. Probar con un invitado de prueba y encender el reloj: `whatsapp-invitados-reloj.sql`.

Apagarlo: `select cron.unschedule('lph-wa-invitados')` (enlaces) y borrar `WA_TOKEN` (todo).
