import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { StudioSession } from '../server/session.mjs';
import { handleMcpRequest } from '../server/mcp.mjs';
import { AgyBridge } from '../server/agyBridge.mjs';
import { normalizeOllamaUrl, probeOllama } from '../server/ollama.mjs';
import { loadLocalConfig, saveLocalConfig } from '../server/setup.mjs';
import { cleanTranscriptOutput, transcribeLocalAudio } from '../server/stt.mjs';

async function serve(t, handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { server.close(r); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}
async function readJson(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return JSON.parse(body);
}
const json = (res, data) => res.end(JSON.stringify(data));

describe('Ollama composer', () => {
  it('accepts the server addresses people type', () => {
    const cases = {
      '': 'http://127.0.0.1:11434',
      '192.0.2.10': 'http://192.0.2.10:11434',
      ' gpu-box:8080 ': 'http://gpu-box:8080',
      'localhost:11434/': 'http://localhost:11434',
      'http://192.0.2.20:11434/v1/': 'http://192.0.2.20:11434',
      'https://ollama.example.com/api': 'https://ollama.example.com',
      'https://example.com/ollama/': 'https://example.com/ollama',
    };
    for (const [typed, want] of Object.entries(cases)) assert.equal(normalizeOllamaUrl(typed), want, typed);
    for (const bad of ['ftp://box', 'http://', 'http://user:pw@box:11434', 'not a host']) {
      assert.throws(() => normalizeOllamaUrl(bad), Error, bad);
    }
  });

  it('lists only models that can call tools and explains failures', async (t) => {
    const good = await serve(t, (req, res) => json(res, { models: [
      { name: 'qwen:8b', capabilities: ['completion', 'tools'] },
      { name: 'embed:1b', capabilities: ['embedding'] },
      { name: 'an-old-server-model' },
    ] }));
    assert.deepEqual((await probeOllama(good)).models, ['an-old-server-model', 'qwen:8b']);

    const web = await serve(t, (req, res) => res.end('<html>'));
    assert.match((await probeOllama(web)).error, /not an Ollama server/);
    assert.match((await probeOllama('http://127.0.0.1:1')).error, /Could not reach Ollama at http:\/\/127\.0\.0\.1:1/);
    const silent = await serve(t, () => {});
    assert.match((await probeOllama(silent, { timeoutMs: 50 })).error, /no answer/);
    assert.match((await probeOllama('ftp://box')).error, /http/);
  });

  it('remembers the server and keeps older configs on agy', (t) => {
    let file = '{"agyBin":"/opt/agy"}';
    t.mock.method(fs, 'readFileSync', () => file);
    t.mock.method(fs, 'writeFileSync', (_path, data) => { file = data; });
    assert.equal(loadLocalConfig('.').composer, 'agy');
    assert.equal(loadLocalConfig('.').language, 'en');
    saveLocalConfig('.', { composer: 'ollama', ollamaUrl: '192.0.2.10', ollamaModel: 'qwen:8b', language: 'tr' });
    saveLocalConfig('.', { sttMode: 'local', composer: 'something-else', language: 'tr; rm' });
    const cfg = loadLocalConfig('.');
    assert.equal(cfg.composer, 'ollama');
    assert.equal(cfg.ollamaUrl, 'http://192.0.2.10:11434');
    assert.equal(cfg.ollamaModel, 'qwen:8b');
    assert.equal(cfg.agyBin, '/opt/agy');
    assert.equal(cfg.language, 'tr');
    const before = file;
    assert.throws(() => saveLocalConfig('.', { ollamaUrl: 'ftp://box' }));
    assert.equal(file, before);
  });

  it('does not follow an Ollama address that redirects elsewhere', async (t) => {
    let reached = false;
    const inside = await serve(t, (req, res) => { reached = true; json(res, { models: [] }); });
    const outside = await serve(t, (req, res) => res.writeHead(302, { location: `${inside}/api/tags` }).end());
    const found = await probeOllama(outside);
    assert.equal(found.ok, false);
    assert.equal(reached, false);
  });

  it('turns a request into a studio edit through a model tool call', async (t) => {
    const session = new StudioSession();
    const studio = await serve(t, (req, res) => handleMcpRequest(req, res, session));
    const asked = [];
    const ollama = await serve(t, async (req, res) => {
      const body = await readJson(req);
      if (req.url === '/api/show') return json(res, { capabilities: ['tools'] });
      asked.push(body);
      const answered = body.messages.at(-1).role === 'tool';
      return json(res, { message: answered
        ? { role: 'assistant', content: 'Tempo 97.' }
        : { role: 'assistant', content: '', tool_calls: [{ function: { name: 'session_control', arguments: { bpm: 97 } } }] } });
    });
    t.mock.property(process, 'env', { ...process.env, PORT: new URL(studio).port });
    const bridge = new AgyBridge(session, { cwd: process.cwd(), ollama: { url: ollama, model: 'qwen:8b', language: 'tr' } });
    t.after(() => bridge.stop());

    const reply = await bridge.sendVoicePrompt('Tempo 97 olsun');
    assert.equal(reply.response, 'Tempo 97.');
    assert.equal(session.state.bpm, 97);
    assert.equal(session.state.agyStatus.ollamaModel, 'qwen:8b');
    assert.equal(asked[0].model, 'qwen:8b');
    assert.match(asked[0].messages[0].content, /every reply in Turkish/);
    assert.equal('think' in asked[0], false); // this model has no thinking mode
    assert.ok(asked[0].tools.some((tool) => tool.function.name === 'session_control'));
    await assert.rejects(bridge.sendVoiceAudio('/tmp/clip.wav'), /cannot listen to audio/);
  });

  it('restarts only when the Ollama choice changes and can go back to agy', (t) => {
    const bridge = new AgyBridge(new StudioSession());
    let starts = 0;
    t.mock.method(bridge, 'start', () => { starts++; bridge.proc = { stdin: { end() {} }, kill() {} }; });
    const ollama = { url: 'http://box:11434', model: 'a' };
    bridge.configure({ ollama });
    bridge.configure({ ollama: { ...ollama } });
    assert.equal(starts, 1);
    bridge.configure({ ollama: { ...ollama, model: 'b' } });
    assert.equal(starts, 2);
    bridge.configure({ ollama: { ...ollama, model: 'b', language: 'tr' } });
    assert.equal(starts, 3);
    bridge.configure({ ollama: null });
    assert.equal(starts, 4);
    assert.equal(bridge._launchSpec().bin, 'agy');
  });

  it('transcribes in the configured language and drops Turkish subtitle ghosts', { skip: process.platform === 'win32' }, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helium-stt-'));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    const fake = path.join(dir, 'whisper-cli');
    fs.writeFileSync(fake, '#!/bin/sh\necho "$@"\n', { mode: 0o755 });
    const info = { found: true, backend: 'whisper.cpp', path: fake, modelPath: 'm.bin' };
    const said = async (options) => (await transcribeLocalAudio('clip.wav', info, options)).text;
    assert.match(await said({}), /-l en .*Music studio commands/);
    assert.match(await said({ language: 'tr' }), /-l tr .*Müzik stüdyosu/);
    assert.doesNotMatch(await said({ language: 'de' }), /--prompt/);

    for (const ghost of ['Altyazı M.K.', 'İzlediğiniz için teşekkür ederim.', 'Abone olmayı unutmayın.']) {
      assert.equal(cleanTranscriptOutput(ghost), '', ghost);
    }
    assert.equal(cleanTranscriptOutput('Yumuşak bir bas hattı ekle.'), 'Yumuşak bir bas hattı ekle.');
  });
});
