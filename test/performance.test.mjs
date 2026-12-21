import { it } from 'node:test';
import assert from 'node:assert/strict';
import { StudioSession } from '../server/session.mjs';
import { AgyBridge } from '../server/agyBridge.mjs';
import { DAW_TOOLS, executeDawTool } from '../server/mcp.mjs';
import { gridX, gridBeat, moveNote } from '../public/performance.js';
import { StudioAudioEngine } from '../public/audioEngine.js';
import { processVoice } from '../public/vocalFx.js';

it('builds the performance loop with local commands and keeps melody timing', async () => {
  const session = new StudioSession();
  const bridge = new AgyBridge(session);
  const send = (words, humNotes) => bridge.sendVoicePrompt(words, { quickVoice: true, humNotes });
  for (const phrase of ['We want some chords.', 'We want them to be kind of disco-y.',
    'D minor 7, 2 bars, into F major 7, into G.', 'Can you change the chords to more like an organ sound?',
    "Let's bring in a bass line.", 'Add drums', 'Add an arpeggiator type thing, sparkling on top of everything.']) {
    assert.equal((await send(phrase)).direct, true);
  }
  await send('Hum', [{ midi: 69, startBeat: 1.51, durationBeats: 0.5 }]);
  const { tracks, bars } = session.state;
  assert.equal(bars, 4);
  assert.equal(tracks.harmony.inst, 'organ');
  assert.equal(tracks.topLine.notes[0].startBeat, 1.5);
  for (const part of ['bass', 'drums', 'arp']) assert.ok(tracks[part].notes.length);
  assert.equal(bridge.quickControl('add chords but leave out the third'), null);
  assert.equal(bridge.quickControl('do not clean the mix'), null);
  assert.equal(bridge.proc, null);
});

it('balances all roles in one undo step without rewriting notes, instrument or vocal mode', () => {
  const s = new StudioSession();
  s.loadPreset('disco-d-minor');
  s.registerVocalTake({});
  s.setPatch({ track: 'vocals', fx: { vocalMode: 'harmony' } });
  s.setPatch({ track: 'bass', muted: true });
  const before = structuredClone(s.state.tracks);
  assert.ok(DAW_TOOLS.some(t => t.name === 'compose_clean_mix'));
  assert.ok(executeDawTool(s, 'compose_clean_mix', {}).ok);
  const { bass, harmony, vocals } = s.state.tracks;
  assert.equal(bass.muted, true);
  assert.equal(bass.fx.width, 0);
  assert.ok(harmony.fx.width > 0);
  assert.equal(vocals.fx.vocalMode, 'harmony');
  assert.deepEqual(harmony.notes, before.harmony.notes);
  s.undo();
  assert.deepEqual(s.state.tracks, before);
});

it('never applies a missing vocal effect to harmony', () => {
  const s = new StudioSession();
  s.generateHarmony();
  assert.equal(s.setPatch({ track: 'vocals', fx: { vocalMode: 'tune' } }).ok, false);
  assert.equal(s.state.tracks.harmony.fx.vocalMode, undefined);
});

it('matches perspective hit testing, clips edits and wraps the transport at bar one', () => {
  for (const row of [0, 0.6, 1]) {
    assert.ok(Math.abs(gridBeat(gridX(6.25, row, 16), row, 16) - 6.25) < 1e-6);
  }
  const note = { midi: 60, startBeat: 2, durationBeats: 1 };
  assert.deepEqual(moveNote(note, 18, 77, 16), { ...note, midi: 127, startBeat: 15 });
  const engine = new StudioAudioEngine();
  engine.state = { bars: 4, bpm: 120, playing: true };
  engine.ctx = { currentTime: 1 };
  engine.cueBeat(16);
  assert.equal(engine.currentStep, 63);
  engine.currentStep = 0;
  engine.nextStepTime = 1.125;
  assert.equal(engine.transportBeat(), 15.75);
});

it('corrects a sharp A to A3 without changing length or mutating the dry take', () => {
  const rate = 16000;
  const dry = Float32Array.from({ length: rate }, (_, i) => 0.25 * Math.sin(i * 2 * Math.PI * 226 / rate));
  const copy = dry.slice();
  const tuned = processVoice(dry, rate, 'D minor', 'tune');
  let count = 0;
  for (let i = 1600; i < 14400; i++) if (tuned[i] > 0 && tuned[i - 1] <= 0) count++;
  assert.ok(Math.abs(count / 0.8 - 220) < 2);
  for (const mode of ['tune', 'vocoder', 'harmony']) {
    const wet = processVoice(dry, rate, 'D minor', mode);
    assert.equal(wet.length, dry.length);
    assert.ok(wet.every(Number.isFinite));
    assert.notDeepEqual(wet, dry);
    assert.ok(processVoice(new Float32Array(rate), rate, 'C major', mode).every(n => n === 0));
  }
  assert.deepEqual(dry, copy);
  assert.equal(processVoice(dry, rate, 'D minor', 'dry'), dry);
});
