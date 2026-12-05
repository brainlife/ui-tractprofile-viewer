// Pure helpers and token-file handling for the dev proxy and list-wmc.mjs.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, normalize, sep } from 'node:path';

export const UPSTREAM = 'https://brainlife.io';

export const tokenPath = (env = process.env) => env.BRAINLIFE_JWT_FILE ?? join(homedir(), '.config', 'brainlife', 'jwt');

export const MISSING_TOKEN_HELP = path =>
  `No brainlife token found at ${path}.\n` +
  'Sign in at https://brainlife.io, copy localStorage.jwt from that tab (DevTools console: copy(localStorage.jwt)), then run:\n' +
  '  mkdir -p ~/.config/brainlife && (umask 077; pbpaste > ~/.config/brainlife/jwt)\n' +
  '(pbpaste is macOS; on Linux use xclip -o or wl-paste instead.)\n' +
  '(or set BRAINLIFE_JWT_FILE to another file).';

// Returns the token, or throws an Error whose message is safe to print.
export function readToken(path = tokenPath(), read = readFileSync) {
  let text;
  try { text = read(path, 'utf8'); } catch { throw new Error(MISSING_TOKEN_HELP(path)); }
  const token = text.trim();
  if (!token) throw new Error(MISSING_TOKEN_HELP(path));
  return token;
}

// Same path and query, with at= injected or replaced on viz-file / viz-list requests.
export function rewriteUrl(requestUrl, token) {
  const url = new URL(requestUrl, 'http://local');
  if (/\/viz-(file|list)(\/|$)/.test(url.pathname)) url.searchParams.set('at', token);
  return url.pathname + url.search;
}

export function injectHeaders(headers, token) {
  const out = { ...headers, authorization: `Bearer ${token}` };
  delete out.host; delete out.cookie; delete out.origin; delete out.referer;
  delete out['accept-encoding'];
  return out;
}

// For logs: method, path and status only (never the query, which can carry at=).
export const logLine = (method, requestUrl, status) => `${method} ${new URL(requestUrl, 'http://local').pathname} ${status}`;

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.map': 'application/json', '.nii': 'application/octet-stream', '.gz': 'application/gzip',
};

// Host and Origin checks against DNS rebinding and cross-site requests. Only /api/warehouse/*
// is forwarded (other /api paths are 404), and only same-origin GET/HEAD.
// Returns { ok: true } or { ok: false, status }.
export function isAllowedRequest({ method, host, origin, secFetchSite, path = '/' }, port) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(host)) return { ok: false, status: 403 };
  if (!path.startsWith('/api/')) return { ok: true };
  if (!path.startsWith('/api/warehouse/')) return { ok: false, status: 404 };
  if (origin !== undefined && !hosts.some(h => origin === `http://${h}`)) return { ok: false, status: 403 };
  if (secFetchSite === 'cross-site' || secFetchSite === 'same-site') return { ok: false, status: 403 };
  if (method !== 'GET' && method !== 'HEAD') return { ok: false, status: 405 };
  return { ok: true };
}

// Maps a request URL to a file under root: { status: 200, file } or { status: 400 | 403 }.
export function resolveStaticPath(requestUrl, root) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(requestUrl, 'http://local').pathname); } catch { return { status: 400 }; }
  if (pathname.includes('\0')) return { status: 400 };
  const file = normalize(join(root, pathname));
  if (file !== root && !file.startsWith(root + sep)) return { status: 403 };
  return { status: 200, file };
}

// Streams a file into res: headers go out when the file opens; a read error answers 500
// before that, and destroys the response after it, so the server never crashes.
export function sendFile(res, stream, headers) {
  stream.on('error', () => {
    if (!res.headersSent) { res.writeHead(500); res.end(); } else res.destroy();
  });
  stream.once('open', () => {
    res.writeHead(200, headers);
    stream.pipe(res);
  });
}
