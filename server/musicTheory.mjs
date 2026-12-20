// Music theory & procedural pattern generators for Helium · 3D Composer Studio

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_TO_SHARP = {
  Db: 'C#',
  Eb: 'D#',
  Gb: 'F#',
  Ab: 'G#',
  Bb: 'A#',
  Cb: 'B',
  Fb: 'E',
};

const SCALE_INTERVALS = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  pentatonic_minor: [0, 3, 5, 7, 10],
  pentatonic_major: [0, 2, 4, 7, 9],
};

export function midiToHz(midi) {
  return Number((440 * Math.pow(2, (midi - 69) / 12)).toFixed(1));
}

export function hzToMidi(hz) {
  if (!hz || hz <= 0) return 60;
  return Math.round(69 + 12 * Math.log2(hz / 440));
}

export function midiToNoteName(midi) {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const name = NOTE_NAMES[clamped % 12];
  const octave = Math.floor(clamped / 12) - 1;
  return `${name}${octave}`;
}

export function noteNameToMidi(noteStr) {
  if (typeof noteStr === 'number') return Math.round(noteStr);
  const m = String(noteStr || '').trim().match(/^([A-Ga-g])([#b]?)(-?\d)$/);
  if (!m) return 62; // D4 fallback
  let pitch = m[1].toUpperCase() + (m[2] || '');
  if (FLAT_TO_SHARP[pitch]) pitch = FLAT_TO_SHARP[pitch];
  const idx = NOTE_NAMES.indexOf(pitch);
  const oct = parseInt(m[3], 10);
  if (idx < 0) return 62;
  return (oct + 1) * 12 + idx;
}

export function parseKey(keyStr = 'D minor') {
  const cleaned = String(keyStr).trim();
  const m = cleaned.match(/^([A-Ga-g][#b]?)\s*(.*)$/);
  let rootName = m ? m[1][0].toUpperCase() + (m[1][1] || '') : 'D';
  if (FLAT_TO_SHARP[rootName]) rootName = FLAT_TO_SHARP[rootName];
  const rootPc = Math.max(0, NOTE_NAMES.indexOf(rootName));
  const modeRaw = (m?.[2] || 'minor').toLowerCase();
  let mode = 'minor';
  if (modeRaw.includes('maj')) mode = 'major';
  else if (modeRaw.includes('dor')) mode = 'dorian';
  else if (modeRaw.includes('mix')) mode = 'mixolydian';
  else if (modeRaw.includes('min') || modeRaw === 'm') mode = 'minor';
  return { rootName, rootPc, mode, intervals: SCALE_INTERVALS[mode] || SCALE_INTERVALS.minor };
}

export function snapMidiToKey(midi, keyStr) {
  const { rootPc, intervals } = parseKey(keyStr);
  const pc = ((midi - rootPc) % 12 + 12) % 12;
  if (intervals.includes(pc)) return midi;
  let bestDist = 99;
  let bestDelta = 0;
  for (const iv of intervals) {
    let diff = iv - pc;
    if (diff > 6) diff -= 12;
    if (diff < -6) diff += 12;
    if (Math.abs(diff) < bestDist) {
      bestDist = Math.abs(diff);
      bestDelta = diff;
    }
  }
  return midi + bestDelta;
}

export function parseChordSymbol(symbol, baseOctave = 4) {
  const raw = String(symbol || 'Dm7').trim();
  const slashParts = raw.split('/');
  const main = slashParts[0].trim();
  const bassOverride = slashParts[1]?.trim();

  const m = main.match(/^([A-Ga-g])([#b]?)(.*)$/);
  if (!m) {
    return {
      symbol: 'Dm7',
      rootPc: 2,
      bassMidi: 38,
      midiNotes: [62, 65, 69, 72],
    };
  }

  let rootName = m[1].toUpperCase() + (m[2] || '');
  if (FLAT_TO_SHARP[rootName]) rootName = FLAT_TO_SHARP[rootName];
  const rootPc = Math.max(0, NOTE_NAMES.indexOf(rootName));
  const q = (m[3] || '').trim();
  const ql = q.toLowerCase();

  let intervals = [0, 4, 7]; // major triad default
  if (ql.startsWith('dim7')) intervals = [0, 3, 6, 9];
  else if (ql.startsWith('dim') || ql.startsWith('°')) intervals = [0, 3, 6];
  else if (ql.startsWith('aug') || ql.startsWith('+')) intervals = [0, 4, 8];
  else if (ql.startsWith('m7b5') || ql.startsWith('ø')) intervals = [0, 3, 6, 10];
  else if (ql.startsWith('m9')) intervals = [0, 3, 7, 10, 14];
  else if (ql.startsWith('m11')) intervals = [0, 3, 7, 10, 14, 17];
  else if (ql.startsWith('mmaj7') || ql.startsWith('minmaj7')) intervals = [0, 3, 7, 11];
  else if (ql.startsWith('m7') || ql.startsWith('min7') || ql.startsWith('-7')) intervals = [0, 3, 7, 10];
  else if (ql.startsWith('m6') || ql.startsWith('min6')) intervals = [0, 3, 7, 9];
  else if (ql.startsWith('m') && !ql.startsWith('maj')) intervals = [0, 3, 7];
  else if (ql.startsWith('maj9')) intervals = [0, 4, 7, 11, 14];
  else if (ql.startsWith('maj7') || ql.startsWith('M7') || ql.startsWith('Δ')) intervals = [0, 4, 7, 11];
  else if (ql.startsWith('9')) intervals = [0, 4, 7, 10, 14];
  else if (ql.startsWith('7sus4')) intervals = [0, 5, 7, 10];
  else if (ql.startsWith('7')) intervals = [0, 4, 7, 10];
  else if (ql.startsWith('sus2')) intervals = [0, 2, 7];
  else if (ql.startsWith('sus4') || ql.startsWith('sus')) intervals = [0, 5, 7];
  else if (ql.startsWith('add9')) intervals = [0, 4, 7, 14];
  else if (ql.startsWith('6')) intervals = [0, 4, 7, 9];

  // Voice smoothly in a pleasant mid-range (around C4..G5)
  let rootMidi = (baseOctave + 1) * 12 + rootPc;
  if (rootMidi > 69) rootMidi -= 12;

  const midiNotes = intervals.map((iv) => rootMidi + iv);

  let bassPc = rootPc;
  if (bassOverride) {
    const bm = bassOverride.match(/^([A-Ga-g])([#b]?)/);
    if (bm) {
      let bn = bm[1].toUpperCase() + (bm[2] || '');
      if (FLAT_TO_SHARP[bn]) bn = FLAT_TO_SHARP[bn];
      const idx = NOTE_NAMES.indexOf(bn);
      if (idx >= 0) bassPc = idx;
    }
  }
  let bassMidi = 36 + bassPc; // C2..B2
  if (bassMidi < 38) bassMidi += 12; // keep punchy D2..C#3

  return { symbol: raw, rootPc, bassMidi, midiNotes };
}

export function beatsToBeatLabel(beats) {
  if (beats >= 3.5) return '1/1';
  if (beats >= 1.5) return '1/2';
  if (beats >= 0.75) return '1/4';
  if (beats >= 0.375) return '1/8';
  return '1/16';
}

export function formatDur(durationBeats, bpm) {
  const sec = (durationBeats * 60) / Math.max(40, bpm || 122);
  const ms = Math.round(sec * 1000);
  return `${sec.toFixed(2)}s (${ms}ms)`;
}

export function makeNoteEvent(midi, startBeat, durationBeats, bpm, velocity = 0.8) {
  return {
    note: midiToNoteName(midi),
    midi,
    hz: midiToHz(midi),
    startBeat: Number(startBeat.toFixed(3)),
    durationBeats: Number(durationBeats.toFixed(3)),
    beat: beatsToBeatLabel(durationBeats),
    dur: formatDur(durationBeats, bpm),
    velocity: Number(velocity.toFixed(2)),
  };
}

export function defaultProgressionForKey(keyStr = 'D minor') {
  const { rootName, mode, rootPc } = parseKey(keyStr);
  if (mode === 'major') {
    const iv = NOTE_NAMES[(rootPc + 5) % 12];
    const v = NOTE_NAMES[(rootPc + 7) % 12];
    const vi = NOTE_NAMES[(rootPc + 9) % 12];
    return [
      { chord: `${rootName}maj7`, bars: 2 },
      { chord: `${vi}m7`, bars: 1 },
      { chord: `${v}`, bars: 1 },
    ];
  }
  // Classic disco minor progression (matches the clip: Dm7 (2 bars) -> Fmaj7 (1 bar) -> G (1 bar))
  const iii = NOTE_NAMES[(rootPc + 3) % 12];
  const iv = NOTE_NAMES[(rootPc + 5) % 12];
  return [
    { chord: `${rootName}m7`, bars: 2 },
    { chord: `${iii}maj7`, bars: 1 },
    { chord: `${iv}`, bars: 1 },
  ];
}

export function expandProgressionSlots(progression, totalBars = 4) {
  const items = Array.isArray(progression) && progression.length > 0
    ? progression
    : [{ chord: 'Dm7', bars: 2 }, { chord: 'Fmaj7', bars: 1 }, { chord: 'G', bars: 1 }];

  const slots = [];
  let cursorBeat = 0;
  const totalBeats = totalBars * 4;
  let idx = 0;
  while (cursorBeat < totalBeats - 0.001) {
    const item = items[idx % items.length];
    const chordSymbol = typeof item === 'string' ? item : item.chord || 'Dm7';
    const bars = typeof item === 'object' && Number(item.bars) > 0 ? Number(item.bars) : 1;
    const durBeats = Math.min(bars * 4, totalBeats - cursorBeat);
    slots.push({
      chord: chordSymbol,
      parsed: parseChordSymbol(chordSymbol),
      startBeat: cursorBeat,
      durationBeats: durBeats,
    });
    cursorBeat += durBeats;
    idx++;
  }
  return slots;
}

export function generateHarmonyNotes(progression, totalBars, bpm, style = 'disco') {
  const slots = expandProgressionSlots(progression, totalBars);
  const notes = [];
  const s = (style || 'disco').toLowerCase();

  for (const slot of slots) {
    const { midiNotes } = slot.parsed;
    const barsInSlot = Math.max(1, Math.round(slot.durationBeats / 4));

    if (s === 'disco' || s === 'funk') {
      // Classic syncopated disco/funk chord stabs + buoyant off-beats
      const pattern = s === 'disco'
        ? [
            { beat: 0.0, dur: 0.5, vel: 0.85 },
            { beat: 0.75, dur: 0.5, vel: 0.72 },
            { beat: 1.5, dur: 0.5, vel: 0.82 },
            { beat: 2.5, dur: 0.5, vel: 0.78 },
            { beat: 3.25, dur: 0.5, vel: 0.75 },
          ]
        : [
            { beat: 0.0, dur: 0.35, vel: 0.88 },
            { beat: 0.75, dur: 0.25, vel: 0.72 },
            { beat: 1.5, dur: 0.35, vel: 0.84 },
            { beat: 2.25, dur: 0.25, vel: 0.68 },
            { beat: 3.0, dur: 0.35, vel: 0.82 },
            { beat: 3.75, dur: 0.25, vel: 0.74 },
          ];
      for (let b = 0; b < barsInSlot; b++) {
        for (const hit of pattern) {
          const st = slot.startBeat + b * 4 + hit.beat;
          if (st >= slot.startBeat + slot.durationBeats) continue;
          for (const midi of midiNotes) {
            notes.push(makeNoteEvent(midi, st, hit.dur, bpm, hit.vel));
          }
        }
      }
    } else if (s === 'house' || s === 'techno') {
      // Classic pumping house chord stabs
      const pattern = [
        { beat: 0.0, dur: 0.75, vel: 0.88 },
        { beat: 0.75, dur: 0.5, vel: 0.76 },
        { beat: 1.5, dur: 0.75, vel: 0.84 },
        { beat: 2.75, dur: 0.75, vel: 0.8 },
      ];
      for (let b = 0; b < barsInSlot; b++) {
        for (const hit of pattern) {
          const st = slot.startBeat + b * 4 + hit.beat;
          if (st >= slot.startBeat + slot.durationBeats) continue;
          for (const midi of midiNotes) {
            notes.push(makeNoteEvent(midi, st, hit.dur, bpm, hit.vel));
          }
        }
      }
    } else if (s === 'ambient' || s === 'synthwave' || s === 'lofi') {
      // Lush sustained chords per slot
      for (const midi of midiNotes) {
        notes.push(makeNoteEvent(midi, slot.startBeat, slot.durationBeats - 0.1, bpm, 0.72));
      }
    } else {
      // Balanced rhythmic chords
      for (let b = 0; b < barsInSlot; b++) {
        const st = slot.startBeat + b * 4;
        for (const midi of midiNotes) {
          notes.push(makeNoteEvent(midi, st, 1.75, bpm, 0.8));
          notes.push(makeNoteEvent(midi, st + 2, 1.75, bpm, 0.72));
        }
      }
    }
  }
  return notes;
}

export function generateBasslineNotes(progression, totalBars, bpm, style = 'disco') {
  const slots = expandProgressionSlots(progression, totalBars);
  const notes = [];
  const s = (style || 'disco').toLowerCase();

  for (const slot of slots) {
    const root = slot.parsed.bassMidi;
    const oct = root + 12;
    const fifth = root + 7;
    const seventh = root + 10;
    const barsInSlot = Math.max(1, Math.round(slot.durationBeats / 4));

    if (s === 'disco') {
      // Iconic octave-pumping disco bassline
      const steps = [
        { beat: 0.0, midi: root, dur: 0.4, vel: 0.95 },
        { beat: 0.5, midi: oct, dur: 0.4, vel: 0.82 },
        { beat: 1.0, midi: root, dur: 0.4, vel: 0.9 },
        { beat: 1.5, midi: oct, dur: 0.4, vel: 0.8 },
        { beat: 2.0, midi: root, dur: 0.4, vel: 0.92 },
        { beat: 2.5, midi: oct, dur: 0.4, vel: 0.82 },
        { beat: 3.0, midi: fifth, dur: 0.4, vel: 0.85 },
        { beat: 3.5, midi: seventh, dur: 0.4, vel: 0.88 },
      ];
      for (let b = 0; b < barsInSlot; b++) {
        for (const step of steps) {
          const st = slot.startBeat + b * 4 + step.beat;
          if (st >= slot.startBeat + slot.durationBeats) continue;
          notes.push(makeNoteEvent(step.midi, st, step.dur, bpm, step.vel));
        }
      }
    } else if (s === 'funk') {
      const steps = [
        { beat: 0.0, midi: root, dur: 0.35, vel: 0.95 },
        { beat: 0.75, midi: root, dur: 0.25, vel: 0.82 },
        { beat: 1.25, midi: oct, dur: 0.35, vel: 0.88 },
        { beat: 2.0, midi: root, dur: 0.35, vel: 0.9 },
        { beat: 2.75, midi: fifth, dur: 0.25, vel: 0.8 },
        { beat: 3.25, midi: seventh, dur: 0.35, vel: 0.86 },
        { beat: 3.75, midi: oct, dur: 0.2, vel: 0.78 },
      ];
      for (let b = 0; b < barsInSlot; b++) {
        for (const step of steps) {
          const st = slot.startBeat + b * 4 + step.beat;
          if (st >= slot.startBeat + slot.durationBeats) continue;
          notes.push(makeNoteEvent(step.midi, st, step.dur, bpm, step.vel));
        }
      }
    } else if (s === 'house' || s === 'techno') {
      const steps = [
        { beat: 0.5, midi: root, dur: 0.45, vel: 0.9 },
        { beat: 1.5, midi: root, dur: 0.45, vel: 0.86 },
        { beat: 2.5, midi: root, dur: 0.45, vel: 0.9 },
        { beat: 3.25, midi: fifth, dur: 0.35, vel: 0.82 },
        { beat: 3.75, midi: oct, dur: 0.25, vel: 0.8 },
      ];
      for (let b = 0; b < barsInSlot; b++) {
        for (const step of steps) {
          const st = slot.startBeat + b * 4 + step.beat;
          if (st >= slot.startBeat + slot.durationBeats) continue;
          notes.push(makeNoteEvent(step.midi, st, step.dur, bpm, step.vel));
        }
      }
    } else {
      // Driving 8th-note synthwave / warm bass
      for (let beat = 0; beat < slot.durationBeats; beat += 0.5) {
        const midi = Math.floor(beat * 2) % 4 === 3 ? fifth : root;
        notes.push(makeNoteEvent(midi, slot.startBeat + beat, 0.4, bpm, 0.85));
      }
    }
  }
  return notes;
}

export function generateArpNotes(progression, totalBars, bpm, style = 'disco', octaveShift = 1) {
  const slots = expandProgressionSlots(progression, totalBars);
  const notes = [];
  const stepSize = style === 'ambient' ? 0.5 : 0.25; // 16th-note sparkle

  for (const slot of slots) {
    const baseTones = slot.parsed.midiNotes.map((n) => n + octaveShift * 12);
    const ladder = [...baseTones, baseTones[0] + 12, ...baseTones.slice().reverse()];
    let stepIdx = 0;
    for (let offset = 0; offset < slot.durationBeats - 0.001; offset += stepSize) {
      const midi = ladder[stepIdx % ladder.length];
      // Slight velocity shimmer for sparkling feel
      const vel = stepIdx % 4 === 0 ? 0.78 : stepIdx % 2 === 0 ? 0.62 : 0.48;
      notes.push(makeNoteEvent(midi, slot.startBeat + offset, stepSize * 0.85, bpm, vel));
      stepIdx++;
    }
  }
  return notes;
}

export function generateDrumNotes(totalBars, bpm, style = 'disco') {
  const notes = [];
  const s = (style || 'disco').toLowerCase();
  // MIDI drum map: 36=Kick, 38=Snare, 39=Clap, 42=ClosedHat, 46=OpenHat
  for (let bar = 0; bar < totalBars; bar++) {
    const base = bar * 4;
    if (s === 'disco' || s === 'house') {
      // Four-on-the-floor kick
      for (let b = 0; b < 4; b++) {
        notes.push(makeNoteEvent(36, base + b, 0.25, bpm, 0.96));
      }
      // Snare + clap on 2 and 4
      notes.push(makeNoteEvent(38, base + 1, 0.25, bpm, 0.86));
      notes.push(makeNoteEvent(39, base + 1, 0.25, bpm, 0.76));
      notes.push(makeNoteEvent(38, base + 3, 0.25, bpm, 0.88));
      notes.push(makeNoteEvent(39, base + 3, 0.25, bpm, 0.78));
      // Classic disco crisp closed + open off-beat hi-hats
      for (let step = 0; step < 16; step++) {
        const beat = base + step * 0.25;
        if (step % 4 === 2) {
          notes.push(makeNoteEvent(46, beat, 0.35, bpm, 0.72)); // sizzling open hat on "&"
        } else if (step % 2 === 0) {
          notes.push(makeNoteEvent(42, beat, 0.15, bpm, 0.5));
        } else if (s === 'disco' && (step === 7 || step === 15)) {
          notes.push(makeNoteEvent(42, beat, 0.12, bpm, 0.42));
        }
      }
    } else if (s === 'funk') {
      [0, 1.75, 2.5].forEach((b) => notes.push(makeNoteEvent(36, base + b, 0.25, bpm, 0.95)));
      [1, 3].forEach((b) => notes.push(makeNoteEvent(38, base + b, 0.25, bpm, 0.9)));
      for (let step = 0; step < 16; step++) {
        notes.push(makeNoteEvent(step === 14 ? 46 : 42, base + step * 0.25, 0.15, bpm, step % 2 === 0 ? 0.65 : 0.4));
      }
    } else if (s === 'techno') {
      for (let b = 0; b < 4; b++) {
        notes.push(makeNoteEvent(36, base + b, 0.25, bpm, 1.0));
        notes.push(makeNoteEvent(46, base + b + 0.5, 0.3, bpm, 0.76));
      }
      notes.push(makeNoteEvent(39, base + 1, 0.25, bpm, 0.82));
      notes.push(makeNoteEvent(39, base + 3, 0.25, bpm, 0.82));
    } else {
      // Chill / synthwave / lofi beat
      notes.push(makeNoteEvent(36, base + 0, 0.25, bpm, 0.9));
      notes.push(makeNoteEvent(36, base + 2.5, 0.25, bpm, 0.84));
      notes.push(makeNoteEvent(38, base + 1, 0.25, bpm, 0.82));
      notes.push(makeNoteEvent(38, base + 3, 0.25, bpm, 0.82));
      for (let step = 0; step < 8; step++) {
        notes.push(makeNoteEvent(42, base + step * 0.5, 0.15, bpm, step % 2 === 0 ? 0.58 : 0.38));
      }
    }
  }
  return notes;
}

export function quantizeTranscribedNotes(rawNotes, totalBars, bpm, keyStr, snapToKey = true) {
  const totalBeats = totalBars * 4;
  const out = [];
  let cursor = 0;
  for (const item of rawNotes || []) {
    let midi = typeof item.midi === 'number'
      ? Math.round(item.midi)
      : item.note
        ? noteNameToMidi(item.note)
        : hzToMidi(Number(item.hz || 440));

    if (snapToKey && keyStr) {
      midi = snapMidiToKey(midi, keyStr);
    }

    let durBeats = Number(item.durationBeats);
    if (!Number.isFinite(durBeats) || durBeats <= 0) {
      if (Number(item.durationMs) > 0) {
        durBeats = (Number(item.durationMs) / 1000) * (bpm / 60);
      } else if (item.beat === '1/1') durBeats = 4;
      else if (item.beat === '1/2') durBeats = 2;
      else if (item.beat === '1/4') durBeats = 1;
      else if (item.beat === '1/8') durBeats = 0.5;
      else if (item.beat === '1/16') durBeats = 0.25;
      else durBeats = 0.5;
    }
    // Quantize duration to nearest 1/16th (minimum 0.25 beat)
    durBeats = Math.max(0.25, Math.round(durBeats * 4) / 4);

    let startBeat = Number.isFinite(Number(item.startBeat))
      ? Math.round(Number(item.startBeat) * 4) / 4
      : cursor;
    startBeat = ((startBeat % totalBeats) + totalBeats) % totalBeats;

    out.push(makeNoteEvent(midi, startBeat, durBeats, bpm, Number(item.velocity) || 0.88));
    cursor = (startBeat + durBeats) % totalBeats;
  }
  return out;
}
