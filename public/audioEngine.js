// Procedural Web Audio Synth Engine + Optional Web MIDI Output for Helium · 3D Composer Studio

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class StudioAudioEngine {
  constructor({ onNoteTriggered } = {}) {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;
    this.reverbSend = null;
    this.delaySend = null;
    this.delayNode = null;
    this.noiseBuffer = null;

    this.state = null;
    this.isRunning = false;
    this.timerId = null;

    // Sample-accurate 16th-note step scheduler (never restarts when tracks update!)
    this.currentStep = 0;
    this.nextStepTime = 0;
    this.lookaheadMs = 25;
    this.scheduleAheadSec = 0.12;
    this.startTime = 0;

    this.onNoteTriggered = onNoteTriggered || (() => {});
    this.freqData = new Uint8Array(128);
    this.timeData = new Uint8Array(128);

    // Optional Web MIDI Out
    this.midiAccess = null;
    this.selectedMidiOutput = null;
  }

  async init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();

    // Master chain: bus -> compressor -> masterGain -> analyser -> destination
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 5;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.14;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.82;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.78;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.frequencyBinCount);

    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    // Lush algorithmic reverb send
    const convolver = this.ctx.createConvolver();
    convolver.buffer = this._createReverbImpulse(2.1, 2.6);
    const reverbReturn = this.ctx.createGain();
    reverbReturn.gain.value = 0.42;
    this.reverbSend = this.ctx.createGain();
    this.reverbSend.gain.value = 1.0;
    this.reverbSend.connect(convolver);
    convolver.connect(reverbReturn);
    reverbReturn.connect(this.compressor);

    // Tempo-synced stereo-ish echo delay send
    this.delaySend = this.ctx.createGain();
    this.delaySend.gain.value = 1.0;
    this.delayNode = this.ctx.createDelay(2.0);
    this.delayNode.delayTime.value = 0.37; // updated dynamically with BPM
    const delayFilter = this.ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 3600;
    const delayFeedback = this.ctx.createGain();
    delayFeedback.gain.value = 0.38;
    const delayReturn = this.ctx.createGain();
    delayReturn.gain.value = 0.35;

    this.delaySend.connect(this.delayNode);
    this.delayNode.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(this.delayNode);
    delayFilter.connect(delayReturn);
    delayReturn.connect(this.compressor);

    // Pre-built white noise buffer for snare/hats/clap
    this.noiseBuffer = this._createNoiseBuffer();

    this.startTime = this.ctx.currentTime;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this._startScheduler();
  }

  async listMidiOutputs() {
    if (!navigator.requestMIDIAccess) return [];
    try {
      this.midiAccess = await navigator.requestMIDIAccess();
      return Array.from(this.midiAccess.outputs.values()).map((o) => ({
        id: o.id,
        name: o.name || o.id,
      }));
    } catch {
      return [];
    }
  }

  selectMidiOutput(id) {
    if (!this.midiAccess || !id) {
      this.selectedMidiOutput = null;
      return;
    }
    this.selectedMidiOutput = this.midiAccess.outputs.get(id) || null;
  }

  updateState(newState) {
    this.state = newState;
    if (this.delayNode && this.ctx && newState?.bpm) {
      // Dotted 8th delay for disco shimmer
      const dottedEighth = (60 / newState.bpm) * 0.75;
      this.delayNode.delayTime.setTargetAtTime(dottedEighth, this.ctx.currentTime, 0.05);
    }
  }

  _startScheduler() {
    if (this.timerId) return;
    this.isRunning = true;
    this.timerId = setInterval(() => this._schedulerTick(), this.lookaheadMs);
  }

  _schedulerTick() {
    if (!this.ctx || !this.state || !this.state.playing) return;
    const bpm = Math.max(50, Math.min(200, Number(this.state.bpm) || 122));
    const totalBars = Math.max(1, Number(this.state.bars) || 4);
    const totalSteps = totalBars * 16;
    const stepDurSec = 60 / bpm / 4; // 16th note duration

    if (this.nextStepTime < this.ctx.currentTime - 0.25) {
      this.nextStepTime = this.ctx.currentTime + 0.03;
    }

    while (this.nextStepTime < this.ctx.currentTime + this.scheduleAheadSec) {
      const stepIndex = this.currentStep % totalSteps;
      const beatPos = stepIndex / 4;
      this._scheduleBeat(beatPos, this.nextStepTime, bpm);
      this.nextStepTime += stepDurSec;
      this.currentStep = (this.currentStep + 1) % totalSteps;
    }
  }

  _scheduleBeat(beatPos, time, bpm) {
    const tracks = this.state?.tracks || {};
    const secPerBeat = 60 / bpm;

    for (const track of Object.values(tracks)) {
      if (track.muted || !Array.isArray(track.notes)) continue;
      for (const note of track.notes) {
        // Match notes within a half-16th window of beatPos
        if (Math.abs(note.startBeat - beatPos) < 0.06) {
          const durSec = Math.max(0.06, (note.durationBeats || 0.25) * secPerBeat);
          this._triggerSynth(track, note, time, durSec);
          this._sendMidiNote(track, note, durSec);

          // Notify visualizer close to audio playback time
          const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
          setTimeout(() => this.onNoteTriggered(track, note), delayMs);
        }
      }
    }
  }

  _sendMidiNote(track, note, durSec) {
    if (!this.selectedMidiOutput) return;
    const ch = Math.max(0, Math.min(15, (track.midiChannel || 1) - 1));
    const midi = Math.max(0, Math.min(127, Math.round(note.midi || 60)));
    const vel = Math.max(1, Math.min(127, Math.round((note.velocity || 0.8) * 127)));
    try {
      this.selectedMidiOutput.send([0x90 | ch, midi, vel]);
      setTimeout(() => {
        try {
          this.selectedMidiOutput?.send([0x80 | ch, midi, 0]);
        } catch {}
      }, Math.max(30, durSec * 1000));
    } catch {}
  }

  _routeVoice(voiceOut, track, time, durSec) {
    const fx = track.fx || {};
    const gainNode = this.ctx.createGain();
    gainNode.gain.value = Math.max(0, Math.min(1.2, track.gain ?? 0.72));

    let chain = voiceOut;
    chain.connect(gainNode);

    if (typeof this.ctx.createStereoPanner === 'function' && track.pan) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, track.pan));
      gainNode.connect(panner);
      panner.connect(this.compressor);
    } else {
      gainNode.connect(this.compressor);
    }

    if ((fx.reverb ?? 0.2) > 0.02) {
      const revSend = this.ctx.createGain();
      revSend.gain.value = fx.reverb * 0.75;
      gainNode.connect(revSend);
      revSend.connect(this.reverbSend);
    }
    if ((fx.delay ?? 0.1) > 0.02) {
      const delSend = this.ctx.createGain();
      delSend.gain.value = fx.delay * 0.6;
      gainNode.connect(delSend);
      delSend.connect(this.delaySend);
    }

    setTimeout(() => {
      try {
        gainNode.disconnect();
      } catch {}
    }, (durSec + 1.5) * 1000);
  }

  _triggerSynth(track, note, time, durSec) {
    const inst = track.inst || 'disco_piano';
    const fx = track.fx || {};
    const freq = note.hz || midiToHz(note.midi || 60);
    const vel = Math.max(0.08, Math.min(1.0, note.velocity ?? 0.8));

    if (inst === 'disco_drums' || track.role === 'drums') {
      this._triggerDrum(note.midi, time, vel, track);
      return;
    }

    const out = this.ctx.createGain();
    out.gain.setValueAtTime(0.0001, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(fx.filterCutoff || 3600, time);
    filter.Q.setValueAtTime(fx.resonance || 1.8, time);
    filter.connect(out);

    const attack = fx.attack ?? 0.012;
    const release = fx.release ?? 0.22;
    const stopAt = time + durSec + release + 0.05;

    if (inst === 'organ') {
      // Additive Hammond drawbar organ with chorus detune
      const harmonics = [
        { mult: 0.5, amp: 0.22 },
        { mult: 1.0, amp: 0.42 },
        { mult: 2.0, amp: 0.28 },
        { mult: 3.0, amp: 0.14 },
        { mult: 4.0, amp: 0.09 },
      ];
      harmonics.forEach((h, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i === 1 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq * h.mult, time);
        osc.detune.setValueAtTime((i % 2 === 0 ? 1 : -1) * (fx.chorus ? fx.chorus * 12 : 5), time);
        const g = this.ctx.createGain();
        g.gain.value = h.amp * vel * 0.45;
        osc.connect(g);
        g.connect(filter);
        osc.start(time);
        osc.stop(stopAt);
      });
      out.gain.linearRampToValueAtTime(0.9, time + 0.012);
      out.gain.setValueAtTime(0.82, time + durSec);
      out.gain.exponentialRampToValueAtTime(0.0001, time + durSec + release);
    } else if (inst === 'disco_bass' || inst === 'synth_bass' || inst === 'acid_bass') {
      // Punchy sub + resonant sawtooth pluck
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = inst === 'acid_bass' ? 'square' : 'sine';
      osc1.frequency.setValueAtTime(freq, time);
      osc2.frequency.setValueAtTime(inst === 'disco_bass' ? freq * 0.5 : freq, time);

      const g1 = this.ctx.createGain();
      const g2 = this.ctx.createGain();
      g1.gain.value = 0.55 * vel;
      g2.gain.value = 0.52 * vel;
      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(filter);
      g2.connect(filter);

      const cutoff = fx.filterCutoff || 1400;
      filter.Q.setValueAtTime(inst === 'acid_bass' ? 9.5 : 4.2, time);
      filter.frequency.setValueAtTime(cutoff * 2.4, time);
      filter.frequency.exponentialRampToValueAtTime(Math.max(180, cutoff * 0.55), time + Math.min(0.22, durSec));

      out.gain.linearRampToValueAtTime(0.95, time + 0.008);
      out.gain.exponentialRampToValueAtTime(0.32, time + durSec);
      out.gain.exponentialRampToValueAtTime(0.0001, time + durSec + 0.12);

      osc1.start(time);
      osc2.start(time);
      osc1.stop(stopAt);
      osc2.stop(stopAt);
    } else if (inst === 'sparkle_arp') {
      // Crystalline shimmering FM/bell arpeggio
      const carrier = this.ctx.createOscillator();
      const mod = this.ctx.createOscillator();
      const modGain = this.ctx.createGain();
      carrier.type = 'triangle';
      mod.type = 'sine';
      carrier.frequency.setValueAtTime(freq, time);
      mod.frequency.setValueAtTime(freq * 3.0, time);
      modGain.gain.setValueAtTime(freq * 1.4, time);
      modGain.gain.exponentialRampToValueAtTime(20, time + durSec);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      const shimmer = this.ctx.createOscillator();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(freq * 2.0, time);
      const shimGain = this.ctx.createGain();
      shimGain.gain.value = 0.25 * vel;

      const carGain = this.ctx.createGain();
      carGain.gain.value = 0.42 * vel;

      carrier.connect(carGain);
      shimmer.connect(shimGain);
      carGain.connect(filter);
      shimGain.connect(filter);

      filter.frequency.setValueAtTime(fx.filterCutoff || 8200, time);
      out.gain.linearRampToValueAtTime(0.85, time + 0.005);
      out.gain.exponentialRampToValueAtTime(0.0001, time + durSec + 0.28);

      carrier.start(time);
      mod.start(time);
      shimmer.start(time);
      carrier.stop(stopAt + 0.15);
      mod.stop(stopAt + 0.15);
      shimmer.stop(stopAt + 0.15);
    } else if (inst === 'lead_synth') {
      // Bright expressive detuned synth lead with gentle vibrato
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, time);
      osc2.frequency.setValueAtTime(freq, time);
      osc1.detune.setValueAtTime(-7, time);
      osc2.detune.setValueAtTime(7, time);

      lfo.frequency.setValueAtTime(5.4, time);
      lfoGain.gain.setValueAtTime(7, time);
      lfo.connect(lfoGain);
      lfoGain.connect(osc1.detune);
      lfoGain.connect(osc2.detune);

      const mix = this.ctx.createGain();
      mix.gain.value = 0.36 * vel;
      osc1.connect(mix);
      osc2.connect(mix);
      mix.connect(filter);

      filter.frequency.setValueAtTime(Math.min(9000, (fx.filterCutoff || 5500) * 1.4), time);
      filter.frequency.exponentialRampToValueAtTime(fx.filterCutoff || 3400, time + 0.18);

      out.gain.linearRampToValueAtTime(0.9, time + attack);
      out.gain.setValueAtTime(0.75, time + durSec);
      out.gain.exponentialRampToValueAtTime(0.0001, time + durSec + release);

      osc1.start(time);
      osc2.start(time);
      lfo.start(time);
      osc1.stop(stopAt);
      osc2.stop(stopAt);
      lfo.stop(stopAt);
    } else if (inst === 'warm_pad') {
      [-10, 0, 10].forEach((det) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, time);
        osc.detune.setValueAtTime(det, time);
        const g = this.ctx.createGain();
        g.gain.value = 0.14 * vel;
        osc.connect(g);
        g.connect(filter);
        osc.start(time);
        osc.stop(stopAt + 0.3);
      });
      filter.frequency.setValueAtTime(fx.filterCutoff || 2200, time);
      out.gain.linearRampToValueAtTime(0.8, time + Math.min(0.25, durSec * 0.4));
      out.gain.exponentialRampToValueAtTime(0.0001, time + durSec + 0.45);
    } else {
      // disco_piano / electric_piano — bright percussive chord synth
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = inst === 'electric_piano' ? 'sine' : 'triangle';
      osc2.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq, time);
      osc2.frequency.setValueAtTime(freq * 2, time);
      osc2.detune.setValueAtTime(4, time);

      const g1 = this.ctx.createGain();
      const g2 = this.ctx.createGain();
      g1.gain.value = 0.34 * vel;
      g2.gain.value = (inst === 'electric_piano' ? 0.08 : 0.15) * vel;
      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(filter);
      g2.connect(filter);

      filter.frequency.setValueAtTime(fx.filterCutoff || 4800, time);
      filter.frequency.exponentialRampToValueAtTime(1400, time + Math.min(0.35, durSec));

      out.gain.linearRampToValueAtTime(0.92, time + 0.006);
      out.gain.exponentialRampToValueAtTime(0.35, time + durSec);
      out.gain.exponentialRampToValueAtTime(0.0001, time + durSec + release);

      osc1.start(time);
      osc2.start(time);
      osc1.stop(stopAt);
      osc2.stop(stopAt);
    }

    this._routeVoice(out, track, time, durSec);
  }

  _triggerDrum(midi, time, vel, track) {
    const out = this.ctx.createGain();
    out.gain.value = 1.0;

    if (midi === 36) {
      // Punchy 4-on-the-floor disco kick
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, time);
      osc.frequency.exponentialRampToValueAtTime(44, time + 0.11);
      g.gain.setValueAtTime(vel * 1.15, time);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);
      osc.connect(g);
      g.connect(out);
      osc.start(time);
      osc.stop(time + 0.36);
    } else if (midi === 38 || midi === 39) {
      // Snare / Disco clap
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(midi === 39 ? 1600 : 2200, time);
      bp.Q.value = midi === 39 ? 1.4 : 0.9;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(vel * 0.65, time);
      ng.gain.exponentialRampToValueAtTime(0.0001, time + (midi === 39 ? 0.19 : 0.16));
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(out);
      noise.start(time);
      noise.stop(time + 0.22);

      if (midi === 38) {
        const body = this.ctx.createOscillator();
        const bg = this.ctx.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(195, time);
        body.frequency.exponentialRampToValueAtTime(110, time + 0.08);
        bg.gain.setValueAtTime(vel * 0.5, time);
        bg.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);
        body.connect(bg);
        bg.connect(out);
        body.start(time);
        body.stop(time + 0.14);
      }
    } else {
      // Closed (42) or Open (46) Hi-Hat
      const isOpen = midi === 46;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(7200, time);
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(vel * (isOpen ? 0.34 : 0.26), time);
      hg.gain.exponentialRampToValueAtTime(0.0001, time + (isOpen ? 0.26 : 0.055));
      noise.connect(hp);
      hp.connect(hg);
      hg.connect(out);
      noise.start(time);
      noise.stop(time + (isOpen ? 0.28 : 0.07));
    }

    this._routeVoice(out, track, time, 0.35);
  }

  _createNoiseBuffer() {
    const len = this.ctx.sampleRate * 0.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _createReverbImpulse(durationSec, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const impulse = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return impulse;
  }

  getAudioMetrics() {
    const bpm = this.state?.bpm || 122;
    const now = this.ctx ? this.ctx.currentTime : performance.now() / 1000;
    const beatFloat = ((now - this.startTime) * bpm) / 60;
    const beatPhase = ((beatFloat % 1) + 1) % 1;

    if (!this.analyser) {
      return { bass: 0, mid: 0, high: 0, rms: 0, beatPhase, beatFloat, waveform: null };
    }
    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getByteTimeDomainData(this.timeData);

    const avgRange = (start, end) => {
      let sum = 0;
      const count = Math.max(1, end - start);
      for (let i = start; i < end && i < this.freqData.length; i++) sum += this.freqData[i];
      return sum / (count * 255);
    };

    const bass = avgRange(0, 8);
    const mid = avgRange(8, 36);
    const high = avgRange(36, 96);
    const rms = (bass * 0.5 + mid * 0.35 + high * 0.15);

    return { bass, mid, high, rms, beatPhase, beatFloat, waveform: this.timeData };
  }
}
