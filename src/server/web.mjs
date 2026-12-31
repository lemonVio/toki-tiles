import { isYearPair } from '../core/share-years.mjs';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTilesService } from './tiles-service.mjs';
import { loadPrefs, resolveDataDir, savePrefs, writeJsonAtomic } from '../core/cache.mjs';
import { exportShareCardPng } from '../core/export.mjs';
import { VALID_SOURCES } from '../core/utils.mjs';
import { importUsageCsv } from '../adapters/usage-csv.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function readAppHtml() {
  const htmlPath = path.join(PROJECT_ROOT, 'dist', 'app.html');
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`UI bundle missing at ${htmlPath}. Run "npm run build" first.`);
  }
  return fs.readFileSync(htmlPath, 'utf8');
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      if (total > maxBytes) return;
      total += chunk.length;
      if (total > maxBytes) {
        chunks.length = 0;
        reject(Object.assign(new Error('Payload too large'), {status:413}));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (total > maxBytes) return;
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), {status:400}));
      }
    });
    req.on('error', reject);
  });
}

function isLocalHostHeader(val) {
  if (!val) return false;
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(String(val).trim());
}

function isLocalOrigin(req) {
  const host = req.headers.host;
  if (!isLocalHostHeader(host)) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  return origin === 'http://' + host;
}

export function startWebServer({
  port = 0,
  dataDir = resolveDataDir(),
  skipCacheWrite = false,
  initialRange = null,
  initialSource = null,
  autoExitOnClose = false,
  autoExitGraceMs = 3000,
  initialIdleMs = 60000,
  onAutoExit = null,
  overrides = {},
} = {}) {
  const signatureFile = path.join(dataDir,'signature-user.json');
  const sseClients = new Set();
  const tiles = createTilesService({ dataDir, skipCacheWrite, overrides });
  let hadClient = false;
  let exitTimer = null;
  let closed = false;

  const triggerAutoExit = () => {
    if (closed) return;
    closed = true;
    for (const res of sseClients) {
      try {
        res.end();
      } catch {}
    }
    sseClients.clear();
    server.close(() => {
      onAutoExit?.();
    });
    // Ensure timely exit even if keep-alive HTTP sockets linger briefly
    setTimeout(() => onAutoExit?.(), 400).unref();
  };

  if (autoExitOnClose && initialIdleMs > 0) {
    exitTimer = setTimeout(() => {
      if (!hadClient && sseClients.size === 0) triggerAutoExit();
    }, initialIdleMs);
    exitTimer.unref();
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!isLocalOrigin(req) || req.headers['sec-fetch-site'] === 'cross-site') {
        return sendJson(res,403,{error:'Forbidden origin'});
      }
      res.setHeader('X-Frame-Options','DENY');
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/') {
        // Apply saved colors before the first scan completes.
        const { colorScheme, themePreset, customBg, customAccent } = loadPrefs(dataDir);
        const appearance = JSON.stringify({ colorScheme, themePreset, customBg, customAccent }).replaceAll('"', '&quot;');
        const signed = fs.existsSync(path.join(dataDir,'signature.svg')) ? 'vector' : ['dark','light'].every(tone=>fs.existsSync(path.join(dataDir,'signature-'+tone+'.png')));
        const html = readAppHtml().replace('<html ', '<html data-custom-signature="'+fs.existsSync(signatureFile)+'" data-signature="'+signed+'" data-appearance="' + appearance + '" ');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(html);
        return;
      }

      // Store a user override separately. Never expose imported markup as a document.
      if (url.pathname === '/api/signature-user') {
        res.setHeader('Cache-Control','no-store');
        res.setHeader('X-Content-Type-Options','nosniff');
        if(req.method==='GET') {
          if(!fs.existsSync(signatureFile)) return sendJson(res,404,{error:'No custom signature'});
          return sendJson(res,200,JSON.parse(fs.readFileSync(signatureFile,'utf8')));
        }
        if(req.method==='POST') {
          if(req.headers['content-type']!=='application/json') return sendJson(res,415,{error:'JSON required'});
          const body=await readJsonBody(req, 3 * 1024 * 1024);
          if(body?.reset===true) fs.rmSync(signatureFile,{force:true});
          else {
            const {image}=body || {};
            if(typeof image!=='string' || !/^data:image\/(?:png|svg\+xml);base64,[A-Za-z0-9+/]+=*$/.test(image))
              return sendJson(res,400,{error:'Expected SVG or PNG'});
            writeJsonAtomic(signatureFile,{image});
          }
          return sendJson(res,200,{ok:true});
        }
      }

      if (req.method === 'GET' && ['/api/signature-dark.png','/api/signature-light.png','/api/signature.svg'].includes(url.pathname)) {
        const file = path.join(dataDir,path.basename(url.pathname));
        if (!fs.existsSync(file)) return sendJson(res,404,{error:'Missing signature'});
        res.writeHead(200,{'Content-Type':file.endsWith('.svg')?'image/svg+xml':'image/png','Cache-Control':'no-store',
          'Content-Security-Policy':"default-src 'none'; sandbox",
          'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'});
        res.end(fs.readFileSync(file));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/favicon.ico') {
        const icoPath = path.join(PROJECT_ROOT, 'assets', 'icon.ico');
        if (!fs.existsSync(icoPath)) {
          res.writeHead(404);
          res.end();
          return;
        }
        const ico = fs.readFileSync(icoPath);
        res.writeHead(200, {
          'Content-Type': 'image/x-icon',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(ico);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-store',
          Connection: 'keep-alive',
        });
        res.write(': connected\n\n');

        hadClient = true;
        if (exitTimer) {
          clearTimeout(exitTimer);
          exitTimer = null;
        }
        sseClients.add(res);

        const keepAlive = setInterval(() => {
          try {
            res.write(': ping\n\n');
          } catch {
            // ignore
          }
        }, 15000);
        keepAlive.unref();

        const onDisconnect = () => {
          clearInterval(keepAlive);
          if (!sseClients.delete(res)) return;
          if (autoExitOnClose && hadClient && sseClients.size === 0 && !closed) {
            if (exitTimer) clearTimeout(exitTimer);
            exitTimer = setTimeout(() => {
              if (sseClients.size === 0) triggerAutoExit();
            }, autoExitGraceMs);
            exitTimer.unref();
          }
        };

        req.on('close', onDisconnect);
        res.on('close', onDisconnect);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/data') {
        const prefs = loadPrefs(dataDir);
        const qRange = url.searchParams.get('range');
        const qSource = url.searchParams.get('source');
        const range = qRange && (qRange === 'rolling52w' || qRange === 'all' || isYearPair(qRange) || /^\d{4}$/.test(qRange)) ? qRange : initialRange || prefs.range;
        const source = qSource && VALID_SOURCES.has(qSource) ? qSource : initialSource || prefs.source;

        const data = await tiles.query({ range, source, filter: url.searchParams.get('filter') === '1',
          recordedOnly: url.searchParams.get('recorded') === '1' });

        sendJson(res, 200, { ...data, prefs: { ...prefs, range, source } });
        return;
      }

      if (req.method === 'POST' && ['/api/import-csv','/api/import-cursor'].includes(url.pathname)) {
        if (!req.headers.origin ||
            req.headers['content-type'] !== 'application/json') {
          return sendJson(res,403,{error:'Forbidden'});
        }
        const body = await readJsonBody(req, 12 * 1024 * 1024);
        try {
          const preview = body?.preview === true;
          const result = importUsageCsv(dataDir,body?.csv,{preview,legacy:url.pathname === '/api/import-cursor'});
          if (!preview && !result.duplicate) tiles.invalidate();
          return sendJson(res,200,result);
        } catch (err) {
          return sendJson(res,err.code ? 500 : 400,{error:'Import failed'});
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/prefs') {
        const body = await readJsonBody(req, 16 * 1024);
        const prefs = savePrefs(dataDir, body);
        sendJson(res, 200, { prefs });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/export') {
        const body = await readJsonBody(req, 15 * 1024 * 1024);
        const saved = exportShareCardPng({
          pngBase64: body.pngBase64,
          filename: body.filename,
        });
        sendJson(res, 200, saved);
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, err.status || 500, { error: err.status ? err.message : 'Internal error' });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        url: `http://127.0.0.1:${addr.port}/`,
        close: () => {
          closed = true;
          if (exitTimer) {
            clearTimeout(exitTimer);
            exitTimer = null;
          }
          for (const res of sseClients) {
            try {
              res.end();
            } catch {}
          }
          sseClients.clear();
          return new Promise((r) => server.close(() => r()));
        },
      });
    });
  });
}
