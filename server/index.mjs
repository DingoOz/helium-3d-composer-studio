// Helium · 3D Composer Studio — Local HTTP + WebSocket + Streamable HTTP MCP Server
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { StudioSession } from './session.mjs';
import { handleMcpRequest, executeDawTool } from './mcp.mjs';
import { AgyBridge } from './agyBridge.mjs';
import {
  resolveAgyBinary,
  checkSetupStatus,
  loadLocalConfig,
  saveLocalConfig,
} from './setup.mjs';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const VOICE_TMP_DIR = path.join(ROOT_DIR, '.voice_tmp');
const THREE_BUILD_DIR = path.join(ROOT_DIR, 'node_modules', 'three', 'build');

fs.mkdirSync(VOICE_TMP_DIR, { recursive: true });

const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || '127.0.0.1';
const localCfg = loadLocalConfig(ROOT_DIR);
const DEFAULT_MODEL = process.env.HELIUM_MODEL || localCfg.model || 'gemini-helium-low';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const session = new StudioSession();
const agyBridge = new AgyBridge(session, { cwd: ROOT_DIR, model: DEFAULT_MODEL });

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  // CORS for local convenience
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Mcp-Session-Id');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // 1. Streamable HTTP MCP Endpoint for unmodified `agy`
  if (url.pathname === '/mcp') {
    await handleMcpRequest(req, res, session);
    return;
  }

  // 2. Simple REST API for health / setup / state / direct UI actions
  if (url.pathname === '/api/setup/status' && req.method === 'GET') {
    const status = await checkSetupStatus({ rootDir: ROOT_DIR, port: PORT, agyBridge, session });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status));
    return;
  }

  if (url.pathname === '/api/setup/configure' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk.toString();
    try {
      const { agyBin = '', model } = JSON.parse(body || '{}');
      saveLocalConfig(ROOT_DIR, {
        agyBin: String(agyBin || '').trim(),
        ...(model ? { model: String(model).trim() } : {}),
      });
      const resolved = await resolveAgyBinary(ROOT_DIR, String(agyBin || '').trim());
      if (resolved.found) {
        agyBridge.configure({ agyBin: resolved.path, model });
        await Promise.race([
          agyBridge.readyPromise,
          new Promise((r) => setTimeout(r, 8000)),
        ]);
      } else {
        agyBridge.stop();
        session.setAgyStatus({
          connected: false,
          thinking: false,
          lastError: resolved.error || 'agy binary not found.',
        });
      }
      const status = await checkSetupStatus({ rootDir: ROOT_DIR, port: PORT, agyBridge, session });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: status.ready, status }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  if (url.pathname === '/api/state' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(session.getSnapshot()));
    return;
  }

  if (url.pathname === '/api/voice-audio' && req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const audioBuf = Buffer.concat(chunks);
    if (audioBuf.length < 200) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Audio clip too short' }));
      return;
    }

    const durationMs = Number(url.searchParams.get('durationMs') || 0);
    const contentType = String(req.headers['content-type'] || 'audio/webm').toLowerCase();
    const ext = contentType.includes('ogg')
      ? 'ogg'
      : contentType.includes('mp4')
        ? 'mp4'
        : contentType.includes('wav')
          ? 'wav'
          : 'webm';
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const rawPath = path.join(VOICE_TMP_DIR, `raw-${stamp}.${ext}`);
    const wavName = `clip-${stamp}.wav`;
    const wavPath = path.join(VOICE_TMP_DIR, wavName);
    const wavRelPath = `.voice_tmp/${wavName}`;

    try {
      await fs.promises.writeFile(rawPath, audioBuf);
      if (ext === 'wav') {
        await fs.promises.rename(rawPath, wavPath);
      } else {
        await execFileAsync('ffmpeg', [
          '-y',
          '-i',
          rawPath,
          '-ar',
          '16000',
          '-ac',
          '1',
          '-f',
          'wav',
          wavPath,
        ]);
        fs.promises.unlink(rawPath).catch(() => {});
      }

      // Keep .voice_tmp small (retain only latest 6 clips)
      fs.promises
        .readdir(VOICE_TMP_DIR)
        .then((files) => {
          const wavs = files.filter((f) => f.endsWith('.wav')).sort();
          for (const old of wavs.slice(0, -6)) {
            fs.promises.unlink(path.join(VOICE_TMP_DIR, old)).catch(() => {});
          }
        })
        .catch(() => {});

      const result = await agyBridge.sendVoiceAudio(wavPath, { durationMs });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...result }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  if (url.pathname === '/api/prompt' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk.toString();
    try {
      const { transcript, humNotes, source } = JSON.parse(body || '{}');
      if (!transcript && !humNotes) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing transcript or humNotes' }));
        return;
      }
      const result = await agyBridge.sendVoicePrompt(transcript || '', {
        source: source || 'voice_engine',
        humNotes: humNotes || null,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...result }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  // 3. Serve bundled Three.js module cleanly without CDN dependency
  if (url.pathname === '/vendor/three.module.js') {
    serveFile(res, path.join(THREE_BUILD_DIR, 'three.module.js'));
    return;
  }
  if (url.pathname === '/vendor/three.core.js') {
    serveFile(res, path.join(THREE_BUILD_DIR, 'three.core.js'));
    return;
  }

  // 4. Static frontend files from /public
  let reqPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  serveFile(res, fullPath);
});

// WebSocket broadcast hub
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(msg) {
  const encoded = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(encoded);
    }
  }
}

session.on('state', (snapshot) => broadcast({ type: 'state', data: snapshot }));
session.on('stream', (event) => broadcast({ type: 'stream', data: event }));
session.on('stream_update', (event) => broadcast({ type: 'stream_update', data: event }));
session.on('agy_status', (status) => broadcast({ type: 'agy_status', data: status }));

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'state', data: session.getSnapshot() }));

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'voice_prompt') {
      const transcript = String(msg.transcript || '').trim();
      if (!transcript && !msg.humNotes) return;
      try {
        const res = await agyBridge.sendVoicePrompt(transcript, {
          source: msg.source || 'voice_engine',
          humNotes: msg.humNotes || null,
        });
        ws.send(JSON.stringify({ type: 'agy_reply', data: res }));
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', error: err.message }));
      }
    } else if (msg.type === 'pitch_preview') {
      // Log live hummed pitch rows into JSON_STREAM as they happen
      session.logStreamEvent({
        event: 'pitch.note',
        note: msg.note,
        dur: msg.dur,
        beat: msg.beat,
        hz: msg.hz,
      });
    } else if (msg.type === 'set_model') {
      try {
        agyBridge.setModel(msg.model);
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', error: err.message }));
      }
    } else if (msg.type === 'direct_tool') {
      // Direct manual UI controls (play/pause, mute, BPM, clear)
      try {
        executeDawTool(session, msg.tool, msg.args || {});
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', error: err.message }));
      }
    }
  });
});

server.listen(PORT, HOST, async () => {
  console.log(`\n  Helium · 3D Composer Studio`);
  console.log(`  Studio UI : http://${HOST}:${PORT}`);
  console.log(`  MCP Server: http://${HOST}:${PORT}/mcp`);
  console.log(`  agy Model : ${DEFAULT_MODEL} (unmodified agy stream-json + OAuth)\n`);

  // Auto-detect local `agy` binary (PATH or ~/.local/bin/agy or saved .studio-config.json)
  const resolved = await resolveAgyBinary(ROOT_DIR);
  if (resolved.found) {
    agyBridge.agyBin = resolved.path;
    agyBridge.start();
  } else {
    session.setAgyStatus({
      connected: false,
      thinking: false,
      lastError: resolved.error,
    });
    console.log(`  [Setup Required] ${resolved.error}`);
    console.log(`  Open http://${HOST}:${PORT} to link your local agy CLI.\n`);
  }
});

function shutdown() {
  agyBridge.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
