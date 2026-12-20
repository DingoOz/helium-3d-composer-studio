// Main frontend controller for Helium · 3D Composer Studio
import { StudioAudioEngine } from './audioEngine.js';
import { StudioVisualizer } from './visualizer.js';
import { StudioEars } from './ears.js';

const canvas = document.getElementById('scene-canvas');
const audioUnlockBtn = document.getElementById('audio-unlock-btn');
const sessionBadge = document.getElementById('session-badge');
const sessionMeta = document.getElementById('session-meta');
const jsonLog = document.getElementById('json-log');
const jsonPanel = document.getElementById('json-panel');
const streamClock = document.getElementById('stream-clock');
const tracksRail = document.getElementById('tracks-rail');
const btnPlay = document.getElementById('btn-play');
const btnJson = document.getElementById('btn-json');
const btnProject = document.getElementById('btn-project');
const btnClear = document.getElementById('btn-clear');
const btnMic = document.getElementById('btn-mic');
const btnHum = document.getElementById('btn-hum');
const modelSelect = document.getElementById('model-select');
const midiSelect = document.getElementById('midi-select');
const promptForm = document.getElementById('prompt-form');
const promptInput = document.getElementById('prompt-input');
const interimCaption = document.getElementById('interim-caption');
const statusPill = document.getElementById('status-pill');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');

let state = null;
let audioUnlocked = false;
const bootTime = performance.now();

const visualizer = new StudioVisualizer(canvas);
const audio = new StudioAudioEngine({
  onNoteTriggered: (track, note) => {
    visualizer.spawnNoteBlock(track, note);
  },
});

async function ensureAudioUnlocked() {
  if (!audioUnlocked) {
    await audio.init();
    audioUnlocked = true;
    audioUnlockBtn.classList.add('hidden');
    if (state) audio.updateState(state);
    refreshMidiOutputs();
  } else if (audio.ctx?.state === 'suspended') {
    await audio.ctx.resume();
  }
}

document.addEventListener('pointerdown', () => {
  ensureAudioUnlocked().catch(() => {});
}, { once: true });

audioUnlockBtn.addEventListener('click', () => {
  ensureAudioUnlocked().catch(() => {});
});

async function refreshMidiOutputs() {
  const outputs = await audio.listMidiOutputs();
  midiSelect.innerHTML = '<option value="">MIDI Out: Built-in Web Audio</option>';
  for (const out of outputs) {
    const opt = document.createElement('option');
    opt.value = out.id;
    opt.textContent = `MIDI Out: ${out.name}`;
    midiSelect.appendChild(opt);
  }
}

midiSelect.addEventListener('change', () => {
  audio.selectMidiOutput(midiSelect.value);
});

// WebSocket connection to local Node server (which bridges unmodified `agy` + MCP)
let ws = null;
function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.onopen = () => {
    updateStatusPill();
  };

  ws.onmessage = (evt) => {
    let msg;
    try {
      msg = JSON.parse(evt.data);
    } catch {
      return;
    }

    if (msg.type === 'state') {
      state = msg.data;
      audio.updateState(state);
      visualizer.updateVisualState(state.visuals);
      renderSessionHeader();
      renderTracks();
      renderStreamLog(state.streamLog || []);
      updateStatusPill();
    } else if (msg.type === 'stream') {
      appendStreamCard(msg.data);
    } else if (msg.type === 'stream_update') {
      updateStreamCard(msg.data);
    } else if (msg.type === 'agy_status') {
      if (state) state.agyStatus = msg.data;
      updateStatusPill();
    } else if (msg.type === 'error') {
      interimCaption.textContent = `Error: ${msg.error}`;
      setTimeout(() => {
        if (interimCaption.textContent.startsWith('Error:')) interimCaption.textContent = '';
      }, 5000);
    }
  };

  ws.onclose = () => {
    statusDot.className = 'status-dot';
    statusText.textContent = 'Reconnecting to studio server…';
    setTimeout(connectWs, 1500);
  };
}

function sendWs(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatJsonHtml(obj) {
  const raw = JSON.stringify(obj, null, 2);
  return escapeHtml(raw)
    .replace(/"([^"]+)":/g, '<span class="k">"$1"</span>:')
    .replace(/: "([^"]*)"/g, ': <span class="s">"$1"</span>')
    .replace(/: (-?\d+(\.\d+)?)/g, ': <span class="n">$1</span>');
}

function renderSessionHeader() {
  if (!state) return;
  const chords = (state.progression || []).map((p) => p.chord).join(' → ') || 'empty';
  sessionBadge.textContent = `${state.session} · ${state.bpm} BPM · ${state.style}`;
  btnPlay.textContent = state.playing ? '▶ Playing' : '⏸ Paused';
  btnPlay.classList.toggle('active', Boolean(state.playing));

  if (state.agyStatus?.model && modelSelect.value !== state.agyStatus.model) {
    modelSelect.value = state.agyStatus.model;
  }

  const headerObj = {
    session: state.session,
    bpm: state.bpm,
    window: state.window,
    style: state.style,
    chords,
  };
  sessionMeta.innerHTML = formatJsonHtml(headerObj);
}

function createLogCard(entry) {
  const div = document.createElement('div');
  const isTool = entry.event === 'tool.call';
  const isPitch = entry.event === 'pitch.note' || entry.event === 'voice.hum';
  div.className = `log-card${isTool ? ' tool' : isPitch ? ' pitch' : ''}`;
  if (entry.id) div.dataset.entryId = String(entry.id);

  let display;
  if (entry.event === 'pitch.note') {
    display = {
      note: entry.note,
      dur: entry.dur,
      beat: entry.beat,
      hz: entry.hz,
    };
  } else if (entry.event === 'tool.call') {
    display = { t: entry.t, intent: entry.intent };
  } else {
    display = {
      t: entry.t,
      event: entry.event,
      inst: entry.inst || 'voice_engine',
      transcript: entry.transcript,
      ...(entry.intent ? { intent: entry.intent } : {}),
    };
  }
  div.innerHTML = formatJsonHtml(display);
  return div;
}

function updateStreamCard(entry) {
  if (!entry?.id) return;
  const existing = jsonLog.querySelector(`[data-entry-id="${entry.id}"]`);
  if (existing) {
    const replacement = createLogCard(entry);
    existing.replaceWith(replacement);
  }
}

function renderStreamLog(entries) {
  jsonLog.innerHTML = '';
  for (const entry of entries.slice(-40)) {
    jsonLog.appendChild(createLogCard(entry));
  }
  jsonLog.scrollTop = jsonLog.scrollHeight;
}

function appendStreamCard(entry) {
  jsonLog.appendChild(createLogCard(entry));
  while (jsonLog.children.length > 50) {
    jsonLog.removeChild(jsonLog.firstChild);
  }
  jsonLog.scrollTop = jsonLog.scrollHeight;
}

function renderTracks() {
  if (!state) return;
  const tracks = Object.values(state.tracks || {});
  tracksRail.innerHTML = '';

  if (tracks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'track-card';
    empty.innerHTML = `
      <div class="track-name">No tracks yet</div>
      <div class="track-meta">Click a phrase chip, speak into the mic, or type to start jamming with Gemini Helium.</div>
    `;
    tracksRail.appendChild(empty);
    return;
  }

  for (const tr of tracks) {
    const card = document.createElement('div');
    card.className = `track-card${tr.muted ? ' muted' : ''}`;
    card.innerHTML = `
      <div class="track-row">
        <span class="track-name">${escapeHtml(tr.name)}</span>
        <button class="mute-btn">${tr.muted ? 'UNMUTE' : 'MUTE'}</button>
      </div>
      <div class="track-row">
        <span class="track-inst">${escapeHtml(tr.inst)}</span>
        <span class="track-meta">${tr.notes?.length || 0} notes · ch ${tr.midiChannel}</span>
      </div>
    `;
    card.querySelector('.mute-btn').addEventListener('click', () => {
      ensureAudioUnlocked();
      sendWs({
        type: 'direct_tool',
        tool: 'compose_set_patch',
        args: { track: tr.name, muted: !tr.muted },
      });
    });
    tracksRail.appendChild(card);
  }
}

function updateStatusPill() {
  const agy = state?.agyStatus || {};
  statusDot.className = 'status-dot';

  if (ears.humActive) {
    statusDot.classList.add('thinking');
    statusText.textContent = '🎵 Humming capture live — press H or Hum to transcribe';
    return;
  }

  if (agy.thinking) {
    statusDot.classList.add('thinking');
    statusText.textContent = `Helium (${agy.model || 'gemini-helium-low'}) composing…`;
  } else if (agy.connected) {
    statusDot.classList.add('connected');
    const micLabel = ears.speechActive ? ' · 🎙 Listening' : '';
    statusText.textContent = `Helium · ${agy.model || 'gemini-helium-low'} ready${micLabel}`;
  } else if (agy.lastError) {
    statusText.textContent = `agy: ${agy.lastError}`;
  } else {
    statusText.textContent = `Starting unmodified agy (${agy.model || 'gemini-helium-low'})…`;
  }
}

// Dual-Path Ears (Talk Audio -> Gemini Helium Native Audio + Hum-to-MIDI)
const ears = new StudioEars({
  getBpm: () => state?.bpm || 122,
  onVoiceAudio: async (blob, durationMs) => {
    ensureAudioUnlocked();
    try {
      const resp = await fetch(`/api/voice-audio?durationMs=${encodeURIComponent(durationMs)}`, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'audio/webm' },
        body: blob,
      });
      const data = await resp.json();
      if (!data.ok) {
        interimCaption.textContent = `Voice error: ${data.error || 'failed'}`;
      } else {
        interimCaption.textContent = data.response ? `Helium: ${data.response}` : '';
        setTimeout(() => {
          if (interimCaption.textContent.startsWith('Helium:')) interimCaption.textContent = '';
        }, 4500);
      }
    } catch (err) {
      interimCaption.textContent = `Voice upload error: ${err.message}`;
    }
  },
  onInterim: (text) => {
    interimCaption.textContent = text || '';
  },
  onSpeechStatus: (active, label) => {
    btnMic.classList.toggle('live', active);
    btnMic.textContent = active ? '⏹ Send Voice' : '🎙 Talk';
    if (!active && label && label !== 'Mic off') {
      interimCaption.textContent = label;
    }
    updateStatusPill();
  },
  onHumNote: (noteObj) => {
    interimCaption.textContent = `🎵 ${noteObj.note} (${noteObj.hz} Hz · ${noteObj.beat})`;
    sendWs({ type: 'pitch_preview', ...noteObj });
  },
  onHumFinished: (notes) => {
    interimCaption.textContent = `Sending ${notes.length} hummed notes to Gemini Helium…`;
    sendWs({
      type: 'voice_prompt',
      transcript: `Transcribe my hummed melody (${notes.length} notes) onto topLine.`,
      source: 'vocal_pitch_engine',
      humNotes: notes,
    });
    setTimeout(() => {
      if (interimCaption.textContent.startsWith('Sending')) interimCaption.textContent = '';
    }, 3500);
  },
});

btnMic.addEventListener('click', async () => {
  await ensureAudioUnlocked();
  ears.toggleSpeech();
});

btnHum.addEventListener('click', async () => {
  await ensureAudioUnlocked();
  try {
    const active = await ears.toggleHum();
    btnHum.classList.toggle('hum-live', active);
    btnHum.textContent = active ? '⏹ Stop Hum' : '🎵 Hum';
    updateStatusPill();
  } catch (err) {
    interimCaption.textContent = `Mic error: ${err.message}`;
  }
});

promptForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  await ensureAudioUnlocked();
  const text = promptInput.value.trim();
  if (!text) return;
  promptInput.value = '';
  sendWs({ type: 'voice_prompt', transcript: text, source: 'voice_engine' });
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', async () => {
    await ensureAudioUnlocked();
    const prompt = chip.getAttribute('data-prompt');
    if (prompt) {
      sendWs({ type: 'voice_prompt', transcript: prompt, source: 'voice_engine' });
    }
  });
});

btnPlay.addEventListener('click', async () => {
  await ensureAudioUnlocked();
  sendWs({
    type: 'direct_tool',
    tool: 'session_control',
    args: { playing: !(state?.playing ?? true) },
  });
});

btnJson.addEventListener('click', () => {
  jsonPanel.classList.toggle('hidden');
  btnJson.classList.toggle('active', !jsonPanel.classList.contains('hidden'));
});

function toggleProjectionMode() {
  document.body.classList.toggle('projection-mode');
  const on = document.body.classList.contains('projection-mode');
  btnProject.classList.toggle('active', on);
}

btnProject.addEventListener('click', toggleProjectionMode);
statusPill.addEventListener('click', toggleProjectionMode);

btnClear.addEventListener('click', () => {
  sendWs({ type: 'direct_tool', tool: 'session_control', args: { clearAll: true } });
});

modelSelect.addEventListener('change', () => {
  sendWs({ type: 'set_model', model: modelSelect.value });
});

// Keyboard shortcuts (ignored while typing inside input)
window.addEventListener('keydown', async (e) => {
  if (document.activeElement === promptInput) return;
  if (e.code === 'Space') {
    e.preventDefault();
    btnPlay.click();
  } else if (e.key.toLowerCase() === 'f') {
    toggleProjectionMode();
  } else if (e.key.toLowerCase() === 'j') {
    btnJson.click();
  } else if (e.key.toLowerCase() === 'm') {
    btnMic.click();
  } else if (e.key.toLowerCase() === 'h') {
    btnHum.click();
  }
});

// 60fps render loop + live clock
function animate() {
  requestAnimationFrame(animate);
  const metrics = audio.getAudioMetrics();
  visualizer.render(metrics);
  streamClock.textContent = `${((performance.now() - bootTime) / 1000).toFixed(2)}s`;
}

connectWs();
animate();
