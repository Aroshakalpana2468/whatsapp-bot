const { makeWASocket, DisconnectReason, downloadMediaMessage } = require('@whiskeysockets/baileys');
const TelegramBot = require('node-telegram-bot-api');
const mongoose = require('mongoose');
const axios = require('axios');
const pino = require('pino');
const { useMongoDBAuthState } = require('./mongoAuth');

// Credentials Directly Added
const MONGODB_URI = "mongodb+srv://aroshaxkalpana_db_user:f2UmQJziBGiTuNCX@cluster0.4a2jzh2.mongodb.net/?appName=Cluster0";
const TELEGRAM_TOKEN = "8237878031:AAE-yzw5LnU21u_lcN35NpOWbwBbVri451g";
const TELEGRAM_GROUP_ID = "-1003985321869";

const telegramBot = new TelegramBot(TELEGRAM_TOKEN, { polling: false });
const messageStore = new Map();

async function startBot() {
    await mongoose.connect(MONGODB_URI);
    console.log('MongoDB Connected!');

    const { state, saveCreds } = await useMongoDBAuthState('session');

    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: true,
        markOnlineOnConnect: false
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const chatId = msg.key.remoteJid;
        const messageId = msg.key.id;

        messageStore.set(messageId, msg);

        const viewOnceMsg = msg.message.viewOnceMessageV2?.message || msg.message.viewOnceMessage?.message;
        if (viewOnceMsg) {
            try {
                const buffer = await downloadMediaMessage(msg, 'buffer', {});
                await telegramBot.sendPhoto(TELEGRAM_GROUP_ID, buffer, {
                    caption: `⚠️ **View Once Photo Received!**\nFrom: ${msg.pushName || 'Unknown'}`
                });
            } catch (err) {
                console.error("View Once Error:", err);
            }
        }

        const textMsg = msg.message.conversation || msg.message.extendedTextMessage?.text || "";
        if (textMsg.includes("tiktok.com")) {
            await sock.sendMessage(chatId, { text: "⏳ TikTok Video එක Download වෙමින් පවතී..." });
            try {
                const res = await axios.get(`https://www.tikwm.com/api/?url=${textMsg}`);
                const videoUrl = res.data?.data?.play;

                if (videoUrl) {
                    await sock.sendMessage(chatId, {
                        video: { url: videoUrl },
                        caption: "✅ Download Complete!"
                    });
                } else {
                    await sock.sendMessage(chatId, { text: "❌ Video එක සොයාගැනීමට නොහැකි විය." });
                }
            } catch (err) {
                await sock.sendMessage(chatId, { text: "❌ Downloader Error එකක් සිදු විය." });
            }
        }
    });

    sock.ev.on('messages.update', async (updates) => {
        for (const update of updates) {
            if (update.update.protocolMessage && update.update.protocolMessage.type === 0) {
                const deletedKey = update.update.protocolMessage.key;
                const originalMsg = messageStore.get(deletedKey.id);

                if (originalMsg) {
                    const sender = originalMsg.pushName || "Unknown User";
                    const deletedText = originalMsg.message.conversation || originalMsg.message.extendedTextMessage?.text;

                    if (deletedText) {
                        await telegramBot.sendMessage(TELEGRAM_GROUP_ID,
                            `🗑️ **Deleted Message!**\n\n**Sender:** ${sender}\n**Message:** ${deletedText}`
                        );
                    }

                    if (originalMsg.message.imageMessage || originalMsg.message.videoMessage) {
                        try {
                            const buffer = await downloadMediaMessage(originalMsg, 'buffer', {});
                            await telegramBot.sendDocument(TELEGRAM_GROUP_ID, buffer, {}, {
                                caption: `🗑️ **Deleted Media Detected!**\n\n**Sender:** ${sender}`
                            });
                        } catch (e) {
                            console.error("Deleted Media Fetch Error:", e);
                        }
                    }
                }
            }
        }
    });

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const shouldReconnect = lastDisconnect.error?.output?.statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.log('✅ WhatsApp Bot Online & Connected!');
        }
    });
}

startBot();
