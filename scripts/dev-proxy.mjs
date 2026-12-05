#!/usr/bin/env node
// Local dev server: serves this repo and forwards /api/* to https://brainlife.io/api/* with the token injected
// server-side (from BRAINLIFE_JWT_FILE or ~/.config/brainlife/jwt), so the token never reaches a page, URL or log.
// Usage: node scripts/dev-proxy.mjs   then open http://127.0.0.1:8003/scripts/real.html?dataset=<id>
import http from 'node:http';
import https from 'node:https';
import { createReadStream, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIME, UPSTREAM, injectHeaders, logLine, readToken, rewriteUrl, tokenPath } from './proxy-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 8003);

let token;
try { token = readToken(tokenPath()); } catch (error) { console.error(error.message); process.exit(1); }

function serveStatic(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname);
  let file = normalize(join(root, pathname));
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return 403; }
  try { if (statSync(file).isDirectory()) file = join(file, 'index.html'); statSync(file); } catch { res.writeHead(404).end('Not found'); return 404; }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
  createReadStream(file).pipe(res);
  return 200;
}

function proxy(req, res) {
  const upstream = https.request(UPSTREAM + rewriteUrl(req.url, token), { method: req.method, headers: injectHeaders(req.headers, token) }, up => {
    const headers = { 'Cache-Control': 'no-store' };
    for (const h of ['content-type', 'content-length', 'content-encoding']) if (up.headers[h]) headers[h] = up.headers[h];
    res.writeHead(up.statusCode, headers);
    up.pipe(res);
    console.log(logLine(req.method, req.url, up.statusCode));
  });
  upstream.on('error', error => {
    console.log(logLine(req.method, req.url, `502 (${error.code ?? 'error'})`));
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
}

http.createServer((req, res) => {
  if (new URL(req.url, 'http://local').pathname.startsWith('/api/')) return proxy(req, res);
  console.log(logLine(req.method, req.url, serveStatic(req, res)));
}).listen(port, '127.0.0.1', () => console.log(`Serving ${root} on http://127.0.0.1:${port} (token loaded, not shown)`));
