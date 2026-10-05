
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';

import qrcode from 'qrcode-terminal';

async function connectToWhatsApp() {
  const { state, saveCreds } =
    await useMultiFileAuthState('./baileys-auth');

  const sock = makeWASocket({
    auth: state,
  });

  let reconnectScheduled = false;

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('Scan this QR code with WhatsApp:');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      console.log('WhatsApp connected!');
    }

    if (connection === 'close' && !reconnectScheduled) {
      const statusCode =
        lastDisconnect?.error?.output?.statusCode;

      const shouldReconnect =
        statusCode !== DisconnectReason.loggedOut;

      console.log('Connection closed:', statusCode);

      if (shouldReconnect) {
        reconnectScheduled = true;
        console.log('Reconnecting in 3 seconds...');

        setTimeout(() => {
          connectToWhatsApp().catch(console.error);
        }, 3000);
      } else {
        console.log(
          'Logged out. Remove ./baileys-auth and scan again.'
        );
      }
    }
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    for (const msg of messages) {
        console.log({
        type,
        fromMe: msg.key.fromMe,
        remoteJid: msg.key.remoteJid,
        participant: msg.key.participant,
        message: msg.message,
        });
    }
    });
}

connectToWhatsApp().catch(console.error);