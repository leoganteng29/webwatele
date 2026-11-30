import crypto from 'node:crypto';
import TelegramBot from 'node-telegram-bot-api';
import { prisma, io, log } from '../index.js';
const instances = new Map();
const api = (token, method) => `https://api.telegram.org/bot${token}/${method}`;
async function callTelegram(token, method, body = {}) {
  const response = await fetch(api(token, method), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!result.ok)
    throw Error(result.description || `Telegram ${method} gagal.`);
  return result;
}
// Teks menu Telegram ditulis langsung di sini (bukan dari database).
// Format HTML: <b>, <i>, <code>, dst. Jangan tulis '<' atau '&' mentah di dalamnya.
const MENU_TEXT = `<blockquote>Selamat datang di XeroAngel Bot!

/addprem ID HARI - Tambah premium
/delprem ID - Hapus premium
/listprem - Lihat daftar premium</blockquote>`;
const HELP_TEXT = `Gunakan /menu untuk melihat daftar command.`;
const INFO_TEXT = `Informasi bot.`;
const OWNER_TEXT = `Hubungi owner bot.`;
const STATUS_TEXT = `Bot aktif.`;
export function encrypt(text) {
  const key = Buffer.from(process.env.ENCRYPTION_KEY || '', 'hex');
  if (key.length !== 32)
    throw Error('ENCRYPTION_KEY harus berupa 64 karakter hex.');
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv('aes-256-gcm', key, iv),
    data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}.${cipher.getAuthTag().toString('hex')}.${data.toString('hex')}`;
}
export function decrypt(value) {
  const [iv, tag, data] = value.split('.'),
    key = Buffer.from(process.env.ENCRYPTION_KEY || '', 'hex'),
    dec = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
  dec.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([
    dec.update(Buffer.from(data, 'hex')),
    dec.final(),
  ]).toString('utf8');
}
function render(text, ctx) {
  return String(text || '').replace(
    /\{(pushName|username|number|botName|platform|date|time|args|command|prefix)\}/g,
    (_, key) => String(ctx[key] ?? ''),
  );
}
// Semua balasan menu dikirim dengan parse_mode HTML.
const sendHtml = (bot, chatId, text, options = {}) =>
  bot.sendMessage(chatId, text, { ...options, parse_mode: 'HTML' });
// Owner = Telegram user ID yang diisi di web saat bot dihubungkan.
// Fallback ke env TELEGRAM_OWNER_ID hanya untuk bot lama yang belum punya owner.
async function getOwnerId(botId) {
  const session = await prisma.telegramSession.findUnique({
    where: { botId },
    select: { ownerId: true },
  });
  return session?.ownerId || process.env.TELEGRAM_OWNER_ID || null;
}
const isOwnerId = (ownerId, senderId) =>
  Boolean(ownerId && String(senderId) === String(ownerId));
async function isPremium(botId, senderId) {
  const row = await prisma.botPremium.findUnique({
    where: { botId_userId: { botId, userId: String(senderId) } },
  });
  return Boolean(row && row.expiresAt > new Date());
}
// PUBLIC: semua orang. ADMIN/OWNER: hanya owner. PREMIUM: owner atau user premium aktif.
async function checkPermission(botId, permission, senderId) {
  if (permission === 'PUBLIC') return true;
  const owner = isOwnerId(await getOwnerId(botId), senderId);
  if (owner || permission !== 'PREMIUM') return owner;
  return isPremium(botId, senderId);
}
const fmtDate = (date) =>
  date.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
const BUILTIN_COMMANDS = [
  'start',
  'menu',
  'help',
  'info',
  'owner',
  'status',
  'ping',
  'addprem',
  'delprem',
  'listprem',
];
// Pola untuk command custom dari database: /nama, opsional @username bot, lalu argumen.
const COMMAND_PATTERN =
  /^\/([A-Za-z][A-Za-z0-9_]{0,31})(?:@\w+)?(?:\s+([\s\S]*))?$/;
// Pola untuk command bawaan (grup 1 = argumen). Flag 'i' agar /START sama dengan /start.
const commandPattern = (name) =>
  new RegExp(`^\\/${name}(?:@\\w+)?(?:\\s+([\\s\\S]*))?$`, 'i');
function buildContext(msg, row, command, args) {
  return {
    pushName: msg.from?.first_name || '',
    username: msg.from?.username || '',
    number: String(msg.from?.id || ''),
    botName: row.name,
    platform: 'Telegram',
    date: new Date().toLocaleDateString('id-ID'),
    time: new Date().toLocaleTimeString('id-ID'),
    args,
    command,
    prefix: '/',
  };
}
// Menjalankan satu command: cek bot aktif, kirim balasan, lalu catat statistik.
// Jika reply mengembalikan false (misal izin ditolak), statistik tidak dicatat.
async function runCommand(bot, botId, msg, command, rawArgs, reply) {
  const chatId = msg.chat.id;
  try {
    const row = await prisma.bot.findUnique({
      where: { id: botId },
      include: { commands: true, settings: true },
    });
    if (!row?.enabled) return;
    const ctx = buildContext(msg, row, command, (rawArgs || '').trim());
    if ((await reply({ bot, chatId, msg, row, ctx, command })) === false)
      return;
    await prisma.bot.update({
      where: { id: botId },
      data: { messageCount: { increment: 1 } },
    });
    await log(row.userId, botId, 'Command executed', `Telegram /${command}`);
  } catch (e) {
    console.error('Telegram command failed:', e.message);
    await sendHtml(bot, chatId, 'Terjadi kesalahan.').catch(() => {});
  }
}
// Balasan untuk command custom (TEXT, ACTION, MENU, IMAGE, DOCUMENT).
async function replyCustom({ bot, chatId, msg, row, ctx, command }) {
  const custom = row.commands.find(
    (c) =>
      c.platform === 'TELEGRAM' &&
      c.command === command &&
      c.enabled &&
      c.published,
  );
  if (!custom) {
    if (row.settings?.autoReply && row.settings?.fallbackMessage)
      await bot.sendMessage(chatId, render(row.settings.fallbackMessage, ctx));
    return;
  }
  if (!(await checkPermission(row.id, custom.permission, msg.from?.id))) {
    await bot.sendMessage(
      chatId,
      'Anda tidak memiliki izin untuk command ini.',
    );
    await log(row.userId, row.id, 'Permission denied', `Telegram /${command}`);
    return false;
  }
  const responseType = custom.commandType || 'TEXT';
  const response = render(custom.response, ctx);
  if (responseType === 'ACTION') {
    const action = response.trim().toUpperCase();
    if (action === 'PING') return bot.sendMessage(chatId, 'Pong!');
    const menuText = {
      SHOW_INFO: INFO_TEXT,
      SHOW_STATUS: STATUS_TEXT,
      SHOW_MENU: MENU_TEXT,
    }[action];
    if (menuText === undefined)
      return bot.sendMessage(chatId, 'Action tidak terdaftar.');
    return sendHtml(bot, chatId, menuText);
  }
  if (responseType === 'IMAGE' || responseType === 'DOCUMENT') {
    const media = new URL(response);
    if (media.protocol !== 'https:')
      throw Error('Media harus menggunakan HTTPS.');
    if (responseType === 'IMAGE') await bot.sendPhoto(chatId, response);
    else await bot.sendDocument(chatId, response);
  } else if (responseType === 'MENU') {
    await sendHtml(bot, chatId, MENU_TEXT);
  } else await bot.sendMessage(chatId, response);
}
// Mendaftarkan semua command Telegram memakai bot.onText.
function registerCommands(bot, botId) {
  const builtin = (name, reply) =>
    bot.onText(commandPattern(name), (msg, match) =>
      runCommand(bot, botId, msg, name, match[1], reply),
    );
  builtin('start', ({ chatId }) => sendHtml(bot, chatId, MENU_TEXT));
  builtin('menu', ({ chatId }) => sendHtml(bot, chatId, MENU_TEXT));
  builtin('help', ({ chatId }) => sendHtml(bot, chatId, HELP_TEXT));
  builtin('info', ({ chatId }) => sendHtml(bot, chatId, INFO_TEXT));
  builtin('owner', ({ chatId }) => sendHtml(bot, chatId, OWNER_TEXT));
  builtin('status', ({ chatId }) => sendHtml(bot, chatId, STATUS_TEXT));
  builtin('ping', ({ chatId }) => bot.sendMessage(chatId, 'Pong!'));

  // Command khusus owner: pengirim harus sama dengan owner yang diisi di web.
  const ownerBuiltin = (name, reply) =>
    builtin(name, async (c) => {
      if (!isOwnerId(await getOwnerId(botId), c.msg.from?.id)) {
        await sendHtml(bot, c.chatId, 'Anda tidak memiliki izin untuk command ini.');
        return false;
      }
      return reply(c);
    });

  // Format ID Telegram (angka 5–20 digit).
  const DB_ID = /^\d{5,20}$/;

  // Premium per user. Masa aktif ditambah dari sisa masa aktif (jika masih aktif) atau dari sekarang.
  const PREM_ARGS = /^(\d{5,20})\s+(\d{1,4})$/;
  ownerBuiltin('addprem', async ({ chatId, ctx }) => {
    const m = ctx.args.match(PREM_ARGS);
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 3650)
      return sendHtml(bot, chatId, `Format: /addprem ID HARI\nHARI antara 1–3650.`);
    const userId = m[1];
    const now = new Date();
    const current = await prisma.botPremium.findUnique({
      where: { botId_userId: { botId, userId } },
    });
    const base = current && current.expiresAt > now ? current.expiresAt : now;
    const expiresAt = new Date(base.getTime() + Number(m[2]) * 86400000);
    await prisma.botPremium.upsert({
      where: { botId_userId: { botId, userId } },
      create: { botId, userId, expiresAt },
      update: { expiresAt },
    });
    return sendHtml(bot, chatId, `Premium untuk ${userId} aktif sampai ${fmtDate(expiresAt)}.`);
  });
  ownerBuiltin('delprem', async ({ chatId, ctx }) => {
    const id = ctx.args;
    if (!DB_ID.test(id))
      return sendHtml(bot, chatId, `Format: /delprem ID\nID harus angka 5–20 digit.`);
    const { count } = await prisma.botPremium.deleteMany({
      where: { botId, userId: id },
    });
    return sendHtml(
      bot,
      chatId,
      count ? `Premium untuk ${id} dihapus.` : `ID ${id} tidak punya premium.`,
    );
  });
  ownerBuiltin('listprem', async ({ chatId }) => {
    const rows = await prisma.botPremium.findMany({
      where: { botId, expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: 'asc' },
      take: 200,
    });
    if (!rows.length) return sendHtml(bot, chatId, `Belum ada premium aktif.`);
    const list = rows
      .map((r, i) => `${i + 1}. ${r.userId} — sampai ${fmtDate(r.expiresAt)}`)
      .join('\n');
    return sendHtml(bot, chatId, `Premium aktif (${rows.length}):\n${list}`);
  });
  // Command custom dari database. Command bawaan dilewati karena sudah ditangani di atas.
  bot.onText(COMMAND_PATTERN, (msg, match) => {
    const command = match[1].toLowerCase();
    if (BUILTIN_COMMANDS.includes(command)) return;
    return runCommand(bot, botId, msg, command, match[2], replyCustom);
  });
}
export async function setupInstance(botId, token) {
  if (instances.has(botId)) return instances.get(botId);
  const bot = new TelegramBot(token, { polling: false, webHook: false });
  // Keep v1 onText/processUpdate dispatch while using Node fetch for outbound calls; the legacy request transport is not invoked.
  bot.sendMessage = (chatId, text, options = {}) =>
    callTelegram(token, 'sendMessage', { chat_id: chatId, text, ...options });
  bot.sendPhoto = (chatId, photo, options = {}) =>
    callTelegram(token, 'sendPhoto', { chat_id: chatId, photo, ...options });
  bot.sendDocument = (chatId, document, options = {}) =>
    callTelegram(token, 'sendDocument', {
      chat_id: chatId,
      document,
      ...options,
    });
  registerCommands(bot, botId);
  bot.on('polling_error', (e) =>
    console.error('Telegram client error:', e.message),
  );
  instances.set(botId, bot);
  return bot;
}
export async function telegramConnect(userId, name, token, ownerId) {
  if (token.length < 20 || token.length > 256)
    throw Error('Token Telegram tidak valid.');
  if (!/^\d{5,20}$/.test(ownerId))
    throw Error('Owner Telegram ID harus berupa angka 5–20 digit.');
  const me = await fetch(api(token, 'getMe')).then((r) => r.json());
  if (!me.ok) throw Error('Telegram menolak token ini.');
  if (!process.env.PUBLIC_API_URL)
    throw Error(
      'PUBLIC_API_URL HTTPS diperlukan agar webhook Telegram bisa diaktifkan.',
    );
  const bot = await prisma.bot.create({
    data: {
      name: name.trim().slice(0, 60) || me.result.username,
      type: 'TELEGRAM',
      userId,
      status: 'Connecting',
      settings: { create: {} },
    },
  });
  try {
    const secret = crypto.randomBytes(24).toString('hex'),
      webhookUrl = `${process.env.PUBLIC_API_URL.replace(/\/$/, '')}/api/telegram/webhook/${bot.id}`;
    const result = await fetch(api(token, 'setWebhook'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: ['message', 'callback_query'],
      }),
    }).then((r) => r.json());
    if (!result.ok)
      throw Error(
        result.description || 'Webhook Telegram gagal dikonfigurasi.',
      );
    await prisma.telegramSession.create({
      data: {
        botId: bot.id,
        encryptedToken: encrypt(token),
        webhookUrl,
        webhookSecret: encrypt(secret),
        ownerId,
      },
    });
    await setupInstance(bot.id, token);
    const updated = await prisma.bot.update({
      where: { id: bot.id },
      data: { status: 'Connected' },
    });
    await log(
      userId,
      bot.id,
      'Telegram terhubung',
      `@${me.result.username} siap menerima update.`,
    );
    io.to(`user:${userId}`).emit('bot:status', {
      botId: bot.id,
      status: 'Connected',
    });
    return updated;
  } catch (e) {
    instances.delete(bot.id);
    await prisma.bot.delete({ where: { id: bot.id } });
    throw e;
  }
}
export async function restoreTelegram() {
  const rows = await prisma.telegramSession
    .findMany({ where: { bot: { enabled: true } }, include: { bot: true } })
    .catch(() => []);
  for (const row of rows) {
    try {
      await setupInstance(row.botId, decrypt(row.encryptedToken));
    } catch (e) {
      console.error('Telegram restore failed:', e.message);
    }
  }
}
export async function handleTelegramWebhook(req, res) {
  const session = await prisma.telegramSession.findUnique({
    where: { botId: req.params.botId },
  });
  if (!session) return res.sendStatus(404);
  let secret;
  try {
    secret = decrypt(session.webhookSecret);
  } catch {
    return res.sendStatus(403);
  }
  if (req.get('x-telegram-bot-api-secret-token') !== secret)
    return res.sendStatus(403);
  const bot = instances.get(session.botId);
  if (!bot) return res.sendStatus(503);
  res.sendStatus(200);
  try {
    bot.processUpdate(req.body);
  } catch (e) {
    console.error('Telegram update dispatch failed:', e.message);
  }
}
export async function sendTelegram(botId, to, text) {
  const session = await prisma.telegramSession.findUnique({ where: { botId } });
  if (!session) throw Error('Token Telegram belum terhubung.');
  const result = await fetch(
    api(decrypt(session.encryptedToken), 'sendMessage'),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: to, text }),
    },
  ).then((r) => r.json());
  if (!result.ok) throw Error(result.description || 'Pesan tidak terkirim.');
}
