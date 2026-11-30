import 'express-async-errors';
import './env.js';
import dotenv from 'dotenv';
dotenv.config({ path: process.env.ENV_FILE || '../.env' });
import express from 'express';
import http from 'node:http';
import cors from 'cors';
import helmet from 'helmet';
import { Server } from 'socket.io';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { auth } from './middleware/auth.js';
import {
  startWhatsApp,
  stopWhatsApp,
  restoreWhatsApp,
} from './whatsapp/manager.js';
import {
  telegramConnect,
  handleTelegramWebhook,
  sendTelegram,
  decrypt as decryptTelegram,
  restoreTelegram,
  setupInstance as setupTelegramInstance,
} from './telegram/service.js';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
export const prisma = new PrismaClient({ adapter });
const app = express();
const server = http.createServer(app);
export const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL?.split(',') || 'http://localhost:5173',
    methods: ['GET', 'POST'],
  },
});
const PORT = Number(process.env.API_PORT || 4000);
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_URL?.split(',') || 'http://localhost:5173',
  }),
);
app.use(express.json({ limit: '64kb' }));
app.use(
  '/api/auth',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);
app.get('/api/health', (_req, res) =>
  res.json({ ok: true, service: 'leo-bot-connector' }),
);
app.post('/api/telegram/webhook/:botId', handleTelegramWebhook);
const router = express.Router();
router.use((req, res, next) =>
  ['/auth/register', '/auth/login'].includes(req.path)
    ? next()
    : auth(req, res, next),
);
router.get('/auth/me', async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { id: true, username: true, email: true, createdAt: true },
  });
  res.json({ user });
});
router.post('/auth/logout', (_req, res) => res.json({ ok: true }));
router.get('/dashboard', async (req, res) => {
  const [bots, logs] = await Promise.all([
    prisma.bot.findMany({
      where: { userId: req.user.id },
      include: { telegram: true, whatsapp: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.activityLog.findMany({
      where: { userId: req.user.id },
      include: { bot: { select: { name: true, type: true } } },
      orderBy: { createdAt: 'desc' },
      take: 8,
    }),
  ]);
  const stats = {
    total: bots.length,
    telegram: bots.filter(
      (b) => b.type === 'TELEGRAM' && b.status === 'Connected',
    ).length,
    whatsapp: bots.filter(
      (b) => b.type === 'WHATSAPP' && b.status === 'Connected',
    ).length,
    offline: bots.filter((b) => b.status !== 'Connected').length,
    messages: bots.reduce((n, b) => n + b.messageCount, 0),
  };
  res.json({
    bots: bots.map(({ telegram, whatsapp, ...b }) => b),
    stats,
    activity: logs,
  });
});
router.get('/bots', async (req, res) =>
  res.json({
    bots: await prisma.bot.findMany({
      where: { userId: req.user.id },
      include: { commands: true, settings: true },
      orderBy: { createdAt: 'desc' },
    }),
  }),
);
router.post('/bots', async (req, res) => {
  const { name, type } = req.body;
  if (
    typeof name !== 'string' ||
    name.trim().length < 2 ||
    name.length > 60 ||
    !['TELEGRAM', 'WHATSAPP'].includes(type)
  )
    return res.status(400).json({ error: 'Nama dan jenis bot tidak valid.' });
  const bot = await prisma.bot.create({
    data: {
      name: name.trim(),
      type,
      userId: req.user.id,
      settings: { create: {} },
    },
  });
  await log(req.user.id, bot.id, 'Bot dibuat', `${bot.name} ditambahkan.`);
  res.status(201).json({ bot });
});
router.get('/bots/:id', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  res.json({ bot });
});
router.delete('/bots/:id', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  if (bot.type === 'WHATSAPP') await stopWhatsApp(bot.id, true);
  if (bot.type === 'TELEGRAM' && bot.telegram)
    await fetch(
      `https://api.telegram.org/bot${decrypt(bot.telegram.encryptedToken)}/deleteWebhook`,
      { method: 'POST' },
    ).catch(() => {});
  await prisma.bot.delete({ where: { id: bot.id } });
  await log(req.user.id, null, 'Bot dihapus', `${bot.name} dihapus.`);
  res.json({ ok: true });
});
router.put('/bots/:id/active', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  if (typeof req.body.enabled !== 'boolean')
    return res.status(400).json({ error: 'Status aktif tidak valid.' });
  if (req.body.enabled === bot.enabled)
    return res.json({
      bot: { id: bot.id, enabled: bot.enabled, status: bot.status },
    });
  if (!req.body.enabled) {
    if (bot.type === 'WHATSAPP') await stopWhatsApp(bot.id, false);
    else if (bot.telegram) {
      const token = decrypt(bot.telegram.encryptedToken);
      await telegramApi(token, 'deleteWebhook');
    }
    await prisma.bot.update({
      where: { id: bot.id },
      data: { enabled: false, status: 'Disconnected' },
    });
  } else if (bot.type === 'WHATSAPP') {
    if (!bot.whatsapp)
      return res.status(400).json({ error: 'Sesi WhatsApp belum dibuat.' });
    await prisma.bot.update({
      where: { id: bot.id },
      data: { enabled: true, status: 'Reconnecting' },
    });
    await startWhatsApp(bot.id, req.user.id, 'qr', bot.whatsapp.phoneNumber);
  } else {
    if (!bot.telegram)
      return res.status(400).json({ error: 'Telegram belum terhubung.' });
    const secret = decrypt(bot.telegram.webhookSecret);
    const r = await fetch(
      `https://api.telegram.org/bot${decrypt(bot.telegram.encryptedToken)}/setWebhook`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          url: bot.telegram.webhookUrl,
          secret_token: secret,
          allowed_updates: ['message', 'callback_query'],
        }),
      },
    ).then((r) => r.json());
    if (!r.ok) throw Error(r.description || 'Webhook tidak dapat diaktifkan.');
    // Daftarkan ulang instance bot; tanpa ini update Telegram dibalas 503 jika server dimulai saat bot nonaktif.
    await setupTelegramInstance(bot.id, decrypt(bot.telegram.encryptedToken));
    await prisma.bot.update({
      where: { id: bot.id },
      data: { enabled: true, status: 'Connected' },
    });
  }
  await log(
    req.user.id,
    bot.id,
    req.body.enabled ? 'Bot diaktifkan' : 'Bot dinonaktifkan',
    bot.name,
  );
  const updated = await prisma.bot.findUnique({
    where: { id: bot.id },
    select: { id: true, enabled: true, status: true },
  });
  io.to(`user:${req.user.id}`).emit('bot:status', {
    botId: bot.id,
    status: updated.status,
  });
  res.json({ bot: updated });
});
router.post('/bots/:id/disconnect', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  if (bot.type === 'WHATSAPP') await stopWhatsApp(bot.id, true);
  if (bot.type === 'TELEGRAM' && bot.telegram) {
    const token = decrypt(bot.telegram.encryptedToken);
    await telegramApi(token, 'deleteWebhook');
    await prisma.bot.update({
      where: { id: bot.id },
      data: { status: 'Disconnected' },
    });
  }
  await log(req.user.id, bot.id, 'Koneksi dihentikan', bot.name);
  res.json({ ok: true });
});
router.post('/telegram/connect', async (req, res) => {
  const { name, token, ownerId } = req.body;
  if (typeof token !== 'string' || typeof name !== 'string')
    return res.status(400).json({ error: 'Nama dan token wajib diisi.' });
  try {
    const bot = await telegramConnect(
      req.user.id,
      name,
      token,
      String(ownerId ?? '').trim(),
    );
    res.status(201).json({ bot });
  } catch (e) {
    res.status(400).json({ error: e.message || 'Token Telegram tidak valid.' });
  }
});
router.post('/whatsapp/connect/qr', async (req, res) => {
  const result = await createWhatsApp(req, 'qr');
  res.status(result.status).json(result.body);
});
router.post('/whatsapp/connect/pairing', async (req, res) => {
  const result = await createWhatsApp(req, 'pairing');
  res.status(result.status).json(result.body);
});
router.get('/whatsapp/:id/status', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot || bot.type !== 'WHATSAPP')
    return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  res.json({ status: bot.status });
});
router.post('/whatsapp/:id/disconnect', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot || bot.type !== 'WHATSAPP')
    return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  await stopWhatsApp(bot.id, true);
  res.json({ ok: true });
});
router.get('/bots/:id/settings', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  res.json({
    settings: await prisma.botSettings.findUnique({ where: { botId: bot.id } }),
    commands: await prisma.botCommand.findMany({ where: { botId: bot.id } }),
  });
});
router.put('/bots/:id/settings', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  const { autoReply, welcomeMessage, fallbackMessage, commandPrefix } =
    req.body;
  const settings = await prisma.botSettings.upsert({
    where: { botId: bot.id },
    create: {
      botId: bot.id,
      autoReply: Boolean(autoReply),
      welcomeMessage: String(welcomeMessage || '').slice(0, 500),
      fallbackMessage: String(fallbackMessage || '').slice(0, 500),
      commandPrefix: String(commandPrefix ?? '.').slice(0, 8),
    },
    update: {
      autoReply: Boolean(autoReply),
      welcomeMessage: String(welcomeMessage || '').slice(0, 500),
      fallbackMessage: String(fallbackMessage || '').slice(0, 500),
      commandPrefix: String(commandPrefix ?? '.').slice(0, 8),
    },
  });
  res.json({ settings });
});
router.post('/bots/:id/commands', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  let { command, response } = req.body;
  command = String(command || '')
    .trim()
    .replace(/^\//, '')
    .toLowerCase();
  if (
    !/^[a-z0-9_]{2,32}$/.test(command) ||
    typeof response !== 'string' ||
    !response.trim() ||
    response.length > 1000
  )
    return res.status(400).json({ error: 'Command atau respons tidak valid.' });
  try {
    const item = await prisma.botCommand.create({
      data: {
        botId: bot.id,
        command,
        response: response.trim(),
        platform: bot.type,
        prefix:
          bot.type === 'TELEGRAM' ? '/' : bot.settings?.commandPrefix || '.',
      },
    });
    res.status(201).json({ command: item });
  } catch {
    res.status(409).json({ error: 'Command tersebut sudah ada.' });
  }
});
router.delete('/bots/:id/commands/:commandId', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  const command = await prisma.botCommand.findFirst({
    where: { id: req.params.commandId, botId: bot.id },
  });
  if (!command)
    return res.status(404).json({ error: 'Command tidak ditemukan.' });
  await prisma.botCommand.delete({ where: { id: command.id } });
  res.json({ ok: true });
});
router.post('/bots/:id/send', async (req, res) => {
  const bot = await owned(req.user.id, req.params.id);
  const { to, message } = req.body;
  if (!bot || typeof message !== 'string' || !message.trim())
    return res.status(400).json({ error: 'Pesan tidak valid.' });
  try {
    if (bot.type === 'TELEGRAM') await sendTelegram(bot.id, to, message.trim());
    else {
      const { sendWhatsApp } = await import('./whatsapp/manager.js');
      await sendWhatsApp(bot.id, to, message.trim());
    }
    await prisma.bot.update({
      where: { id: bot.id },
      data: { messageCount: { increment: 1 } },
    });
    await log(
      req.user.id,
      bot.id,
      'Pesan keluar',
      message.trim().slice(0, 140),
    );
    io.to(`user:${req.user.id}`).emit('message:new', {
      botId: bot.id,
      type: bot.type,
      text: message.trim(),
      from: to,
      direction: 'out',
    });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
router.get('/logs', async (req, res) => {
  const logs = await prisma.activityLog.findMany({
    where: {
      userId: req.user.id,
      ...(req.query.botId ? { botId: String(req.query.botId) } : {}),
    },
    include: { bot: { select: { name: true, type: true } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  res.json({ logs });
});
router.put('/auth/profile', async (req, res) => {
  const username = String(req.body.username || '').trim();
  if (username.length < 2 || username.length > 32)
    return res
      .status(400)
      .json({ error: 'Nama pengguna harus 2–32 karakter.' });
  const user = await prisma.user.update({
    where: { id: req.user.id },
    data: { username },
    select: { id: true, username: true, email: true },
  });
  res.json({ user });
});
router.put('/auth/email', async (req, res) => {
  const email = String(req.body.email || '')
    .trim()
    .toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email))
    return res.status(400).json({ error: 'Alamat email tidak valid.' });
  try {
    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: { email },
      select: { id: true, username: true, email: true },
    });
    res.json({ user });
  } catch {
    res.status(409).json({ error: 'Email sudah digunakan akun lain.' });
  }
});
router.put('/auth/password', async (req, res) => {
  const bcrypt = (await import('bcryptjs')).default;
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (
    !(await bcrypt.compare(
      String(req.body.currentPassword || ''),
      user.passwordHash,
    ))
  )
    return res.status(400).json({ error: 'Kata sandi saat ini salah.' });
  if (String(req.body.password || '').length < 8)
    return res
      .status(400)
      .json({ error: 'Kata sandi baru minimal 8 karakter.' });
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(req.body.password, 12) },
  });
  res.json({ ok: true });
});

const validPermission = new Set(['PUBLIC', 'ADMIN', 'OWNER', 'PREMIUM']);
const validCommandType = new Set([
  'TEXT',
  'MENU',
  'BUTTON',
  'IMAGE',
  'DOCUMENT',
  'LINK',
  'ACTION',
]);
const defaultMenuConfig = (bot) => ({
  title: bot.name,
  subtitle: 'Selamat datang di bot kami!',
  welcomeMessage: 'Selamat datang!',
  mainMenuDescription: 'Silakan pilih menu berikut:',
  helpMessage: 'Gunakan /help untuk bantuan.',
  ownerMessage: 'Hubungi owner bot.',
  informationMessage: 'Informasi bot.',
  productMessage: 'Daftar produk.',
  statusMessage: 'Bot aktif.',
  errorMessage: 'Terjadi kesalahan.',
  unknownCommandMessage: 'Command tidak dikenal.',
  footerMessage: 'LEO BOT CONNECTOR',
  maintenanceMessage: 'Bot sedang maintenance.',
  buttons: ['INFORMASI', 'OWNER', 'PRODUK', 'BANTUAN', 'STATUS BOT'].map(
    (name, i) => ({
      id: `btn_${i + 1}`,
      name,
      emoji: ['ℹ️', '👤', '🛍️', '❓', '🟢'][i],
      callbackData: `m:btn_${i + 1}`,
      responseText: [
        'Informasi bot.',
        'Hubungi owner bot.',
        'Daftar produk.',
        'Gunakan bantuan.',
        'Bot aktif.',
      ][i],
      actionType: 'TEXT',
      position: i,
      status: true,
      enabled: true,
      permission: 'PUBLIC',
    }),
  ),
});
function cleanConfig(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Konfigurasi menu tidak valid.');
  const cfg = { ...value };
  for (const key of [
    'title',
    'subtitle',
    'welcomeMessage',
    'mainMenuDescription',
    'helpMessage',
    'ownerMessage',
    'informationMessage',
    'productMessage',
    'statusMessage',
    'errorMessage',
    'unknownCommandMessage',
    'footerMessage',
    'maintenanceMessage',
  ])
    if (typeof cfg[key] !== 'string' || cfg[key].length > 3000)
      throw Error(`Teks ${key} tidak valid.`);
  if (!Array.isArray(cfg.buttons) || cfg.buttons.length > 100)
    throw Error('Daftar tombol tidak valid.');
  const ids = new Set();
  cfg.buttons = cfg.buttons.map((b, i) => {
    if (
      !b ||
      typeof b.name !== 'string' ||
      b.name.trim().length < 1 ||
      b.name.length > 80 ||
      typeof b.responseText !== 'string' ||
      b.responseText.length > 3000
    )
      throw Error('Data tombol tidak valid.');
    let id = String(b.id || crypto.randomUUID())
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 48);
    if (!id || ids.has(id))
      id = crypto.randomUUID().replace(/-/g, '').slice(0, 48);
    ids.add(id);
    return {
      id,
      name: b.name.trim(),
      emoji: String(b.emoji || '').slice(0, 16),
      callbackData: `m:${id}`,
      responseText: b.responseText,
      actionType: 'TEXT',
      position: Number.isInteger(b.position) ? b.position : i,
      enabled: b.enabled !== false,
      status: b.enabled !== false,
      permission: validPermission.has(b.permission) ? b.permission : 'PUBLIC',
    };
  });
  return cfg;
}
router.get('/menus', async (req, res) => {
  const bot = await owned(req.user.id, String(req.query.botId || ''));
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  let menu = await prisma.botMenu.findUnique({ where: { botId: bot.id } });
  if (!menu) {
    const cfg = defaultMenuConfig(bot);
    menu = await prisma.botMenu.create({
      data: {
        botId: bot.id,
        platform: bot.type,
        draft: cfg,
        publishedConfig: cfg,
        published: true,
      },
    });
  }
  const versions = await prisma.publishedConfiguration.findMany({
    where: { botId: bot.id, kind: 'MENU' },
    orderBy: { version: 'desc' },
    take: 10,
  });
  res.json({ menu, versions });
});
router.post('/menus', async (req, res) => {
  const bot = await owned(req.user.id, String(req.body.botId || ''));
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  try {
    const draft = cleanConfig(req.body.config);
    const menu = await prisma.botMenu.upsert({
      where: { botId: bot.id },
      create: {
        botId: bot.id,
        platform: bot.type,
        draft,
        publishedConfig: defaultMenuConfig(bot),
        published: false,
      },
      update: { draft, revision: { increment: 1 } },
    });
    res.json({ menu });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
router.put('/menus/:id', async (req, res) => {
  const menu = await prisma.botMenu.findFirst({
    where: { id: req.params.id, bot: { userId: req.user.id } },
  });
  if (!menu) return res.status(404).json({ error: 'Menu tidak ditemukan.' });
  try {
    const draft = cleanConfig(req.body.config);
    const updated = await prisma.botMenu.update({
      where: { id: menu.id },
      data: { draft, revision: { increment: 1 } },
    });
    res.json({ menu: updated });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
router.post('/menus/:id/publish', async (req, res) => {
  const menu = await prisma.botMenu.findFirst({
    where: { id: req.params.id, bot: { userId: req.user.id } },
    include: { bot: true },
  });
  if (!menu) return res.status(404).json({ error: 'Menu tidak ditemukan.' });
  try {
    const config = cleanConfig(menu.draft);
    const version =
      (
        await prisma.publishedConfiguration.aggregate({
          where: { botId: menu.botId, kind: 'MENU' },
          _max: { version: true },
        })
      )._max.version || 0;
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.botMenu.update({
        where: { id: menu.id },
        data: { publishedConfig: config, published: true },
      });
      await tx.publishedConfiguration.create({
        data: {
          botId: menu.botId,
          platform: menu.platform,
          kind: 'MENU',
          version: version + 1,
          config,
        },
      });
      return updated;
    });
    await log(req.user.id, menu.botId, 'Menu published', menu.bot.name);
    res.json({ menu: result });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
router.post('/menus/:id/restore-previous', async (req, res) => {
  const menu = await prisma.botMenu.findFirst({
    where: { id: req.params.id, bot: { userId: req.user.id } },
  });
  if (!menu) return res.status(404).json({ error: 'Menu tidak ditemukan.' });
  const versions = await prisma.publishedConfiguration.findMany({
    where: { botId: menu.botId, kind: 'MENU' },
    orderBy: { version: 'desc' },
    take: 2,
  });
  if (versions.length < 2)
    return res.status(400).json({ error: 'Belum ada versi sebelumnya.' });
  const updated = await prisma.botMenu.update({
    where: { id: menu.id },
    data: { draft: versions[1].config },
  });
  res.json({ menu: updated, restoredVersion: versions[1].version });
});
router.delete('/menus/:id', async (req, res) => {
  const menu = await prisma.botMenu.findFirst({
    where: { id: req.params.id, bot: { userId: req.user.id } },
  });
  if (!menu) return res.status(404).json({ error: 'Menu tidak ditemukan.' });
  await prisma.botMenu.delete({ where: { id: menu.id } });
  await log(
    req.user.id,
    menu.botId,
    'Menu deleted',
    'Konfigurasi menu direset.',
  );
  res.json({ ok: true });
});
router.post('/menus/:id/reset', async (req, res) => {
  const menu = await prisma.botMenu.findFirst({
    where: { id: req.params.id, bot: { userId: req.user.id } },
  });
  if (!menu) return res.status(404).json({ error: 'Menu tidak ditemukan.' });
  const updated = await prisma.botMenu.update({
    where: { id: menu.id },
    data: { draft: menu.publishedConfig },
  });
  res.json({ menu: updated });
});
router.get('/commands', async (req, res) => {
  const bots = await prisma.bot.findMany({
    where: {
      userId: req.user.id,
      ...(req.query.botId ? { id: String(req.query.botId) } : {}),
      ...(req.query.platform ? { type: String(req.query.platform) } : {}),
    },
    select: { id: true },
  });
  const commands = await prisma.botCommand.findMany({
    where: {
      botId: { in: bots.map((b) => b.id) },
      ...(req.query.status === 'enabled'
        ? { enabled: true }
        : req.query.status === 'disabled'
          ? { enabled: false }
          : {}),
    },
    include: { bot: { select: { id: true, name: true, type: true } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ commands });
});
router.post('/commands', async (req, res) => {
  const bot = await owned(req.user.id, String(req.body.botId || ''));
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' });
  const command = String(req.body.command || '')
      .trim()
      .replace(/^[/!.#]+/, '')
      .toLowerCase(),
    response = String(req.body.response || '');
  const permission = String(req.body.permission || 'PUBLIC').toUpperCase(),
    commandType = String(req.body.commandType || 'TEXT').toUpperCase();
  const prefix =
    bot.type === 'TELEGRAM'
      ? '/'
      : String(req.body.prefix ?? bot.settings?.commandPrefix ?? '.');
  if (
    !/^[a-z][a-z0-9_]{0,31}$/.test(command) ||
    response.length > 4000 ||
    !response.trim() ||
    !validPermission.has(permission) ||
    !validCommandType.has(commandType) ||
    prefix.length > 8 ||
    (commandType === 'ACTION' &&
      !['PING', 'SHOW_MENU', 'SHOW_INFO', 'SHOW_STATUS'].includes(
        response.trim().toUpperCase(),
      )) ||
    (bot.type === 'WHATSAPP' && ['IMAGE', 'DOCUMENT'].includes(commandType)) ||
    (['IMAGE', 'DOCUMENT'].includes(commandType) &&
      !/^https:\/\//i.test(response))
  )
    return res.status(400).json({ error: 'Konfigurasi command tidak valid.' });
  try {
    const item = await prisma.botCommand.create({
      data: {
        botId: bot.id,
        command,
        response,
        prefix,
        description: String(req.body.description || '').slice(0, 200),
        permission,
        commandType,
        platform: bot.type,
        enabled: req.body.enabled !== false,
        published: req.body.published === true,
      },
    });
    res.status(201).json({ command: item });
  } catch {
    res.status(409).json({ error: 'Command tersebut sudah ada.' });
  }
});
router.put('/commands/:id', async (req, res) => {
  const existing = await prisma.botCommand.findFirst({
    where: { id: req.params.id, bot: { userId: req.user.id } },
    include: { bot: true },
  });
  if (!existing)
    return res.status(404).json({ error: 'Command tidak ditemukan.' });
  const data = {};
  if (req.body.command !== undefined) {
    data.command = String(req.body.command)
      .trim()
      .replace(/^[/!.#]+/, '')
      .toLowerCase();
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(data.command))
      return res.status(400).json({ error: 'Nama command tidak valid.' });
  }
  if (req.body.response !== undefined) {
    data.response = String(req.body.response);
    if (!data.response.trim() || data.response.length > 4000)
      return res.status(400).json({ error: 'Respons tidak valid.' });
  }
  if (
    req.body.commandType !== undefined &&
    String(req.body.commandType).toUpperCase() === 'ACTION' &&
    !['PING', 'SHOW_MENU', 'SHOW_INFO', 'SHOW_STATUS'].includes(
      String(req.body.response || existing.response)
        .trim()
        .toUpperCase(),
    )
  )
    return res.status(400).json({ error: 'Action tidak terdaftar.' });
  if (
    ['IMAGE', 'DOCUMENT'].includes(
      String(req.body.commandType || existing.commandType).toUpperCase(),
    ) &&
    (existing.bot.type === 'WHATSAPP' ||
      !/^https:\/\//i.test(String(req.body.response || existing.response)))
  )
    return res
      .status(400)
      .json({ error: 'Media hanya mendukung HTTPS di Telegram.' });
  if (req.body.description !== undefined)
    data.description = String(req.body.description).slice(0, 200);
  if (req.body.prefix !== undefined && existing.bot.type === 'WHATSAPP')
    data.prefix = String(req.body.prefix).slice(0, 8);
  if (req.body.permission !== undefined) {
    data.permission = String(req.body.permission).toUpperCase();
    if (!validPermission.has(data.permission))
      return res.status(400).json({ error: 'Permission tidak valid.' });
  }
  if (req.body.commandType !== undefined) {
    data.commandType = String(req.body.commandType).toUpperCase();
    if (!validCommandType.has(data.commandType))
      return res.status(400).json({ error: 'Jenis command tidak valid.' });
  }
  for (const key of ['enabled', 'published'])
    if (req.body[key] !== undefined) {
      if (typeof req.body[key] !== 'boolean')
        return res.status(400).json({ error: 'Status command tidak valid.' });
      data[key] = req.body[key];
    }
  try {
    const command = await prisma.botCommand.update({
      where: { id: existing.id },
      data,
    });
    res.json({ command });
  } catch {
    res.status(409).json({ error: 'Nama command tersebut sudah digunakan.' });
  }
});
router.delete('/commands/:id', async (req, res) => {
  const row = await prisma.botCommand.findFirst({
    where: { id: req.params.id, bot: { userId: req.user.id } },
  });
  if (!row) return res.status(404).json({ error: 'Command tidak ditemukan.' });
  await prisma.botCommand.delete({ where: { id: row.id } });
  await log(req.user.id, row.botId, 'Command deleted', row.command);
  res.json({ ok: true });
});
router.post('/commands/:id/:action', async (req, res) => {
  if (!['enable', 'disable', 'publish', 'test'].includes(req.params.action))
    return res.sendStatus(404);
  const row = await prisma.botCommand.findFirst({
    where: { id: req.params.id, bot: { userId: req.user.id } },
    include: { bot: true },
  });
  if (!row) return res.status(404).json({ error: 'Command tidak ditemukan.' });
  if (req.params.action === 'test') {
    const preview = row.response.replace(
      /\{(pushName|username|number|botName|platform|date|time|args|command|prefix)\}/g,
      (_, k) =>
        ({
          pushName: 'Preview',
          username: 'preview',
          number: '628000000000',
          botName: row.bot.name,
          platform: row.platform,
          date: new Date().toLocaleDateString('id-ID'),
          time: new Date().toLocaleTimeString('id-ID'),
          args: 'contoh argumen',
          command: row.command,
          prefix: row.prefix,
        })[k],
    );
    return res.json({ preview });
  }
  const data =
    req.params.action === 'enable'
      ? { enabled: true }
      : req.params.action === 'disable'
        ? { enabled: false }
        : { published: true };
  const command = await prisma.botCommand.update({
    where: { id: row.id },
    data,
  });
  if (req.params.action === 'publish') {
    const commands = await prisma.botCommand.findMany({
      where: { botId: row.botId, enabled: true, published: true },
      select: {
        command: true,
        prefix: true,
        description: true,
        response: true,
        commandType: true,
        permission: true,
        enabled: true,
      },
    });
    const version =
      (
        await prisma.publishedConfiguration.aggregate({
          where: { botId: row.botId, kind: 'COMMANDS' },
          _max: { version: true },
        })
      )._max.version || 0;
    await prisma.publishedConfiguration.create({
      data: {
        botId: row.botId,
        platform: row.platform,
        kind: 'COMMANDS',
        version: version + 1,
        config: { commands },
      },
    });
  }
  res.json({ command });
});
router.get('/templates', async (req, res) => {
  const [commands, messages] = await Promise.all([
    prisma.commandTemplate.findMany({ where: { userId: req.user.id } }),
    prisma.messageTemplate.findMany({ where: { userId: req.user.id } }),
  ]);
  res.json({ commands, messages });
});
router.post('/templates', async (req, res) => {
  const { kind, name, platform } = req.body;
  if (typeof name !== 'string' || name.trim().length < 1 || name.length > 80)
    return res.status(400).json({ error: 'Nama template tidak valid.' });
  if (platform && !['TELEGRAM', 'WHATSAPP'].includes(platform))
    return res.status(400).json({ error: 'Platform tidak valid.' });
  if (kind === 'command') {
    const command = String(req.body.command || '')
        .replace(/^[/!.#]+/, '')
        .toLowerCase(),
      response = String(req.body.response || '');
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(command) || !response.trim())
      return res.status(400).json({ error: 'Template command tidak valid.' });
    const template = await prisma.commandTemplate.create({
      data: {
        userId: req.user.id,
        name: name.trim(),
        platform,
        command,
        response,
        permission: validPermission.has(req.body.permission)
          ? req.body.permission
          : 'PUBLIC',
        commandType: validCommandType.has(req.body.commandType)
          ? req.body.commandType
          : 'TEXT',
      },
    });
    return res.status(201).json({ template, kind });
  }
  if (kind === 'message') {
    const content = String(req.body.content || '');
    if (!content.trim() || content.length > 4000)
      return res.status(400).json({ error: 'Template pesan tidak valid.' });
    const template = await prisma.messageTemplate.create({
      data: { userId: req.user.id, name: name.trim(), platform, content },
    });
    return res.status(201).json({ template, kind });
  }
  res.status(400).json({ error: 'Jenis template tidak valid.' });
});
router.put('/templates/:id', async (req, res) => {
  const { kind } = req.body;
  if (kind === 'message') {
    const current = await prisma.messageTemplate.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!current) return res.sendStatus(404);
    const template = await prisma.messageTemplate.update({
      where: { id: current.id },
      data: {
        name: String(req.body.name || current.name).slice(0, 80),
        content: String(req.body.content ?? current.content).slice(0, 4000),
      },
    });
    return res.json({ template, kind });
  }
  const current = await prisma.commandTemplate.findFirst({
    where: { id: req.params.id, userId: req.user.id },
  });
  if (!current) return res.sendStatus(404);
  const command = String(req.body.command ?? current.command)
      .replace(/^[/!.#]+/, '')
      .toLowerCase(),
    permission = String(
      req.body.permission ?? current.permission,
    ).toUpperCase(),
    commandType = String(
      req.body.commandType ?? current.commandType,
    ).toUpperCase(),
    response = String(req.body.response ?? current.response);
  if (
    !/^[a-z][a-z0-9_]{0,31}$/.test(command) ||
    !response.trim() ||
    response.length > 4000 ||
    !validPermission.has(permission) ||
    !validCommandType.has(commandType)
  )
    return res.status(400).json({ error: 'Template command tidak valid.' });
  const template = await prisma.commandTemplate.update({
    where: { id: current.id },
    data: {
      name: String(req.body.name || current.name).slice(0, 80),
      command,
      response,
      permission,
      commandType,
    },
  });
  res.json({ template, kind: 'command' });
});
router.delete('/templates/:id', async (req, res) => {
  const kind = String(req.query.kind || 'command');
  const model =
    kind === 'message' ? prisma.messageTemplate : prisma.commandTemplate;
  const current = await model.findFirst({
    where: { id: req.params.id, userId: req.user.id },
  });
  if (!current) return res.sendStatus(404);
  await model.delete({ where: { id: current.id } });
  res.json({ ok: true });
});

app.use('/api', router);
app.post('/api/auth/register', async (req, res) => {
  const username = String(req.body.username || '').trim(),
    email = String(req.body.email || '')
      .trim()
      .toLowerCase(),
    password = String(req.body.password || '');
  if (
    username.length < 2 ||
    username.length > 32 ||
    !/^\S+@\S+\.\S+$/.test(email) ||
    password.length < 8
  )
    return res
      .status(400)
      .json({
        error: 'Periksa nama, email, dan kata sandi (minimal 8 karakter).',
      });
  const bcrypt = (await import('bcryptjs')).default;
  try {
    const user = await prisma.user.create({
      data: { username, email, passwordHash: await bcrypt.hash(password, 12) },
      select: { id: true, username: true, email: true },
    });
    const token = sign(user);
    res.status(201).json({ token, user });
  } catch (e) {
    if (e.code === 'P2002')
      return res.status(409).json({ error: 'Email sudah terdaftar.' });
    throw e;
  }
});
app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body.email || '')
      .trim()
      .toLowerCase(),
    password = String(req.body.password || '');
  const user = await prisma.user.findUnique({ where: { email } });
  const bcrypt = (await import('bcryptjs')).default;
  if (!user || !(await bcrypt.compare(password, user.passwordHash)))
    return res.status(401).json({ error: 'Email atau kata sandi salah.' });
  const { passwordHash, ...safe } = user;
  res.json({
    token: sign(safe, req.body.rememberMe === true),
    user: { id: safe.id, username: safe.username, email: safe.email },
  });
});
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) throw Error();
    socket.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    next(new Error('Unauthorized'));
  }
});
io.on('connection', (socket) => {
  socket.join(`user:${socket.user.id}`);
});
export async function log(userId, botId, action, details) {
  const item = await prisma.activityLog.create({
    data: { userId, botId, action, details },
  });
  io.to(`user:${userId}`).emit('activity:new', item);
  return item;
}
async function owned(userId, id) {
  return prisma.bot.findFirst({
    where: { id, userId },
    include: { telegram: true, whatsapp: true, settings: true, commands: true },
  });
}
async function createWhatsApp(req, method) {
  const { name, phoneNumber } = req.body;
  if (typeof name !== 'string' || name.trim().length < 2)
    return { status: 400, body: { error: 'Nama bot diperlukan.' } };
  if (
    method === 'pairing' &&
    !/^\+?[1-9]\d{7,14}$/.test(String(phoneNumber || ''))
  )
    return {
      status: 400,
      body: { error: 'Nomor harus memakai kode negara, contoh 628123456789.' },
    };
  const bot = await prisma.bot.create({
    data: {
      name: name.trim(),
      type: 'WHATSAPP',
      userId: req.user.id,
      status:
        method === 'qr' ? 'Waiting for QR Scan' : 'Waiting for Pairing Code',
      whatsapp: {
        create: {
          phoneNumber: phoneNumber || null,
          authStateLocation: `${process.env.WHATSAPP_AUTH_DIR || './data/whatsapp'}/${req.user.id}/${Date.now()}`,
        },
      },
      settings: { create: {} },
    },
  });
  await log(
    req.user.id,
    bot.id,
    'WhatsApp dimulai',
    `Metode ${method === 'qr' ? 'QR Code' : 'Pairing Code'}`,
  );
  try {
    await startWhatsApp(bot.id, req.user.id, method, phoneNumber);
    return {
      status: 201,
      body: {
        bot: { id: bot.id, name: bot.name, type: bot.type, status: bot.status },
      },
    };
  } catch (e) {
    await prisma.bot.update({
      where: { id: bot.id },
      data: { status: 'Error' },
    });
    return {
      status: 500,
      body: { error: e.message || 'Gagal memulai Baileys.' },
    };
  }
}
function sign(user, remember = false) {
  if (!process.env.JWT_SECRET) throw Error('JWT_SECRET belum diatur.');
  return jwt.sign({ id: user.id, email: user.email }, process.env.JWT_SECRET, {
    expiresIn: remember ? '30d' : '7d',
  });
}
function decrypt(value) {
  return decryptTelegram(value);
}
async function telegramApi(token, method, body) {
  const result = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  }).then((r) => r.json());
  if (!result.ok)
    throw Error(result.description || `Telegram ${method} gagal.`);
  return result;
}
await restoreWhatsApp();
await restoreTelegram();
server.listen(PORT, () => console.log(`LEO API listening on ${PORT}`));
