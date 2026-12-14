// Kestrel Code and Kestrel Bot share this interface. The main process opens Kestrel Bot's window at #bot.
export const BOT = typeof window !== 'undefined' && window.location.hash === '#bot';
export const APP_NAME = BOT ? 'Kestrel Bot' : 'Kestrel Code';

// What a Kestrel Bot agent may reach on this computer. A plain Kestrel Bot chat only gets the web.
export const DEFAULT_ACCESS = { files: 'off', terminal: 'off', web: 'on' };
export const CHAT_ACCESS = { files: 'off', terminal: 'off', web: 'on' };
export const accessOf = (a) => ({ ...DEFAULT_ACCESS, ...(a?.access || {}) });

if (BOT && typeof document !== 'undefined') document.title = APP_NAME; // the window title follows the page's
