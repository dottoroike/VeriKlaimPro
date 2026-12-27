import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';

// Muat file .env lokal jika tersedia (Node 22 built-in)
const envFile = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile(envFile); } catch {}
}

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const { app } = createApp();

app.listen(PORT, HOST, () => {
  console.log(`[VeriKlaimPro v5.0] Server Intranet RS berjalan di http://${HOST}:${PORT}`);
  console.log(`[VeriKlaimPro v5.0] AI Proxy Server: ${process.env.GEMINI_API_KEY ? 'AKTIF' : 'LURING (GEMINI_API_KEY belum diisi)'}`);
});
