import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioSession } from '../server/session.mjs';
import { Director, parseCommand } from '../server/director.mjs';
import { AgyBridge } from '../server/agyBridge.mjs';
import { loadLocalConfig, saveLocalConfig } from '../server/setup.mjs';

const FAKE = fileURLToPath(new URL('./fixtures/fakeAgy.mjs', import.meta.url));
const open = [];
function studio() {
  const session = new StudioSession();
  session.loadPreset('disco-d-minor');
  const director = new Director(session, { command: process.execPath, args: [FAKE] });
  open.push(director);
  return { session, director };
}
after(() => open.forEach((d) => d.close()));

describe('Fast path: streamed one-line commands', () => {
  test('only known commands with valid JSON are accepted', () => {
    assert.deepEqual(parseCommand('control {"bpm":110}'), { name: 'control', args: { bpm: 110 } });
    assert.deepEqual(parseCommand('chat'), { name: 'chat', args: {} });
    for (const bad of ['rm {"a":1}', 'constructor {}', 'control {bpm}', 'Done.', '```']) assert.equal(parseCommand(bad), null, bad);
  });

  test('each command is applied as soon as its line is complete', async () => {
    const { session, director } = studio();
    const before = session.state.tracks.bass.gain;
    const seen = new Promise((resolve) => session.on('state', () => {
      if (session.state.tracks.harmony.inst === 'organ') resolve(session.state.tracks.bass.gain);
    }));
    const asked = director.ask('two things');
    assert.equal(await seen, before, 'the organ is applied before the second command arrives');
    assert.equal((await asked).response, 'Applied: patch harmony, patch bass.');
    assert.equal(session.state.tracks.bass.gain, 0.9);
  });

  test('small talk changes nothing, limits are explained, and text sent only at the end counts', async () => {
    const { session, director } = studio();
    const tracks = JSON.stringify(session.state.tracks);
    assert.equal((await director.ask('small talk')).filtered, true);
    assert.equal((await director.ask('a harp')).response, 'There is no harp.');
    assert.equal(JSON.stringify(session.state.tracks), tracks);
    await director.ask('only at the end');
    assert.equal(session.state.bpm, 101);
  });

  test('prose or a crash is reported, and the next request still works', async () => {
    const { session, director } = studio();
    await assert.rejects(director.ask('prose'));
    await assert.rejects(director.ask('crash'));
    await director.ask('turn');
    assert.equal(session.state.bpm, 102);
    assert.equal(session.state.agyStatus.thinking, false);
  });

  test('a fresh worker takes over before the context grows', async () => {
    const { session, director } = studio();
    const bpms = [];
    for (let i = 0; i < 24; i++) {
      await director.ask('turn');
      bpms.push(session.state.bpm);
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(Math.max(...bpms) < 120, `worker was never replaced: ${bpms}`);
    assert.ok(bpms.lastIndexOf(102) > 0);
  });

  test('requests it cannot handle, and requests behind a pending turn, go to the MCP session', async () => {
    const { session, director } = studio();
    const bridge = new AgyBridge(session);
    bridge.director = director;
    const used = [];
    bridge._askWithTools = async (words) => { used.push(words); return { response: 'mcp' }; };
    assert.equal((await bridge.sendVoicePrompt('edit one note')).response, 'mcp');
    assert.equal((await bridge.sendVoicePrompt('prose')).response, 'mcp');
    bridge.inFlight = {};
    await bridge.sendVoicePrompt('turn');
    assert.deepEqual(used, ['edit one note', 'prose', 'turn']);
  });

  test('it is off unless the host turns it on, and Setup cannot turn it on', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helium-cfg-'));
    try {
      assert.equal(loadLocalConfig(dir).fastPath, false);
      saveLocalConfig(dir, { fastPath: true });
      assert.equal(loadLocalConfig(dir).fastPath, false);
      fs.writeFileSync(path.join(dir, '.studio-config.json'), '{"fastPath":true}');
      saveLocalConfig(dir, { model: 'gemini-helium-high' });
      assert.equal(loadLocalConfig(dir).fastPath, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('changing the model restarts it with that model, and stopping closes it', () => {
    const bridge = new AgyBridge(new StudioSession(), { agyBin: path.join(os.tmpdir(), 'no-such-agy'), fastPath: true });
    bridge.start();
    const first = bridge.director;
    bridge.setModel('gemini-helium-high');
    assert.equal(first.closed, true);
    assert.ok(bridge.director.args.includes('gemini-helium-high'));
    const second = bridge.director;
    bridge.stop();
    assert.equal(second.closed, true);
    assert.equal(bridge.director, null);
  });
});
