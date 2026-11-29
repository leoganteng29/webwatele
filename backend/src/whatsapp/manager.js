import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma, io, log } from '../index.js';
const sessions=new Map();
export async function startWhatsApp(botId,userId,method,phoneNumber){
 const row=await prisma.whatsAppSession?.findUnique?.({where:{botId}}).catch(()=>null);
 const session=await prisma.whatsAppSession.findUnique({where:{botId}});
 const authDir=session.authStateLocation;await fs.mkdir(authDir,{recursive:true});
 const {default:makeWASocket,useMultiFileAuthState,DisconnectReason}=await import('@whiskeysockets/baileys');
 const {state,saveCreds}=await useMultiFileAuthState(authDir);
 const sock=makeWASocket({auth:state,printQRInTerminal:false,browser:['LEO BOT CONNECTOR','Chrome','1.0.0'],markOnlineOnConnect:false});
 sessions.set(botId,{sock,userId,authDir});
 await prisma.bot.update({where:{id:botId},data:{status:method==='qr'?'Waiting for QR Scan':'Waiting for Pairing Code'}});
 io.to(`user:${userId}`).emit('bot:status',{botId,status:method==='qr'?'Waiting for QR Scan':'Waiting for Pairing Code'});
 if(method==='pairing')setTimeout(async()=>{try{if(state.creds.registered)return;const code=await sock.requestPairingCode(String(phoneNumber).replace(/\D/g,''));io.to(`user:${userId}`).emit('whatsapp:pairing',{botId,code});}catch(e){await prisma.bot.update({where:{id:botId},data:{status:'Error'}}).catch(()=>{});io.to(`user:${userId}`).emit('bot:error',{botId,message:e.message});}},1800);
 sock.ev.on('creds.update',saveCreds);
 sock.ev.on('connection.update',async update=>{
  const {connection,lastDisconnect,qr}=update;
  if(qr){const QRCode=(await import('qrcode')).default;const dataUrl=await QRCode.toDataURL(qr);io.to(`user:${userId}`).emit('whatsapp:qr',{botId,dataUrl});await prisma.bot.update({where:{id:botId},data:{status:'Waiting for QR Scan'}});}
  if(connection==='open'){await prisma.bot.update({where:{id:botId},data:{status:'Connected'}});await prisma.whatsAppSession.update({where:{botId},data:{connectionStatus:'Connected'}});io.to(`user:${userId}`).emit('bot:status',{botId,status:'Connected'});await log(userId,botId,'WhatsApp terhubung','Koneksi Baileys aktif.');}
  if(connection==='close'){
   const code=lastDisconnect?.error?.output?.statusCode,loggedOut=code===DisconnectReason.loggedOut;
   await prisma.bot.update({where:{id:botId},data:{status:loggedOut?'Logged Out':'Reconnecting'}}).catch(()=>{});await prisma.whatsAppSession.update({where:{botId},data:{connectionStatus:loggedOut?'Logged Out':'Reconnecting'}}).catch(()=>{});io.to(`user:${userId}`).emit('bot:status',{botId,status:loggedOut?'Logged Out':'Reconnecting'});
   if(!loggedOut&&sessions.has(botId))setTimeout(()=>startWhatsApp(botId,userId,'qr').catch(()=>{}),3000);else sessions.delete(botId);
  }
 });
 sock.ev.on('messages.upsert',async({messages,type})=>{if(type!=='notify')return;for(const msg of messages){if(!msg.message||msg.key.fromMe)continue;const text=msg.message.conversation||msg.message.extendedTextMessage?.text||'';await prisma.bot.update({where:{id:botId},data:{messageCount:{increment:1}}}).catch(()=>{});io.to(`user:${userId}`).emit('message:new',{botId,type:'WHATSAPP',text,from:msg.key.remoteJid});await log(userId,botId,'Pesan masuk',text.slice(0,140));const bot=await prisma.bot.findUnique({where:{id:botId},include:{commands:true,settings:true}});let reply=null;if(text.startsWith('!')||text.startsWith('/'))reply=bot.commands.find(c=>c.command===text.slice(1).split(/[ @]/)[0].trim().toLowerCase())?.response;if(!reply&&bot.settings?.autoReply)reply=bot.settings.fallbackMessage;if(reply)await sock.sendMessage(msg.key.remoteJid,{text:reply});}});
 return sock;
}
export async function stopWhatsApp(botId,logout=true){const current=sessions.get(botId);if(current){sessions.delete(botId);if(logout){await current.sock.logout().catch(()=>{});await fs.rm(current.authDir,{recursive:true,force:true});}else current.sock.end(undefined);}await prisma.bot.update({where:{id:botId},data:{status:'Disconnected'}}).catch(()=>{});await prisma.whatsAppSession.update({where:{botId},data:{connectionStatus:logout?'Logged Out':'Disconnected'}}).catch(()=>{});}
export async function sendWhatsApp(botId,to,text){const current=sessions.get(botId);if(!current)throw Error('Sesi WhatsApp tidak aktif.');const jid=String(to).includes('@')?String(to):`${String(to).replace(/\D/g,'')}@s.whatsapp.net`;await current.sock.sendMessage(jid,{text});}
export async function restoreWhatsApp(){const items=await prisma.whatsAppSession.findMany({where:{connectionStatus:{not:'Logged Out'},bot:{enabled:true}},include:{bot:true}}).catch(()=>[]);for(const item of items)startWhatsApp(item.botId,item.bot.userId,'qr').catch(async e=>{await prisma.bot.update({where:{id:item.botId},data:{status:'Error'}}).catch(()=>{});console.error('WhatsApp restore:',e.message);});}
