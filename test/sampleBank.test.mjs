import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { banks, sampleRegion, playRecording, loadSamples } from '../public/sampleBank.js';
import { AgyBridge } from '../server/agyBridge.mjs';
import { StudioSession } from '../server/session.mjs';

it('ships complete 32 kHz CC0 banks with all referenced slots', () => {
  for (const [bank, spec] of Object.entries(banks)) {
    const file = fs.readFileSync(new URL('../public/samples/' + bank + '.flac', import.meta.url));
    assert.equal(file.toString('ascii', 0, 4), 'fLaC');
    const format = file.readBigUInt64BE(18);
    assert.equal(Number(format >> 44n), 32000);
    const frames = Number(format & 0xfffffffffn);
    const slots = spec.count || spec.roots.length * (spec.layers || 1);
    assert.equal(frames, Math.round(slots * spec.seconds * 32000));
    const offsets = new Set();
    for (let key = 24; key <= 103; key++) {
      for (const vel of [0.15, 0.5, 0.9]) for (const turn of [0, 1]) {
        const clip = sampleRegion(bank, key, vel, turn);
        if (!clip) continue;
        assert(clip.offset >= 0 && clip.offset + clip.seconds <= frames / 32000);
        offsets.add(clip.offset);
      }
    }
    assert.equal(offsets.size, slots);
  }
});

it('selects roots, dynamics and alternating takes without remapping unknown drum hits', () => {
  assert.equal(sampleRegion('piano', 60, 0.5).rate, 1);
  assert.equal(sampleRegion('guitar', 65, 0.8).rate, 2 ** (1 / 12));
  assert.notEqual(sampleRegion('piano', 60, 0.5).offset, sampleRegion('piano', 60, 0.9).offset);
  assert.notEqual(sampleRegion('drums', 42, 0.7, 0).offset, sampleRegion('drums', 42, 0.7, 1).offset);
  assert.equal(sampleRegion('drums', 32, 0.6), null);
  const engine = { samples: new Map([['drums', {}]]), customDrumSamples: new Map([[36, {}]]) };
  assert.equal(playRecording(engine, {role: 'drums'}, 36, 0.6), false);
});

it('retries failed downloads and shares decoded data across contexts', async (t) => {
  const ctx = { decodeAudioData: async (buffer) => buffer };
  let guitarAttempts = 0;
  const mock = t.mock.method(globalThis, 'fetch', async (url) => {
    const name = url.pathname.split('/').pop().split('.')[0];
    const spec = banks[name];
    if (name === 'guitar' && ++guitarAttempts === 1) return { ok: false, status: 404 };
    const slots = spec.count || spec.roots.length * (spec.layers || 1);
    return { ok: true, arrayBuffer: async () => ({duration: spec.seconds * slots}) };
  });
  const errors = [];
  assert.equal((await loadSamples(ctx, e => errors.push(e))).size, 3);
  assert.equal(errors.length, 1);
  assert.equal((await loadSamples(ctx)).size, 4);
  assert.equal(mock.mock.callCount(), 5);
});

it('keeps separately requested recorded instruments independently editable', () => {
  const session = new StudioSession();
  const bridge = new AgyBridge(session);
  for (const name of ['piano', 'guitar', 'strings']) bridge.quickControl('Add ' + name)();
  assert.equal(session.state.tracks.piano.inst, 'grand_piano');
  assert.equal(session.state.tracks.guitar.inst, 'nylon_guitar');
  assert.equal(session.state.tracks.strings.inst, 'studio_strings');
  bridge.quickControl('Mute the guitar')();
  assert.equal(session.state.tracks.guitar.muted, true);
  assert.equal(session.state.tracks.piano.muted, false);
});
