// Web tools for Kestrel: search the web and read a page as text.
const dns = require('node:dns').promises;
const net = require('node:net');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) KSTRL/1.0 Safari/537.36';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', middot: '·', copy: '©', reg: '®', trade: '™', laquo: '«', raquo: '»', bull: '•' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});

function htmlToText(html) {
  return decode(html
    .replace(/<(script|style|noscript|svg|head|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|section|article|li|tr|h[1-6]|pre|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<h([1-6])[^>]*>/gi, (_m, n) => '\n' + '#'.repeat(+n) + ' ')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

// Don't let a page or prompt point Kestrel at this PC or the local network.
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:127.') || v.startsWith('::ffff:10.') || v.startsWith('::ffff:192.168.');
}

async function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('Not a valid URL'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https links can be opened');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.local$|\.internal$/i.test(host)) throw new Error('Local addresses are blocked');
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((r) => r.address);
  if (ips.some(privateIp)) throw new Error('Local and private network addresses are blocked');
  return u;
}

async function fetchUrl(raw, { maxChars = 20000 } = {}) {
  let u = await checkUrl(raw);
  let res;
  for (let hop = 0; hop < 5; hop++) {
    res = await fetch(u, { redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5' }, signal: AbortSignal.timeout(15000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = await checkUrl(new URL(res.headers.get('location'), u).toString()); continue; }
    break;
  }
  if (!res.ok) throw new Error(`The page answered ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (!/text|json|xml|javascript/.test(type)) throw new Error(`Not a text page (${type || 'unknown type'})`);
  const reader = res.body.getReader();
  let buf = '';
  const dec = new TextDecoder();
  while (buf.length < 2_000_000) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); }
  reader.cancel().catch(() => {});
  const title = decode((buf.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim());
  let text = /html/.test(type) ? htmlToText(buf) : buf;
  if (text.length > maxChars) text = text.slice(0, maxChars) + '\n…(truncated)';
  return { url: u.toString(), title, text };
}

// Search: several sources, so one that blocks automated requests (DuckDuckGo often answers with a bot check
// instead of results) doesn't leave Kestrel with nothing. Bing's RSS results come first: plain structured data.
const SEARCH_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BLOCKED = /anomaly-modal|captcha|unusual traffic|are you a robot|bots use duckduckgo/i;

async function get(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { 'user-agent': SEARCH_UA, 'accept-language': 'en-US,en;q=0.9', ...(opts.headers || {}) }, signal: AbortSignal.timeout(12000), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (res.status === 202 || BLOCKED.test(text.slice(0, 20000))) throw new Error('blocked');
  return text;
}

const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')).trim() : ''; };

function parseBingRss(xml) {
  const out = [];
  for (const item of xml.match(/<item>[\s\S]*?<\/item>/g) || []) {
    const url = tag(item, 'link');
    if (/^https?:\/\//.test(url)) out.push({ title: htmlToText(tag(item, 'title')), url, snippet: htmlToText(tag(item, 'description')) });
  }
  return out;
}

// Each result's link, then its snippet: looked for between this link and the next one, so a result without a snippet
// never borrows the next one's.
function blocks(html, linkRe, snippetRe) {
  const links = [...html.matchAll(linkRe)];
  return links.map((m, i) => {
    const rest = html.slice(m.index + m[0].length, i + 1 < links.length ? links[i + 1].index : undefined);
    const sn = rest.match(snippetRe);
    return { title: htmlToText(m[2]), url: ddgUrl(m[1]), snippet: htmlToText(sn ? sn[1] : '') };
  });
}

const parseDdg = (html) => blocks(html, /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, /class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div)>/);
const parseDdgLite = (html) => blocks(html, /<a[^>]+href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/g, /class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/);

function ddgUrl(href) {
  let u = decode(href);
  const uddg = u.match(/[?&]uddg=([^&]+)/);
  if (uddg) u = decodeURIComponent(uddg[1]);
  return u.startsWith('//') ? 'https:' + u : u;
}

const SOURCES = [
  ['Bing', (q) => get(`https://www.bing.com/search?format=rss&setlang=en&q=${encodeURIComponent(q)}`).then(parseBingRss)],
  ['DuckDuckGo', (q) => get('https://html.duckduckgo.com/html/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `q=${encodeURIComponent(q)}&kl=us-en` }).then(parseDdg)],
  ['DuckDuckGo Lite', (q) => get('https://lite.duckduckgo.com/lite/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `q=${encodeURIComponent(q)}` }).then(parseDdgLite)],
];

async function search(query) {
  const q = String(query || '').trim().slice(0, 300);
  if (!q) return [];
  const failed = [];
  for (const [name, run] of SOURCES) {
    try {
      const seen = new Set();
      const results = (await run(q)).filter((r) => r.url && !/duckduckgo\.com\/y\.js|bing\.com\/aclick/.test(r.url) && !seen.has(r.url) && seen.add(r.url)).slice(0, 8);
      if (results.length) return results;
      failed.push(`${name}: no results`);
    } catch (e) { failed.push(`${name}: ${e.message}`); }
  }
  // Every source failed outright (offline, all blocked): say so, instead of a quiet "no results".
  if (failed.every((f) => !/no results$/.test(f))) throw new Error(`no search engine answered (${failed.join('; ')})`);
  return [];
}

module.exports = { fetchUrl, search, htmlToText, parseBingRss, parseDdg, parseDdgLite };
