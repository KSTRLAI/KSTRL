// Which app this build is. The same code ships as two apps:
//  • Command — the AI coding app.
//  • Command Bot — a general assistant whose agents can use your files, terminal, the web and your screen.
// Command Bot's installer sets "kestrelFlavor": "bot" in its package.json (electron-builder.bot.cjs);
// in development, KSTRL_FLAVOR=bot does the same.
let pkg = {};
try { pkg = require('../package.json'); } catch {}
const BOT = process.env.KSTRL_FLAVOR === 'bot' || pkg.kestrelFlavor === 'bot';

module.exports = {
  BOT,
  NAME: BOT ? 'Command Bot' : 'Command',
  DATA_DIR: BOT ? 'Kestrel Bot' : 'KSTRL', // each app keeps its own settings, chats and logins (folder names from before the rename to Command, kept so nothing is lost)
  APP_ID: BOT ? 'ai.kstrl.bot' : 'ai.kstrl.app',
};
