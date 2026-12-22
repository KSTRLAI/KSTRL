// Which app this build is. The same code ships as two apps:
//  • Kestrel — the AI coding app.
//  • Kestrel Bot — a general assistant whose agents can use your files, terminal, the web and your screen.
// Kestrel Bot's installer sets "kestrelFlavor": "bot" in its package.json (electron-builder.bot.cjs);
// in development, KSTRL_FLAVOR=bot does the same.
let pkg = {};
try { pkg = require('../package.json'); } catch {}
const BOT = process.env.KSTRL_FLAVOR === 'bot' || pkg.kestrelFlavor === 'bot';

module.exports = {
  BOT,
  NAME: BOT ? 'Kestrel Bot' : 'Kestrel',
  DATA_DIR: BOT ? 'Kestrel Bot' : 'KSTRL', // each app keeps its own settings, chats and logins (folder names kept from earlier versions, so nothing is lost)
  APP_ID: BOT ? 'ai.kstrl.bot' : 'ai.kstrl.app',
};
