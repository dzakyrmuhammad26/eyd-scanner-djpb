import app from './app.js';
import { env } from './config/env.js';
import { initSpellchecker } from './services/spellchecker.service.js';

// Muat kamus Bahasa Indonesia di awal agar request pertama tetap cepat
initSpellchecker();

app.listen(env.port, () => {
  console.log(`DJPb EYD Scanner API berjalan di http://localhost:${env.port}`);
});
