# Gemini Helium disco demo — software to copy

Source clip: [Google, 18 Dec 2026](https://x.com/Google/status/2134039753381285922) (1 min 50 s). Google's follow-up: built in [Google Antigravity](https://antigravity.google/). As you speak, hum, or sing, Gemini Helium updates the track's code, audio, and 3D visuals in near real time.

This file describes the product in the clip, so it can be rebuilt. It is not a transcript of every word, and it is not Google's source.

## What it is

A live music studio with almost no visible UI. Two people sit on a couch with lapel mics and talk the track into existence. A model turns speech and humming into tool calls. Those calls edit a MIDI session, python synths, and a projected 3D visualizer while the music keeps playing.

Raph Dixon, who described the setup in replies on the thread, called it an invisible DAW:

- MIDI, plus python synths and open-source effects.
- Vocals can be recorded and effected.
- Speech becomes text. Helium reads the intention and calls a tool: MIDI composition, a synth patch, an effect, or pitch-and-timing analysis of a hum.
- The finished track in the clip took hours of trial and error. The video is a cut of that session.

Browser tab on the laptop: **Helium · 3D Composer Studio**.

## What happens in the clip

Times are positions in the 110-second video. Overlay times (`3.00s`, `44.48s`) are the session clock inside the app, not the video clock.

1. **0:00–0:08.** Couch, lapel mics, a small purple lamp between them. A `JSON_STREAM` overlay prints the live session. Header fields that read clearly: key `D minor`, `bpm` `122`, plus a `window` field whose exact range is not readable. Spoken lines and the intents under them:
   - `3.00s` `voice.prompt` — "We want some chords." → `compose.generate_harmony` with an instrument field (cut off on screen).
   - `3.90s` — "We want them to be kind of disco-y." → `compose.set_style`, `style`: `disco`.
   - `5.44s` — "D minor 7, 2 bars, into F major 7, into G." → `compose.set_progression`, `chords` starting `["Dm7", …]`.
2. **0:10–0:16.** Cut to a projector. A neon tunnel visualizer is already running in time with the track: concentric rings, a lane of cyan blocks, floating slabs, magenta and blue wash.
3. **0:16.** "Can you change it to more like an organ sound, but like with…" logged as `voice.prompt` on `voice_engine`. The intent line is still `voice.prompt`, so this utterance has not been turned into a finished tool call yet.
4. **0:22.** "Let's bring in a bass line." → `compose.generate_bassline`.
5. **0:34.** A pitch list scrolls: note `D4`, duration, beat (`1/16`, `1/8`), `hz` `293.7`. This is a hum or sung phrase quantized onto the grid.
6. **0:36.** Reactions are logged too: "Nice." and at `36.32s` "That's sick." Both stay `voice.prompt`. The stream records talk, it does not only record commands.
7. **0:40.** Timbre talk, still on `voice_engine`: "arpeggiator type thing… kind of…" and "sparkling on top of everything."
8. **0:44.** `44.48s` — transcript starts "Bring in…" and is cut off on screen.
9. **0:50.** A hummed melody becomes a lead part: action `transcribe.vocal_melody`, instrument `lead_synth`, then `transcribe_notes` on track `topLine`. Readable notes include `hz` `880.0` (about 1.48 s, beat `1/2`), `784.0`, `698.5`, `659.3` (A5, G5, F5, E5), each with duration and beat.
10. **0:56–1:40.** The arrangement plays. Overhead shots show the laptop on a side desk, studio monitors, a hardware keyboard, the projector, and people moving in front of the visualizer. The picture shifts from the cyan lane to gold discs, block clusters, and a bright core. No one is clicking a piano roll.
11. **1:46.** End card: a glowing ring and the words **Gemini Helium**.

## The product, as a system

Four pieces, running at once.

### 1. Ears

Always-on microphones. Two kinds of input:

- **Talk.** Transcribed to text and appended to the stream as `voice.prompt`, with a session timestamp.
- **Hum or sing.** Pitch and timing are measured and written as notes: name, duration in seconds and milliseconds, beat division, frequency in Hz.

Casual talk ("Nice.", "That's sick.") is logged the same way as commands. The model has to tell a request from chatter.

### 2. Intent and tools

Each prompt is paired with an `intent` object: an `action`, plus arguments. Actions readable in the clip:

| Spoken ask | Action | Arguments seen |
|---|---|---|
| "We want some chords." | `compose.generate_harmony` | an instrument field |
| "…kind of disco-y." | `compose.set_style` | `style`: `disco` |
| "D minor 7, 2 bars, into F major 7, into G." | `compose.set_progression` | `chords`: `Dm7` and the chords that follow |
| "Let's bring in a bass line." | `compose.generate_bassline` | instrument field, cut off |
| organ / arpeggiator / "sparkling on top" | still `voice.prompt` in the frames shown | `inst`: `voice_engine` |
| a hummed line | `transcribe.vocal_melody` | `inst`: `lead_synth`, track `topLine`, a `notes` list |

Helium chooses the tool. The synths and effects underneath are ordinary code (python synths, open-source effects), which the model edits.

### 3. The session

One shared piece of state, visible in the overlay:

- key (`D minor`)
- tempo (`122`)
- a time `window`
- tracks addressed by name (`topLine`) and by instrument (`lead_synth`, and the harmony instrument)
- notes on a beat grid (`1/2`, `1/8`, `1/16`)

New calls edit that state. They do not restart the piece. Chords, style, bass, and a hummed topline stack on the same loop.

### 4. Picture

A full-screen 3D scene, projected on the wall, driven from the same laptop. What it looks like:

- A tunnel of glowing rings, camera moving forward.
- A lane of cyan blocks receding to the vanishing point, like a rhythm-game highway.
- Floating slabs and, later, clusters of white blocks and gold discs.
- Short dashes and ovals arranged like a waveform or a melody, sitting in the tunnel.
- Palette moves between magenta, purple, and blue as the arrangement changes.
- A small dark pill sits at the bottom center. The label is not readable enough to quote.
- People stand in the beam. Their shadows fall on the picture. The scene is the room's light, not a window they stare into.

Google's line is that code, audio, and this visual update together, in near real time.

## Shape of one event

The overlay is a scrolling log titled `JSON_STREAM`. Events look like this. Strings below are the ones that read clearly. Fields that were cut off are marked.

```json
{
  "session": "D minor",
  "bpm": 122,
  "window": "<present, not readable>"
}
```

```json
{
  "t": "3.90s",
  "event": "voice.prompt",
  "transcript": "We want them to be kind of disco-y.",
  "intent": { "action": "compose.set_style", "style": "disco" }
}
```

```json
{
  "t": "5.44s",
  "event": "voice.prompt",
  "transcript": "D minor 7, 2 bars, into F major 7, into G.",
  "intent": {
    "action": "compose.set_progression",
    "chords": ["Dm7"]
  }
}
```

```json
{
  "note": "D4",
  "dur": "0.20s (197ms)",
  "beat": "1/16",
  "hz": 293.7
}
```

```json
{
  "action": "transcribe.vocal_melody",
  "inst": "lead_synth",
  "track": "topLine",
  "notes": [
    { "dur": "0.20s (200ms)", "beat": "1/2", "hz": 880.0 }
  ]
}
```

## What to build if the goal is this product

1. A looping session: key, BPM, a bar window, named tracks.
2. Instruments as code: at least a chord synth, a bass, and a lead. Disco-leaning patches (organ, arpeggio, something bright on top) because that is what they ask for out loud.
3. A tool list the model can call: generate harmony, set style, set a chord progression with bar lengths, generate a bassline, change a patch, transcribe a vocal melody onto a track.
4. A mic path that timestamps every utterance, and a second path that turns a hum into notes with pitch, duration, and a beat position.
5. A rule for ignoring chatter, or for logging it without firing a tool. The clip logs both.
6. A 3D view bound to the same clock as the music: tunnel, lane, blocks, rings, color that follows the section. Full screen, meant to be projected.
7. The interface is the room. The debug view is the JSON stream. There is no piano roll in the clip.

## Limits of this description

- The video is edited. Dixon said the chords and sounds took hours, with a lot of failed tries left out.
- Google has not published this demo's code. The tool names above are from the on-screen overlay, read off 1280×720 frames. A few arguments are cut off at the edge of the frame (`generate_harmony`'s instrument, the rest of the chord array, the `window` string, the pill label, the end of "Bring in…").
- "Near real time" is Google's claim for the system. The clip does not show the latency of each edit.
- Antigravity is the agent environment they built it in, with voice mode and Gemini Helium doing the tool calls. The music engine itself is described as MIDI, python synths, and open-source effects, not as a closed Google instrument.

## Sources

- Post: https://x.com/Google/status/2134039753381285922
- Google's reply on the same thread: built in Antigravity; speech, humming, and singing update code, audio, and 3D visuals.
- Raph Dixon on the setup: https://x.com/raph_dixon/status/2134097120122872202 and https://x.com/raph_dixon/status/2134262834280439994
- Helium model post (the model, not the music app): https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-helium/
