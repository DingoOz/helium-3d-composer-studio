// Speaks agy's stream-json protocol. The request picks the behaviour.
import { createInterface } from 'node:readline';

const emit = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const text = (t) => emit({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: t } });
const done = (response = '') => emit({ event: 'result', result: { status: 'SUCCESS', response } });

let turns = 0;
createInterface({ input: process.stdin }).on('line', (line) => {
  const content = JSON.parse(line).message.content;
  const ask = /Request: "(.*)"$/.exec(content)?.[1];
  turns++;
  if (!ask) { text('chat {}'); return done(); }
  if (ask === 'two things') {
    text('patch {"track":"chords","instru');
    text('ment":"organ"}\npatch {"track":"bass","gain":');
    return setTimeout(() => { text('0.9}'); done(); }, 150);
  }
  if (ask === 'small talk') { text('chat {}'); return done(); }
  if (ask === 'a harp') { text('say {"text":"There is no harp."}'); return done(); }
  if (ask === 'edit one note') { text('tools {}'); return done(); }
  if (ask === 'prose') { text('Sure, doing that now.'); return done(); }
  if (ask === 'only at the end') return done('control {"bpm":101}');
  if (ask === 'crash') return process.exit(1);
  if (ask === 'turn') { text(`control {"bpm":${100 + turns}}`); return done(); }
  done();
});
