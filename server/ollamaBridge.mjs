// Stands in for `agy`: speaks the same stream-json on stdin/stdout, but asks an
// Ollama model and runs the tools it picks on the studio's own MCP server.
// Started by agyBridge.mjs with HELIUM_OLLAMA_URL, HELIUM_OLLAMA_MODEL and HELIUM_LANGUAGE set.

import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';

const OLLAMA = process.env.HELIUM_OLLAMA_URL;
const MODEL = process.env.HELIUM_OLLAMA_MODEL;
const LANGUAGE = new Intl.DisplayNames(['en'], { type: 'language' }).of(process.env.HELIUM_LANGUAGE || 'en');
const MCP = `http://127.0.0.1:${process.env.PORT || 4321}/mcp`;
const MAX_ROUNDS = 8;
const MAX_TURNS = 8; // Earlier turns sent along as context.

// The studio's model selector picks speed: low and medium skip thinking.
const level = process.argv[process.argv.indexOf('--model') + 1] || '';
const think = /-(high|xhigh)$/.test(level);

const emit = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);

const rules = readFileSync(new URL('../.agents/plugins/helium-daw/rules/AGENTS.md', import.meta.url), 'utf8');
const SYSTEM = `${rules}

## Ollama notes
- You only have the helium-daw tools. You cannot read files or listen to audio.
- Requests often come from speech recognition and may be slightly misheard. Pick the closest musical meaning.
- Write every reply in ${LANGUAGE}, in one short line.
- Never claim a change that no tool call made. If a tool returns an error, fix the arguments or say what failed.`;

// Node reports every network problem as "fetch failed". Name the host and the reason.
async function request(url, init) {
  try {
    return await fetch(url, { redirect: 'error', ...init });
  } catch (err) {
    const why = err.name === 'TimeoutError' ? 'no answer' : err.cause?.code || err.message;
    throw new Error(`Could not reach ${new URL(url).host} (${why})`);
  }
}

let rpcId = 0;
async function mcp(method, params) {
  const res = await request(MCP, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
    signal: AbortSignal.timeout(20_000),
  });
  const msg = await res.json();
  if (msg.error) throw new Error(msg.error.message);
  return msg.result;
}

let tools = null;
async function loadTools() {
  tools ??= (await mcp('tools/list', {})).tools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.inputSchema },
  }));
  return tools;
}

async function chat(messages) {
  const res = await request(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // No num_ctx here: a different value makes Ollama reload the model for everyone using it.
    body: JSON.stringify({
      model: MODEL,
      messages,
      tools: await loadTools(),
      stream: false,
      // Models without a thinking mode reject the field, so only send it when it is needed.
      ...(await canThink() ? { think } : {}),
      options: { temperature: 0.3 },
    }),
    signal: AbortSignal.timeout(240_000),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).message;
}

let thinking = null;
async function canThink() {
  if (thinking === null) {
    const res = await request(`${OLLAMA}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL }),
      signal: AbortSignal.timeout(20_000),
    });
    thinking = res.ok ? Boolean((await res.json()).capabilities?.includes('thinking')) : false;
  }
  return thinking;
}

const turns = [];

async function runTurn(content) {
  if (content.startsWith('[STUDIO MIC AUDIO')) {
    throw new Error('Ollama cannot listen to audio. Install whisper.cpp for voice commands, or type the request.');
  }
  const turn = [{ role: 'user', content }];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const reply = await chat([{ role: 'system', content: SYSTEM }, ...turns.flat(), ...turn]);
    turn.push(reply);
    if (!reply.tool_calls?.length) {
      turns.push(turn);
      if (turns.length > MAX_TURNS) turns.shift();
      return (reply.content || '').trim();
    }
    for (const call of reply.tool_calls) {
      const { name } = call.function;
      let text;
      let status = 'done';
      emit({ event: 'step_update', step_update: { step_type: 'tool_call', tool_name: name, status: 'running' } });
      try {
        const args = call.function.arguments ?? {};
        const result = await mcp('tools/call', {
          name,
          arguments: typeof args === 'string' ? JSON.parse(args) : args,
        });
        text = result.content.map((c) => c.text || '').join('\n');
        if (result.isError) status = 'error';
      } catch (err) {
        status = 'error';
        text = `Error: ${err.message}`;
      }
      emit({ event: 'step_update', step_update: { step_type: 'tool_result', tool_name: name, status } });
      turn.push({ role: 'tool', tool_name: name, content: text.slice(0, 6000) });
    }
  }
  throw new Error(`The model did not finish within ${MAX_ROUNDS} steps.`);
}

emit({ event: 'init', conversation_id: `ollama-${process.pid}`, init: { model: level } });

// The studio sends one request at a time. Keep the order even if it does not.
let chain = Promise.resolve();
createInterface({ input: process.stdin })
  .on('line', (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    const content = msg.event === 'user' && msg.message?.content;
    if (!content) return;
    chain = chain.then(async () => {
      const started = Date.now();
      let result;
      try {
        result = { status: 'SUCCESS', response: await runTurn(String(content)) };
      } catch (err) {
        result = { status: 'ERROR', error: err.message };
      }
      emit({ event: 'result', result: { ...result, duration_seconds: (Date.now() - started) / 1000 } });
    });
  })
  .on('close', () => chain.finally(() => process.exit(0)));
