# Monitor BCV

Dashboard web con el **Dólar BCV**, **Euro BCV**, la **Unidad de Valor de Crédito (UVC)** y el **Índice de Inversión (IDI)**, leídos del sitio del Banco Central de Venezuela, con envío diario del resumen por **correo** y **WhatsApp**.

## Qué incluye

- `src/scraper.js`: lee bcv.org.ve (no hay API pública) con 3 reintentos y respaldo por texto si cambian los ids de la página.
- `src/server.js`: servidor Express con la API (`/api/latest`, `/api/history`, `/api/refresh`, `/api/notify-now`), consulta periódica y envío diario programado.
- `public/index.html`: dashboard en modo oscuro (con tema claro), KPIs con variación diaria, gráficos de histórico, filtros por rango y fechas, búsqueda, calculadora Bs ↔ USD/EUR, exportar CSV/JSON y pausar/reanudar. Si el servidor no responde, entra en modo demostración con datos simulados.
- `src/notify.js`: correo HTML por SMTP (Gmail) y WhatsApp por CallMeBot (gratis) o Twilio.
- `scripts/daily.js` + `.github/workflows/daily.yml`: envío diario sin tener la PC encendida.
- `data/history.json`: histórico (se va llenando un registro por fecha valor).

## Puesta en marcha (en tu PC)

Requiere Node.js 18 o superior.

```bash
npm install
cp .env.example .env      # en Windows: copy .env.example .env
# edita .env con tu correo, contraseña de aplicación, número y apikey
npm start                 # abre http://localhost:3000
```

Pruebas: `npm test`. Envío de prueba: `npm run daily`, o el botón **Enviar resumen** del dashboard.

## Configurar el correo (Gmail)

1. Activa la verificación en 2 pasos en tu cuenta de Google.
2. Crea una contraseña de aplicación en https://myaccount.google.com/apppasswords
3. Ponla en `SMTP_PASS`, tu Gmail en `SMTP_USER` y el destinatario en `MAIL_TO`.

## Configurar WhatsApp (CallMeBot, recomendado)

1. Agrega el número **+34 644 66 32 62** a tus contactos.
2. Envíale por WhatsApp: `I allow callmebot to send me messages`
3. Te responde con tu `apikey`. Ponla en `CALLMEBOT_APIKEY` y tu número en `WHATSAPP_PHONE` (ej. `584141234567`).

Con Twilio: `WHATSAPP_PROVIDER=twilio` y completa las variables `TWILIO_*`.

## Envío diario: dos opciones

**A. Con el servidor encendido** (`npm start`): envía según `DAILY_CRON` en hora de Venezuela. Por defecto `0 9 * * 1-5` (9:00 a. m., lunes a viernes).

**B. Con GitHub Actions** (no necesita tu PC encendida):
1. Sube esta carpeta a un repositorio de GitHub.
2. En *Settings → Secrets and variables → Actions* crea los secretos con los mismos nombres del `.env` (`SMTP_USER`, `SMTP_PASS`, `MAIL_TO`, `WHATSAPP_PHONE`, `CALLMEBOT_APIKEY`, etc.).
3. El flujo corre a las 9:00 a. m. de Venezuela (13:00 UTC) y guarda el histórico en el repositorio. Puedes ejecutarlo a mano desde la pestaña *Actions*.

Nota: el BCV a veces bloquea conexiones desde fuera de Venezuela. Si el flujo de GitHub no logra leer la página, usa la opción A desde tu PC o un servidor en Venezuela. Si no logra leerla, igual envía el último dato guardado e indica en el registro que el BCV no respondió.

## Certificado SSL del BCV

El sitio del BCV suele enviar su certificado con la cadena incompleta, y Node lo rechaza (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`). Lo correcto es descargar el certificado intermedio y arrancar con `NODE_EXTRA_CA_CERTS=/ruta/intermedio.pem npm start`. Como último recurso existe `BCV_ALLOW_INSECURE_TLS=true`, que desactiva la verificación solo para las consultas al BCV.

## UVC e IDI

El scraper busca en la portada del BCV las etiquetas "Unidad de Valor de Crédito"/"UVC" e "Índice de Inversión"/"IDI". Si el BCV los publica en otra página, pon esa dirección en `BCV_INDICATORS_URL`. Si un día no se encuentran, se conserva el último valor conocido y el dashboard lo marca como "último conocido".

## Publicación en Vercel (acceso desde cualquier lugar)

La carpeta `api/` y `vercel.json` permiten publicar la app en Vercel:
- `public/` es el dashboard; `api/*.js` son funciones (latest, history, refresh, notify-now, cron).
- El histórico se guarda en **Vercel Blob** (variable `BLOB_READ_WRITE_TOKEN`, la crea Vercel al conectar un Blob store al proyecto).
- **Vercel Cron** llama a `/api/cron` a las 13:00 UTC (9:00 a. m. en Venezuela) de lunes a viernes. Necesita la variable `CRON_SECRET`.
- El botón **Enviar resumen** pide la clave `ADMIN_KEY`, así nadie más puede dispararte mensajes.
- Si el BCV no responde (pasa a menudo desde servidores fuera de Venezuela), el dólar y el euro se toman de **ve.dolarapi.com**, que replica la tasa oficial, y se marcan como "respaldo". La UVC y el IDI solo vienen del BCV.

Variables en Vercel (Settings → Environment Variables): las mismas del `.env` más `ADMIN_KEY` y `CRON_SECRET`.
