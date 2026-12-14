// Kestrel Bot: the same code as Kestrel Code, packaged as its own app.
//   npx electron-builder -c electron-builder.bot.cjs --win
// The packaged package.json says "kestrelFlavor": "bot", which electron/flavor.cjs reads. Kestrel Bot has its own
// version (botVersion in package.json), app id, installer names and data folder, and updates from the
// kestrel-bot release (see electron/updater.cjs).
const pkg = require('./package.json');
const base = JSON.parse(JSON.stringify(pkg.build));

module.exports = {
  ...base,
  appId: 'ai.kstrl.bot',
  productName: 'Kestrel Bot',
  copyright: 'Copyright © 2026 Kestrel',
  directories: { ...base.directories, output: 'release-bot' },
  extraMetadata: {
    name: 'kestrel-bot',
    productName: 'Kestrel Bot',
    version: pkg.botVersion,
    description: 'Kestrel Bot — an AI assistant whose agents can use your files, terminal, the web and your screen.',
    kestrelFlavor: 'bot',
  },
  protocols: [], // kstrl:// links belong to Kestrel Code
  asarUnpack: base.asarUnpack.filter((p) => p !== 'cli/**'),
  files: base.files.filter((f) => f !== 'cli/**'), // no command-line tool in Kestrel Bot
  nsis: { ...base.nsis, shortcutName: 'Kestrel Bot', artifactName: 'Kestrel-Bot-Setup.${ext}' },
  portable: { artifactName: 'Kestrel-Bot-Portable.${ext}' },
  mac: { ...base.mac, category: 'public.app-category.productivity', artifactName: 'Kestrel-Bot-mac-${arch}.${ext}' },
  dmg: { ...base.dmg, title: 'Kestrel Bot', artifactName: 'Kestrel-Bot-mac-${arch}.${ext}' },
  linux: { target: ['dir'], category: 'Utility' },
  publish: [{ provider: 'generic', url: 'https://github.com/KSTRLAI/KSTRL/releases/download/kestrel-bot' }],
};
