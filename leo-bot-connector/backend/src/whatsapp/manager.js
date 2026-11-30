import fs from 'node:fs/promises';
import { prisma, io, log } from '../index.js';
const sessions = new Map(),
  pendingMenus = new Map(),
  starting = new Set();
const defaults = (name) => ({
  title: name,
  subtitle: 'Selamat datang!',
  welcomeMessage: 'Selamat datang!',
  mainMenuDescription: 'Silakan pilih menu:',
  helpMessage: 'Gunakan prefix bot diikuti nama command.',
  ownerMessage: 'Hubungi owner bot.',
  informationMessage: 'Informasi bot.',
  productMessage: 'Daftar produk.',
  statusMessage: 'Bot aktif.',
  unknownCommandMessage: 'Command tidak dikenal.',
  footerMessage: 'LEO BOT CONNECTOR',
  maintenanceMessage: 'Bot sedang maintenance.',
  buttons: ['INFORMASI', 'OWNER', 'PRODUK', 'BANTUAN', 'STATUS BOT'].map(
    (name, i) => ({
      id: `default_${i}`,
      name,
      emoji: ['ℹ️', '👤', '🛍️', '❓', '🟢'][i],
      number: String(i + 1),
      responseText: [
        'Informasi bot.',
        'Hubungi owner bot.',
        'Daftar produk.',
        'Gunakan bantuan command.',
        'Bot aktif.',
      ][i],
      enabled: true,
      permission: 'PUBLIC',
    }),
  ),
});
function render(text, ctx) {
  return String(text || '').replace(
    /\{(pushName|username|number|botName|platform|date|time|args|command|prefix)\}/g,
    (_, k) => String(ctx[k] ?? ''),
  );
}
function authorized(permission, sender) {
  if (permission === 'PUBLIC') return true;
  const expected = process.env.WHATSAPP_OWNER_ID;
  return Boolean(
    expected && String(sender).split('@')[0] === expected.replace(/\D/g, ''),
  );
}
export async function startWhatsApp(botId, userId, method, phoneNumber) {
  if (starting.has(botId)) return sessions.get(botId)?.sock;
  starting.add(botId);
  try {
    const session = await prisma.whatsAppSession.findUnique({
      where: { botId },
    });
    if (!session) throw Error('Sesi WhatsApp tidak ditemukan.');
    const authDir = session.authStateLocation;
    await fs.mkdir(authDir, { recursive: true });
    const {
      default: makeWASocket,
      useMultiFileAuthState,
      DisconnectReason,
    } = await import('@whiskeysockets/baileys');
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    const sock = makeWASocket({
      auth: state,
      printQRInTerminal: false,
      browser: ['LEO BOT CONNECTOR', 'Chrome', '1.0.0'],
      markOnlineOnConnect: false,
    });
    sessions.set(botId, { sock, userId, authDir });
    await prisma.bot.update({
      where: { id: botId },
      data: {
        status:
          method === 'qr' ? 'Waiting for QR Scan' : 'Waiting for Pairing Code',
      },
    });
    io.to(`user:${userId}`).emit('bot:status', {
      botId,
      status:
        method === 'qr' ? 'Waiting for QR Scan' : 'Waiting for Pairing Code',
    });
    if (method === 'pairing')
      setTimeout(async () => {
        try {
          if (!state.creds.registered) {
            const code = await sock.requestPairingCode(
              String(phoneNumber || '').replace(/\D/g, ''),
            );
            io.to(`user:${userId}`).emit('whatsapp:pairing', { botId, code });
          }
        } catch (e) {
          await prisma.bot
            .update({ where: { id: botId }, data: { status: 'Error' } })
            .catch(() => {});
          io.to(`user:${userId}`).emit('bot:error', {
            botId,
            message: 'Gagal meminta kode pairing.',
          });
        }
      }, 1800);
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async (update) => {
      try {
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
          const QRCode = (await import('qrcode')).default;
          io.to(`user:${userId}`).emit('whatsapp:qr', {
            botId,
            dataUrl: await QRCode.toDataURL(qr),
          });
          await prisma.bot.update({
            where: { id: botId },
            data: { status: 'Waiting for QR Scan' },
          });
        }
        if (connection === 'open') {
          await prisma.bot.update({
            where: { id: botId },
            data: { status: 'Connected' },
          });
          await prisma.whatsAppSession.update({
            where: { botId },
            data: { connectionStatus: 'Connected' },
          });
          io.to(`user:${userId}`).emit('bot:status', {
            botId,
            status: 'Connected',
          });
          await log(
            userId,
            botId,
            'WhatsApp terhubung',
            'Koneksi Baileys aktif.',
          );
        }
        if (connection === 'close') {
          const code = lastDisconnect?.error?.output?.statusCode,
            loggedOut = code === DisconnectReason.loggedOut;
          if (sessions.get(botId)?.sock !== sock) return;
          await prisma.bot
            .update({
              where: { id: botId },
              data: { status: loggedOut ? 'Logged Out' : 'Reconnecting' },
            })
            .catch(() => {});
          await prisma.whatsAppSession
            .update({
              where: { botId },
              data: {
                connectionStatus: loggedOut ? 'Logged Out' : 'Reconnecting',
              },
            })
            .catch(() => {});
          io.to(`user:${userId}`).emit('bot:status', {
            botId,
            status: loggedOut ? 'Logged Out' : 'Reconnecting',
          });
          if (!loggedOut) {
            sessions.delete(botId);
            setTimeout(
              () =>
                startWhatsApp(botId, userId, 'qr').catch((e) =>
                  console.error('WhatsApp reconnect:', e.message),
                ),
              3000,
            );
          } else sessions.delete(botId);
        }
      } catch (e) {
        console.error('WhatsApp connection update failed:', e.message);
      }
    });
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        if (!msg.message || msg.key.fromMe) continue;
        const chatId = msg.key.remoteJid;
        if (!chatId || chatId.endsWith('@g.us')) continue;
        const raw =
          msg.message.conversation ||
          msg.message.extendedTextMessage?.text ||
          '';
        if (!raw.trim()) continue;
        await prisma.bot
          .update({
            where: { id: botId },
            data: { messageCount: { increment: 1 } },
          })
          .catch(() => {});
        io.to(`user:${userId}`).emit('message:new', {
          botId,
          type: 'WHATSAPP',
          text: raw,
          from: chatId,
        });
        await log(userId, botId, 'Pesan masuk', raw.slice(0, 140)).catch((e) =>
          console.error('WhatsApp log failed:', e.message),
        );
        try {
          const bot = await prisma.bot.findUnique({
            where: { id: botId },
            include: { commands: true, settings: true, menu: true },
          });
          if (!bot?.enabled) continue;
          const menu = bot.menu?.publishedConfig || defaults(bot.name),
            sender = msg.pushName || '',
            number = chatId.split('@')[0],
            ctxBase = {
              pushName: sender,
              username: sender,
              number,
              botName: bot.name,
              platform: 'WhatsApp',
              date: new Date().toLocaleDateString('id-ID'),
              time: new Date().toLocaleTimeString('id-ID'),
            };
          const pendingKey = `${botId}:${chatId}`,
            pending = pendingMenus.get(pendingKey);
          if (pending) {
            if (Date.now() > pending.expiresAt) pendingMenus.delete(pendingKey);
            else {
              const choice = raw.trim().toLocaleLowerCase(),
                button = (pending.buttons || []).find(
                  (b) =>
                    String(b.number || b.position + 1) === choice ||
                    b.name.toLocaleLowerCase() === choice ||
                    `${b.emoji || ''} ${b.name}`.trim().toLocaleLowerCase() ===
                      choice,
                );
              if (button) {
                pendingMenus.delete(pendingKey);
                if (!authorized(button.permission || 'PUBLIC', number)) {
                  await sock.sendMessage(chatId, {
                    text: 'Anda tidak memiliki izin untuk menu ini.',
                  });
                  continue;
                }
                await sock.sendMessage(chatId, {
                  text: render(button.responseText || '', {
                    ...ctxBase,
                    args: '',
                    command: button.name,
                    prefix: pending.prefix,
                  }),
                });
                continue;
              }
              if (/^\d+$/.test(choice)) {
                await sock.sendMessage(chatId, {
                  text: 'Pilihan menu tidak tersedia. Kirim menu untuk melihat daftar lagi.',
                });
                continue;
              }
              pendingMenus.delete(pendingKey);
            }
          }
          const prefix = bot.settings?.commandPrefix ?? '.';
          let command = '',
            args = '';
          if (prefix) {
            if (!raw.startsWith(prefix)) continue;
            const rest = raw.slice(prefix.length).trim();
            if (!rest) continue;
            [command, ...args] = rest.split(/\s+/);
            args = args.join(' ');
          } else {
            const [first, ...tail] = raw.trim().split(/\s+/);
            command = first;
            args = tail.join(' ');
          }
          command = command.toLowerCase();
          const ctx = { ...ctxBase, args, command, prefix };
          let reply = null;
          switch (command) {
            case 'menu': {
              const enabled = (menu.buttons || [])
                .filter((b) => b.enabled)
                .sort((a, b) => a.position - b.position);
              pendingMenus.set(pendingKey, {
                buttons: enabled,
                prefix,
                expiresAt: Date.now() + 120000,
              });
              const lines = enabled.map((b, i) =>
                `${b.number || i + 1}. ${b.emoji || ''} ${b.name}`.trim(),
              );
              const header =
                menu.theme === 'xero'
                  ? menu.title || bot.name
                  : `╭━━━「 ${menu.title || bot.name} 」━━━╮`;
              reply = `${header}\n┃\n┃ ${render(menu.subtitle || '', ctx)}\n┃\n┃ ${render(menu.welcomeMessage, ctx)}\n┃\n┃ ${render(menu.mainMenuDescription, ctx)}\n┃\n${lines.map((line) => `┃ ${line}`).join('\n')}\n┃\n╰━━━━━━━━━━━━━━╯\n${render(menu.footerMessage || '', ctx)}`;
              break;
            }
            case 'ping':
              reply = 'Pong!';
              break;
            case 'help':
              reply = render(menu.helpMessage, ctx);
              break;
            case 'info':
              reply = render(menu.informationMessage, ctx);
              break;
            case 'owner':
              reply = render(menu.ownerMessage, ctx);
              break;
            case 'status':
              reply = render(menu.statusMessage, ctx);
              break;
            default: {
              const custom = bot.commands.find(
                (c) =>
                  c.platform === 'WHATSAPP' &&
                  c.command === command &&
                  c.prefix === prefix &&
                  c.enabled &&
                  c.published,
              );
              if (custom) {
                if (!authorized(custom.permission, number)) {
                  await sock.sendMessage(chatId, {
                    text: 'Anda tidak memiliki izin untuk command ini.',
                  });
                  await log(
                    userId,
                    botId,
                    'Permission denied',
                    `WhatsApp ${prefix}${command}`,
                  );
                  continue;
                }
                reply = render(custom.response, ctx);
                if (custom.commandType === 'MENU') {
                  const enabled = (menu.buttons || [])
                    .filter((b) => b.enabled)
                    .sort((a, b) => a.position - b.position);
                  pendingMenus.set(pendingKey, {
                    buttons: enabled,
                    prefix,
                    expiresAt: Date.now() + 120000,
                  });
                  reply = `${render(menu.mainMenuDescription, ctx)}\n${enabled.map((b, i) => `${b.number || i + 1}. ${b.emoji || ''} ${b.name}`.trim()).join('\n')}`;
                }
                if (custom.commandType === 'ACTION')
                  reply =
                    {
                      PING: 'Pong!',
                      SHOW_INFO: render(menu.informationMessage, ctx),
                      SHOW_STATUS: render(menu.statusMessage, ctx),
                      SHOW_MENU: render(menu.mainMenuDescription, ctx),
                    }[reply.trim().toUpperCase()] || 'Action tidak terdaftar.';
                if (['IMAGE', 'DOCUMENT'].includes(custom.commandType))
                  reply =
                    'Media dari URL belum diaktifkan untuk sesi WhatsApp ini.';
              }
              break;
            }
          }
          if (reply) await sock.sendMessage(chatId, { text: reply });
          else if (bot.settings?.autoReply && bot.settings?.fallbackMessage)
            await sock.sendMessage(chatId, {
              text: render(
                menu.unknownCommandMessage || bot.settings.fallbackMessage,
                ctx,
              ),
            });
          if (reply)
            await log(
              userId,
              botId,
              'Command executed',
              `WhatsApp ${prefix}${command}`,
            );
        } catch (e) {
          console.error('WhatsApp message handler failed:', e.message);
          await sock
            .sendMessage(chatId, { text: 'Maaf, command gagal diproses.' })
            .catch(() => {});
        }
      }
    });
    return sock;
  } finally {
    starting.delete(botId);
  }
}
export async function stopWhatsApp(botId, logout = true) {
  const current = sessions.get(botId);
  if (current) {
    sessions.delete(botId);
    if (logout) {
      await current.sock.logout().catch(() => {});
      await fs.rm(current.authDir, { recursive: true, force: true });
    } else current.sock.end(undefined);
  }
  await prisma.bot
    .update({ where: { id: botId }, data: { status: 'Disconnected' } })
    .catch(() => {});
  await prisma.whatsAppSession
    .update({
      where: { botId },
      data: { connectionStatus: logout ? 'Logged Out' : 'Disconnected' },
    })
    .catch(() => {});
}
export async function sendWhatsApp(botId, to, text) {
  const current = sessions.get(botId);
  if (!current) throw Error('Sesi WhatsApp tidak aktif.');
  const jid = String(to).includes('@')
    ? String(to)
    : `${String(to).replace(/\D/g, '')}@s.whatsapp.net`;
  await current.sock.sendMessage(jid, { text });
}
export async function restoreWhatsApp() {
  const items = await prisma.whatsAppSession
    .findMany({
      where: {
        connectionStatus: { not: 'Logged Out' },
        bot: { enabled: true },
      },
      include: { bot: true },
    })
    .catch(() => []);
  for (const item of items)
    startWhatsApp(item.botId, item.bot.userId, 'qr').catch(async (e) => {
      await prisma.bot
        .update({ where: { id: item.botId }, data: { status: 'Error' } })
        .catch(() => {});
      console.error('WhatsApp restore:', e.message);
    });
}
