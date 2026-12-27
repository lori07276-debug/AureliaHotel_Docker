// Mopuli sa Netlify: mo-serve sa public/ ug sa API
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./api-core.cjs');

const root = path.join(__dirname, '..', 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const security = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
};

async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/.netlify/functions/api') {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1_000_000) { res.writeHead(413); return res.end(); }
    }
    const r = await core.handler({ httpMethod: req.method, body, headers: req.headers, ip: req.socket.remoteAddress });
    res.writeHead(r.statusCode, { ...security, ...r.headers });
    return res.end(r.body);
  }
  const file = path.join(root, pathname === '/' ? 'index.html' : decodeURIComponent(pathname));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { ...security, 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const PORT = process.env.PORT || 10000;

http.createServer((req, res) => handle(req, res).catch(e => {
  console.error(e);
  if (!res.headersSent) res.writeHead(500);
  res.end();
})).listen(PORT, '0.0.0.0', () => {
  console.log(`Aurelia Hotel running on port ${PORT}`);
});