// Command and Command Bot share this interface. The main process opens Command Bot's window at #bot.
export const BOT = typeof window !== 'undefined' && window.location.hash === '#bot';
export const APP_NAME = BOT ? 'Command Bot' : 'Command';

// What a Command Bot agent may reach on this computer. A plain Command Bot chat only gets the web.
export const DEFAULT_ACCESS = { files: 'off', terminal: 'off', web: 'on' };
export const CHAT_ACCESS = { files: 'off', terminal: 'off', web: 'on' };
export const accessOf = (a) => ({ ...DEFAULT_ACCESS, ...(a?.access || {}) });

if (BOT && typeof document !== 'undefined') document.title = APP_NAME; // the window title follows the page's
