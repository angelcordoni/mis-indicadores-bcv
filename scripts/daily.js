'use strict';
/**
 * Ejecución única (para GitHub Actions, cron del sistema o Programador de tareas de Windows):
 *   node scripts/daily.js            -> consulta BCV, guarda histórico y envía correo + WhatsApp
 *   node scripts/daily.js --no-notify -> solo consulta y guarda
 */
require('dotenv').config();
process.env.TZ = process.env.TZ || 'America/Caracas';
const { dailyJob } = require('../src/job');

const notify = !process.argv.includes('--no-notify');
dailyJob({ notify })
  .then(({ summary, fetchError, results }) => {
    if (fetchError) console.warn('Aviso: no se pudo consultar el BCV, se usó el último dato guardado:', fetchError);
    console.log(JSON.stringify({ summary, results }, null, 2));
    const failed = Object.values(results).some(r => !r.ok);
    process.exit(failed ? 1 : 0);
  })
  .catch(e => { console.error(e.message); process.exit(1); });
