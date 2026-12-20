// Shared live DAW session state & tool execution engine for Helium · 3D Composer Studio
import { EventEmitter } from 'node:events';
import {
  defaultProgressionForKey,
  generateHarmonyNotes,
  generateBasslineNotes,
  generateArpNotes,
  generateDrumNotes,
  normalizeVoicingStyle,
  quantizeTranscribedNotes,
} from './musicTheory.mjs';

const STYLE_PALETTES = {
  disco: 'disco_gold',
  house: 'magenta_cyan',
  funk: 'disco_gold',
  synthwave: 'purple_blue',
  ambient: 'purple_blue',
  techno: 'neon_emerald',
  lofi: 'purple_blue',
};

const DEFAULT_FX = {
  filterCutoff: 3200,
  resonance: 2.2,
  reverb: 0.28,
  delay: 0.2,
  chorus: 0.25,
  drive: 0.08,
  attack: 0.015,
  release: 0.22,
  detune: 6,
  octave: 0,
};

export class StudioSession extends EventEmitter {
  constructor() {
    super();
    this.startedAt = Date.now();
    this.state = {
      session: 'D minor',
      bpm: 122,
      bars: 4,
      window: '4 bars (16 beats)',
      style: 'disco',
      voicing: 'close',
      playing: true,
      progression: [],
      tracks: {},
      visuals: {
        palette: 'magenta_cyan',
        intensity: 0.72,
        showGoldDiscs: false,
        showBlockClusters: false,
        tunnelSpeed: 1.0,
        coreGlow: 0.65,
      },
      agyStatus: {
        model: 'gemini-helium-low',
        connected: false,
        thinking: false,
        conversationId: null,
        lastError: null,
      },
    };
    this.streamLog = [];
    this.nextEventId = 1;
    this.maxHistoryDepth = 50;
    this.undoStack = [];
    this.redoStack = [];
    this.takes = new Map();
    this.nextSnapshotId = 1;
    this.nextTakeNumber = 1;
  }

  elapsedLabel() {
    return `${((Date.now() - this.startedAt) / 1000).toFixed(2)}s`;
  }

  captureMusicalState() {
    return structuredClone({
      session: this.state.session,
      bpm: this.state.bpm,
      bars: this.state.bars,
      window: this.state.window,
      style: this.state.style,
      voicing: this.state.voicing,
      progression: this.state.progression,
      tracks: this.state.tracks,
      visuals: this.state.visuals,
    });
  }

  applyMusicalState(musicalSnapshot) {
    const restored = structuredClone(musicalSnapshot);
    const keepPlaying = this.state.playing;
    this.state = {
      ...this.state,
      ...restored,
      playing: keepPlaying,
    };
  }

  pushHistory(label) {
    this.undoStack.push({
      id: this.nextSnapshotId++,
      label: String(label || 'Session change'),
      timestamp: Date.now(),
      t: this.elapsedLabel(),
      state: this.captureMusicalState(),
    });
    if (this.undoStack.length > this.maxHistoryDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  listTakes() {
    return Array.from(this.takes.values()).map((take) => ({
      name: take.name,
      description: take.description,
      savedAt: take.savedAt,
      t: take.t,
      summary: take.summary,
    }));
  }

  getHistorySummary() {
    return {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
      lastUndoLabel: this.undoStack[this.undoStack.length - 1]?.label || null,
      lastRedoLabel: this.redoStack[this.redoStack.length - 1]?.label || null,
      takes: this.listTakes(),
    };
  }

  getSnapshot() {
    return {
      ...this.state,
      elapsed: this.elapsedLabel(),
      history: this.getHistorySummary(),
      streamLog: this.streamLog.slice(-60),
    };
  }

  emitState() {
    this.emit('state', this.getSnapshot());
  }

  logStreamEvent(entry) {
    const event = {
      id: this.nextEventId++,
      t: entry.t || this.elapsedLabel(),
      ...entry,
    };
    this.streamLog.push(event);
    if (this.streamLog.length > 150) {
      this.streamLog = this.streamLog.slice(-150);
    }
    this.emit('stream', event);
    return event;
  }

  updateStreamIntent(eventId, intent) {
    const found = this.streamLog.find((e) => e.id === eventId);
    if (found) {
      found.intent = intent;
      this.emit('stream_update', found);
    }
  }

  updateStreamTranscript(eventId, transcript) {
    const found = this.streamLog.find((e) => e.id === eventId);
    if (found) {
      found.transcript = transcript;
      this.emit('stream_update', found);
    }
  }

  setAgyStatus(patch) {
    this.state.agyStatus = { ...this.state.agyStatus, ...patch };
    this.emit('agy_status', this.state.agyStatus);
  }

  ensureTrack(name, defaults) {
    if (!this.state.tracks[name]) {
      const existingCount = Object.keys(this.state.tracks).length;
      this.state.tracks[name] = {
        name,
        role: defaults.role || 'harmony',
        inst: defaults.inst || 'disco_piano',
        muted: false,
        gain: defaults.gain ?? 0.75,
        pan: defaults.pan ?? 0,
        midiChannel: defaults.midiChannel ?? ((existingCount % 15) + 1),
        fx: { ...DEFAULT_FX, ...(defaults.fx || {}) },
        notes: [],
      };
    } else if (defaults.inst) {
      this.state.tracks[name].inst = defaults.inst;
    }
    return this.state.tracks[name];
  }

  refreshVisualEnergy() {
    const activeTracks = Object.values(this.state.tracks).filter((t) => !t.muted && t.notes.length > 0);
    const count = activeTracks.length;
    this.state.visuals.intensity = Math.min(1.0, 0.45 + count * 0.14);
    this.state.visuals.showBlockClusters = count >= 3;
    this.state.visuals.showGoldDiscs = count >= 4 || this.state.style === 'disco';
    this.state.visuals.coreGlow = Math.min(1.0, 0.4 + count * 0.15);
  }

  regenerateDerivedTracks() {
    if (this.state.progression.length === 0) {
      this.state.progression = defaultProgressionForKey(this.state.session);
    }
    for (const track of Object.values(this.state.tracks)) {
      if (track.role === 'harmony') {
        track.notes = generateHarmonyNotes(
          this.state.progression,
          this.state.bars,
          this.state.bpm,
          this.state.style,
          this.state.voicing,
        );
      } else if (track.role === 'bass') {
        track.notes = generateBasslineNotes(
          this.state.progression,
          this.state.bars,
          this.state.bpm,
          this.state.style,
        );
      } else if (track.role === 'arp') {
        track.notes = generateArpNotes(
          this.state.progression,
          this.state.bars,
          this.state.bpm,
          this.state.style,
          track.fx?.octave || 1,
        );
      } else if (track.role === 'drums') {
        track.notes = generateDrumNotes(this.state.bars, this.state.bpm, this.state.style);
      }
    }
  }

  // === DAW TOOL IMPLEMENTATIONS ===

  generateHarmony({ instrument = 'disco_piano', track = 'harmony', style, voicing } = {}) {
    this.pushHistory(`Generate harmony (${instrument})`);
    if (style) this.state.style = style.toLowerCase();
    if (voicing) this.state.voicing = normalizeVoicingStyle(voicing);
    if (this.state.progression.length === 0) {
      this.state.progression = defaultProgressionForKey(this.state.session);
    }
    const tr = this.ensureTrack(track, {
      role: 'harmony',
      inst: instrument,
      gain: 0.72,
      midiChannel: 1,
      fx: instrument === 'organ'
        ? { filterCutoff: 4200, chorus: 0.55, reverb: 0.35, attack: 0.01, release: 0.18 }
        : { filterCutoff: 4800, reverb: 0.3, delay: 0.18, attack: 0.008, release: 0.25 },
    });
    tr.inst = instrument;
    tr.muted = false;
    tr.notes = generateHarmonyNotes(
      this.state.progression,
      this.state.bars,
      this.state.bpm,
      this.state.style,
      this.state.voicing,
    );
    this.state.playing = true;
    this.refreshVisualEnergy();
    const intent = {
      action: 'compose.generate_harmony',
      inst: instrument,
      track,
      voicing: this.state.voicing,
      chords: this.state.progression.map((p) => p.chord),
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return {
      ok: true,
      track,
      inst: instrument,
      voicing: this.state.voicing,
      noteCount: tr.notes.length,
      progression: this.state.progression,
    };
  }

  setStyle({ style = 'disco', includeDrums = true, voicing } = {}) {
    const s = String(style).toLowerCase();
    this.pushHistory(`Set style: ${s}`);
    this.state.style = s;
    if (voicing) this.state.voicing = normalizeVoicingStyle(voicing);
    this.state.visuals.palette = STYLE_PALETTES[s] || 'magenta_cyan';
    if (s === 'disco') {
      this.state.visuals.showGoldDiscs = true;
      if (this.state.bpm < 112 || this.state.bpm > 132) this.state.bpm = 122;
    } else if (s === 'techno') {
      if (this.state.bpm < 126) this.state.bpm = 132;
    } else if (s === 'lofi') {
      this.state.bpm = 86;
    }

    if (includeDrums) {
      const drums = this.ensureTrack('drums', {
        role: 'drums',
        inst: 'disco_drums',
        gain: 0.82,
        midiChannel: 10,
      });
      drums.muted = false;
    }

    this.regenerateDerivedTracks();
    this.state.playing = true;
    this.refreshVisualEnergy();
    const intent = { action: 'compose.set_style', style: s, bpm: this.state.bpm };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return { ok: true, style: s, bpm: this.state.bpm, palette: this.state.visuals.palette };
  }

  setProgression({ chords = [], key, voicing } = {}) {
    const preview = (chords || [])
      .map((c) => (typeof c === 'string' ? c.trim() : c?.chord))
      .filter(Boolean)
      .slice(0, 4)
      .join(' → ');
    this.pushHistory(preview ? `Set progression: ${preview}` : 'Set progression');
    if (key) this.state.session = key;
    if (voicing) this.state.voicing = normalizeVoicingStyle(voicing);
    const normalized = [];
    for (const entry of chords) {
      if (typeof entry === 'string') {
        normalized.push({ chord: entry.trim(), bars: 1 });
      } else if (entry && entry.chord) {
        normalized.push({ chord: String(entry.chord).trim(), bars: Number(entry.bars) || 1 });
      }
    }
    if (normalized.length === 0) {
      normalized.push(...defaultProgressionForKey(this.state.session));
    }

    const totalBars = normalized.reduce((acc, c) => acc + c.bars, 0);
    if (totalBars >= 2 && totalBars <= 16) {
      this.state.bars = totalBars;
      this.state.window = `${totalBars} bars (${totalBars * 4} beats)`;
    }
    this.state.progression = normalized;

    // Ensure harmony track exists so the progression is immediately audible
    if (!Object.values(this.state.tracks).some((t) => t.role === 'harmony')) {
      this.ensureTrack('harmony', { role: 'harmony', inst: 'disco_piano', gain: 0.72, midiChannel: 1 });
    }
    this.regenerateDerivedTracks();
    this.state.playing = true;
    this.refreshVisualEnergy();
    const intent = {
      action: 'compose.set_progression',
      voicing: this.state.voicing,
      chords: normalized.map((c) => (c.bars > 1 ? `${c.chord} (${c.bars} bars)` : c.chord)),
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return { ok: true, progression: normalized, voicing: this.state.voicing, window: this.state.window };
  }

  generateBassline({ instrument = 'disco_bass', track = 'bass', style } = {}) {
    this.pushHistory(`Generate bassline (${instrument})`);
    if (style) this.state.style = style.toLowerCase();
    if (this.state.progression.length === 0) {
      this.state.progression = defaultProgressionForKey(this.state.session);
    }
    const tr = this.ensureTrack(track, {
      role: 'bass',
      inst: instrument,
      gain: 0.85,
      midiChannel: 2,
      fx: { filterCutoff: 1400, resonance: 4.5, reverb: 0.06, delay: 0.05, drive: 0.18 },
    });
    tr.inst = instrument;
    tr.muted = false;
    tr.notes = generateBasslineNotes(
      this.state.progression,
      this.state.bars,
      this.state.bpm,
      this.state.style,
    );
    this.state.playing = true;
    this.refreshVisualEnergy();
    const intent = { action: 'compose.generate_bassline', inst: instrument, track };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return { ok: true, track, inst: instrument, noteCount: tr.notes.length };
  }

  generateArp({ instrument = 'sparkle_arp', track = 'arp', octave = 1 } = {}) {
    this.pushHistory(`Generate arp (${instrument})`);
    if (this.state.progression.length === 0) {
      this.state.progression = defaultProgressionForKey(this.state.session);
    }
    const tr = this.ensureTrack(track, {
      role: 'arp',
      inst: instrument,
      gain: 0.58,
      pan: 0.18,
      midiChannel: 3,
      fx: { filterCutoff: 7600, resonance: 2.0, reverb: 0.52, delay: 0.45, chorus: 0.4, octave },
    });
    tr.inst = instrument;
    tr.fx.octave = octave;
    tr.muted = false;
    tr.notes = generateArpNotes(
      this.state.progression,
      this.state.bars,
      this.state.bpm,
      this.state.style,
      octave,
    );
    this.state.playing = true;
    this.refreshVisualEnergy();
    const intent = { action: 'compose.generate_arp', inst: instrument, track, octave };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return { ok: true, track, inst: instrument, noteCount: tr.notes.length };
  }

  generateDrums({ style, track = 'drums' } = {}) {
    const s = (style || this.state.style || 'disco').toLowerCase();
    this.pushHistory(`Generate drums (${s})`);
    const tr = this.ensureTrack(track, {
      role: 'drums',
      inst: 'disco_drums',
      gain: 0.84,
      midiChannel: 10,
      fx: { reverb: 0.14, drive: 0.12 },
    });
    tr.muted = false;
    tr.notes = generateDrumNotes(this.state.bars, this.state.bpm, s);
    this.state.playing = true;
    this.refreshVisualEnergy();
    const intent = { action: 'compose.generate_drums', style: s, track };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return { ok: true, track, style: s, noteCount: tr.notes.length };
  }

  setPatch({ track = 'harmony', instrument, gain, muted, pan, voicing, fx = {} } = {}) {
    const detail = instrument || (typeof muted === 'boolean' ? (muted ? 'mute' : 'unmute') : voicing || 'fx');
    this.pushHistory(`Patch ${track} (${detail})`);
    let tr = this.state.tracks[track];
    if (!tr) {
      // Try matching by role or fallback to harmony
      tr = Object.values(this.state.tracks).find((t) => t.role === track) || this.state.tracks.harmony;
    }
    if (!tr) {
      tr = this.ensureTrack(track, { role: 'harmony', inst: instrument || 'organ' });
    }
    if (instrument) tr.inst = instrument;
    if (typeof gain === 'number') tr.gain = Math.max(0, Math.min(1.2, gain));
    if (typeof muted === 'boolean') tr.muted = muted;
    if (typeof pan === 'number') tr.pan = Math.max(-1, Math.min(1, pan));
    if (fx && typeof fx === 'object') {
      tr.fx = { ...tr.fx, ...fx };
    }
    if (voicing) {
      this.state.voicing = normalizeVoicingStyle(voicing);
      if (tr.role === 'harmony') {
        if (this.state.progression.length === 0) {
          this.state.progression = defaultProgressionForKey(this.state.session);
        }
        tr.notes = generateHarmonyNotes(
          this.state.progression,
          this.state.bars,
          this.state.bpm,
          this.state.style,
          this.state.voicing,
        );
      }
    }
    this.refreshVisualEnergy();
    const intent = {
      action: 'compose.set_patch',
      track: tr.name,
      inst: tr.inst,
      ...(voicing ? { voicing: this.state.voicing } : {}),
      ...(typeof muted === 'boolean' ? { muted } : {}),
      ...(Object.keys(fx || {}).length > 0 ? { fx } : {}),
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return {
      ok: true,
      track: tr.name,
      inst: tr.inst,
      gain: tr.gain,
      muted: tr.muted,
      voicing: this.state.voicing,
      fx: tr.fx,
    };
  }

  transcribeVocalMelody({
    notes = [],
    track = 'topLine',
    instrument = 'lead_synth',
    snapToKey = true,
  } = {}) {
    this.pushHistory(`Transcribe melody (${track})`);
    const quantized = quantizeTranscribedNotes(
      notes,
      this.state.bars,
      this.state.bpm,
      this.state.session,
      snapToKey,
    );
    const tr = this.ensureTrack(track, {
      role: 'lead',
      inst: instrument,
      gain: 0.78,
      pan: -0.1,
      midiChannel: 4,
      fx: { filterCutoff: 6200, reverb: 0.42, delay: 0.34, chorus: 0.35, attack: 0.02, release: 0.35 },
    });
    tr.inst = instrument;
    tr.muted = false;
    tr.notes = quantized;
    this.state.playing = true;
    this.refreshVisualEnergy();
    const intent = {
      action: 'transcribe.vocal_melody',
      inst: instrument,
      track,
      notes: quantized.slice(0, 8).map((n) => ({
        note: n.note,
        dur: n.dur,
        beat: n.beat,
        hz: n.hz,
      })),
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return { ok: true, track, inst: instrument, noteCount: quantized.length, notes: quantized };
  }

  sessionControl({ bpm, key, bars, playing, clearTrack, clearAll, visuals } = {}) {
    const hasMusicalChange = Boolean(
      (typeof bpm === 'number' && bpm >= 50 && bpm <= 200) ||
      (typeof key === 'string' && key.trim()) ||
      (typeof bars === 'number' && bars >= 1 && bars <= 16) ||
      clearAll ||
      (clearTrack && this.state.tracks[clearTrack]) ||
      (visuals && typeof visuals === 'object' && Object.keys(visuals).length > 0),
    );
    if (hasMusicalChange) {
      const label = clearAll
        ? 'Clear session'
        : clearTrack
          ? `Clear track: ${clearTrack}`
          : bpm
            ? `Set tempo: ${Math.round(bpm)} BPM`
            : key
              ? `Set key: ${key.trim()}`
              : bars
                ? `Set length: ${Math.round(bars)} bars`
                : 'Update visuals';
      this.pushHistory(label);
    }

    if (typeof bpm === 'number' && bpm >= 50 && bpm <= 200) {
      this.state.bpm = Math.round(bpm);
    }
    if (typeof key === 'string' && key.trim()) {
      this.state.session = key.trim();
    }
    if (typeof bars === 'number' && bars >= 1 && bars <= 16) {
      this.state.bars = Math.round(bars);
      this.state.window = `${this.state.bars} bars (${this.state.bars * 4} beats)`;
    }
    if (typeof playing === 'boolean') {
      this.state.playing = playing;
    }
    if (clearAll) {
      this.state.tracks = {};
      this.state.progression = [];
    } else if (clearTrack && this.state.tracks[clearTrack]) {
      delete this.state.tracks[clearTrack];
    }
    if (visuals && typeof visuals === 'object') {
      this.state.visuals = { ...this.state.visuals, ...visuals };
    }
    if ((bpm || key || bars) && Object.keys(this.state.tracks).length > 0) {
      this.regenerateDerivedTracks();
    }
    this.refreshVisualEnergy();
    const intent = {
      action: 'session.control',
      ...(bpm ? { bpm: this.state.bpm } : {}),
      ...(key ? { key: this.state.session } : {}),
      ...(typeof playing === 'boolean' ? { playing } : {}),
      ...(clearTrack ? { clearTrack } : {}),
      ...(clearAll ? { clearAll: true } : {}),
      ...(visuals ? { visuals } : {}),
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return {
      ok: true,
      session: this.state.session,
      bpm: this.state.bpm,
      window: this.state.window,
      playing: this.state.playing,
      tracks: Object.keys(this.state.tracks),
    };
  }

  undo({ steps = 1 } = {}) {
    if (this.undoStack.length === 0) {
      return {
        ok: false,
        error: 'Nothing to undo.',
        ...this.getHistorySummary(),
      };
    }
    const count = Math.max(1, Math.min(this.undoStack.length, Math.round(Number(steps) || 1)));
    let undoneEntry = null;
    for (let i = 0; i < count; i++) {
      const entry = this.undoStack.pop();
      this.redoStack.push({
        id: this.nextSnapshotId++,
        label: entry.label,
        timestamp: Date.now(),
        t: this.elapsedLabel(),
        state: this.captureMusicalState(),
      });
      this.applyMusicalState(entry.state);
      undoneEntry = entry;
    }

    const intent = {
      action: 'session.undo',
      steps: count,
      undone: undoneEntry?.label || null,
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return {
      ok: true,
      steps: count,
      undone: undoneEntry?.label || null,
      tracks: Object.keys(this.state.tracks),
      ...this.getHistorySummary(),
    };
  }

  redo({ steps = 1 } = {}) {
    if (this.redoStack.length === 0) {
      return {
        ok: false,
        error: 'Nothing to redo.',
        ...this.getHistorySummary(),
      };
    }
    const count = Math.max(1, Math.min(this.redoStack.length, Math.round(Number(steps) || 1)));
    let redoneEntry = null;
    for (let i = 0; i < count; i++) {
      const entry = this.redoStack.pop();
      this.undoStack.push({
        id: this.nextSnapshotId++,
        label: entry.label,
        timestamp: Date.now(),
        t: this.elapsedLabel(),
        state: this.captureMusicalState(),
      });
      this.applyMusicalState(entry.state);
      redoneEntry = entry;
    }

    const intent = {
      action: 'session.redo',
      steps: count,
      redone: redoneEntry?.label || null,
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return {
      ok: true,
      steps: count,
      redone: redoneEntry?.label || null,
      tracks: Object.keys(this.state.tracks),
      ...this.getHistorySummary(),
    };
  }

  saveTake({ name, description = '' } = {}) {
    const cleanName = String(name || '').trim() || `Take ${this.nextTakeNumber++}`;
    const key = cleanName.toLowerCase();
    const trackNames = Object.keys(this.state.tracks);
    const summary = `${this.state.session} · ${this.state.bpm} BPM · ${this.state.style} · ${trackNames.length} track${trackNames.length === 1 ? '' : 's'}`;
    const takeRecord = {
      name: cleanName,
      description: String(description || '').trim(),
      savedAt: Date.now(),
      t: this.elapsedLabel(),
      summary,
      state: this.captureMusicalState(),
    };
    this.takes.set(key, takeRecord);

    const intent = {
      action: 'session.save_take',
      name: cleanName,
      summary,
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return {
      ok: true,
      take: {
        name: takeRecord.name,
        description: takeRecord.description,
        savedAt: takeRecord.savedAt,
        t: takeRecord.t,
        summary: takeRecord.summary,
      },
      takes: this.listTakes(),
    };
  }

  findTake(query) {
    const raw = String(query || '').trim().toLowerCase();
    if (!raw) return null;
    if (this.takes.has(raw)) return this.takes.get(raw);

    const normalize = (s) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\b(the|my|version|take|back|to)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const normQuery = normalize(raw);
    let best = null;
    for (const take of this.takes.values()) {
      const nameLow = take.name.toLowerCase();
      const normName = normalize(take.name);
      if (nameLow.includes(raw) || raw.includes(nameLow)) {
        return take;
      }
      if (normQuery && normName && (normName.includes(normQuery) || normQuery.includes(normName))) {
        best = take;
      }
    }
    return best;
  }

  restoreTake({ name } = {}) {
    const found = this.findTake(name);
    if (!found) {
      return {
        ok: false,
        error: `No saved take matching "${name || ''}".`,
        takes: this.listTakes(),
      };
    }

    this.pushHistory(`Restore take: ${found.name}`);
    this.applyMusicalState(found.state);

    const intent = {
      action: 'session.restore_take',
      name: found.name,
      summary: found.summary,
    };
    this.logStreamEvent({ event: 'tool.call', intent });
    this.emitState();
    return {
      ok: true,
      restored: found.name,
      summary: found.summary,
      tracks: Object.keys(this.state.tracks),
      ...this.getHistorySummary(),
    };
  }
}
