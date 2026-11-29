// Auto-konfigurasi env: hanya DATABASE_URL yang perlu (itupun punya default lokal).
// Semua nilai lain diisi otomatis jika kosong. Tidak mengubah nilai yang sudah Anda isi.
import dotenv from 'dotenv';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '..');
const rootDir = path.resolve(backendDir, '..');

// Muat .env dari: ENV_FILE, root project, atau folder backend (urutan ini; yang pertama menang).
for (const file of [process.env.ENV_FILE, path.join(rootDir, '.env'), path.join(backendDir, '.env')]) {
  if (file && fs.existsSync(file)) dotenv.config({ path: file });
}

// Secret acak disimpan sekali di backend/data/secrets.json agar tetap sama setiap restart.
const secretsFile = path.join(backendDir, 'data', 'secrets.json');
let saved = {};
try { saved = JSON.parse(fs.readFileSync(secretsFile, 'utf8')); } catch {}
let dirty = false;
function secret(name, make) {
  if (!saved[name]) { saved[name] = make(); dirty = true; }
  return saved[name];
}

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.startsWith('replace-with')) {
  process.env.JWT_SECRET = secret('JWT_SECRET', () => crypto.randomBytes(48).toString('hex'));
}

const key = process.env.ENCRYPTION_KEY || '';
if (!key || key.startsWith('replace-with')) {
  process.env.ENCRYPTION_KEY = secret('ENCRYPTION_KEY', () => crypto.randomBytes(32).toString('hex'));
} else if (!/^[0-9a-fA-F]{64}$/.test(key)) {
  // Isi bebas (bukan 64 hex) diubah jadi kunci 32-byte yang valid, agar tidak error.
  process.env.ENCRYPTION_KEY = crypto.createHash('sha256').update(key).digest('hex');
}

if (dirty) {
  try {
    fs.mkdirSync(path.dirname(secretsFile), { recursive: true });
    fs.writeFileSync(secretsFile, JSON.stringify(saved, null, 2), { mode: 0o600 });
  } catch (e) { console.warn('Tidak dapat menyimpan secrets.json:', e.message); }
}

// Default lainnya.
process.env.DATABASE_URL ||= 'postgresql://postgres:postgres@localhost:5432/leo_connector?schema=public';
process.env.API_PORT ||= process.env.PORT || '4000';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.WHATSAPP_AUTH_DIR ||= './data/whatsapp';
process.env.NODE_ENV ||= 'development';
if (!process.env.PUBLIC_API_URL || process.env.PUBLIC_API_URL.includes('your-public-backend')) {
  const host = process.env.RAILWAY_PUBLIC_DOMAIN || process.env.RENDER_EXTERNAL_HOSTNAME;
  if (host) process.env.PUBLIC_API_URL = `https://${host}`;
  else if (process.env.RENDER_EXTERNAL_URL) process.env.PUBLIC_API_URL = process.env.RENDER_EXTERNAL_URL;
  else delete process.env.PUBLIC_API_URL;
}
