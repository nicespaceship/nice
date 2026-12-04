const http = require('http');
const fs   = require('fs');
const path = require('path');
const url  = require('url');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const MIME = {
  '.html':  'text/html; charset=utf-8',
  '.css':   'text/css',
  '.js':    'application/javascript',
  '.svg':   'image/svg+xml',
  '.png':   'image/png',
  '.jpg':   'image/jpeg',
  '.jpeg':  'image/jpeg',
  '.ico':   'image/x-icon',
  '.woff':  'font/woff',
  '.woff2': 'font/woff2',
  '.json':  'application/json',
  '.txt':   'text/plain',
};

const ROOT = __dirname;
// Only this computer can reach it unless HOST says otherwise.
const HOST = process.env.HOST || '127.0.0.1';

// A path inside the project, or null for one that leaves it (../ or %2e%2e%2f).
function inside(base, p) {
  const full = path.resolve(base, '.' + path.sep + p);
  return full.startsWith(ROOT + path.sep) ? full : null;
}

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(url.parse(req.url).pathname); }
  catch { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('Bad request'); }
  if (p.endsWith('/')) p += 'index.html';
  let filePath = inside(ROOT, p);
  if (!filePath) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('Forbidden'); }

  // Serve index.html for directory requests
  if (!path.extname(filePath)) {
    const tryIndex = path.join(filePath, 'index.html');
    filePath = fs.existsSync(tryIndex) ? tryIndex : filePath + '.html';
  }

  // SPA fallback for /app/ routes
  if (!fs.existsSync(filePath) && p.startsWith('/app/')) {
    filePath = path.join(ROOT, 'app', 'index.html');
  }

  // Website fallback: resolve from www/ directory
  if (!fs.existsSync(filePath)) {
    const wp = inside(path.join(ROOT, 'www'), p) || filePath;
    if (fs.existsSync(wp)) filePath = wp;
    else if (fs.existsSync(wp + '.html')) filePath = wp + '.html';
    else if (fs.existsSync(path.join(wp, 'index.html'))) filePath = path.join(wp, 'index.html');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('404 Not Found: ' + p);
    }
    const ext  = path.extname(filePath);
    const mime = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(PORT, HOST, () => {
  console.log(`Static server running → http://${HOST}:${PORT}`);
});
