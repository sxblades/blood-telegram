// blood-telegram CLI: run on your own machine.
//   TG_API_ID=... TG_API_HASH=... node js/tg.mjs login          sign in (phone, code, 2FA typed here)
//   node js/tg.mjs dialogs                                       list 20 chats
//   node js/tg.mjs send-saved "text"                             send text to your Saved Messages
//   node js/tg.mjs code                                          show the newest login code Telegram sent to this account
// The session (auth key + DC) is stored in ~/.config/blood-telegram/session.json with mode 0600.
// api_id and api_hash are your own, from https://my.telegram.org (API development tools).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { loadCore } from './tgclient.mjs';
import { login, openDc, dialogs, sendText, serviceMessages, loginCode } from './tgflow.mjs';

const dir = path.join(os.homedir(), '.config', 'blood-telegram');
const file = path.join(dir, 'session.json');
const wasm = fs.readFileSync(new URL('../tgproto.wasm', import.meta.url));
const apiId = Number(process.env.TG_API_ID || 0), apiHash = process.env.TG_API_HASH || '';
const log = (m) => console.log('  ' + m);

function prompt(q, hidden = false) {
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.startsWith(q)) rl.output.write(q); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); ok(a); });
  });
}
const ask = (kind, how) => kind === 'phone' ? prompt('Phone number (international format): ')
  : kind === 'code' ? prompt(`Code from Telegram (sent via ${how}): `)
  : prompt('2FA password: ', true);

async function session() {
  if (!fs.existsSync(file)) throw new Error('not signed in: run `node js/tg.mjs login` first');
  const st = JSON.parse(fs.readFileSync(file, 'utf8'));
  const core = await loadCore(wasm);
  const { s } = await openDc({ core, WebSocket, dc: st.dc, apiId: st.apiId, authKey: Buffer.from(st.authKey, 'hex'), log });
  return { core, s };
}

const [cmd, arg] = process.argv.slice(2);
if (typeof WebSocket === 'undefined') { console.error('Needs Node 22+ (global WebSocket).'); process.exit(2); }
try {
  if (cmd === 'login') {
    if (!apiId || !apiHash) { console.error('Set TG_API_ID and TG_API_HASH (your own, from https://my.telegram.org).'); process.exit(2); }
    const core = await loadCore(wasm);
    const r = await login({ core, WebSocket, apiId, apiHash, ask, log });
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify({ dc: r.dc, apiId, authKey: Buffer.from(r.s.authKey).toString('hex') }), { mode: 0o600 });
    const [, id, first, last, user] = r.user.split('\t');
    console.log(`signed in as ${first} ${last}${user ? ' @' + user : ''} (id ${id}) on DC${r.dc}; session saved to ${file}`);
    r.s.close();
  } else if (cmd === 'dialogs') {
    const { core, s } = await session();
    const t = performance.now(); const res = await dialogs(core, s, { limit: 20 }); const ms = performance.now() - t;
    const name = (k) => (res.peers.find((p) => p.key === k) || {}).name || k;
    for (const d of res.dialogs) {
      const top = res.messages.find((m) => m.peer === d.peer && m.id === d.top_message);
      console.log(`${d.unread ? `(${d.unread}) ` : ''}${name(d.peer)}: ${(top?.text || top?.service || (top?.media ? '[' + top.media.type + ']' : '')).replace(/\s+/g, ' ').slice(0, 60)}`);
    }
    console.log(`\n${res.dialogs.length} dialogs in ${ms.toFixed(0)} ms (request + Blood decode)`);
    s.close();
  } else if (cmd === 'send-saved') {
    if (!arg) { console.error('usage: node js/tg.mjs send-saved "text"'); process.exit(2); }
    const { core, s } = await session();
    await sendText(core, s, { is_self: true }, arg);
    console.log('sent to Saved Messages');
    s.close();
  } else if (cmd === 'code') {
    // Reads Telegram's service chat with the saved session, for signing in somewhere else (e.g. web/app.html).
    const { core, s } = await session();
    const [m] = await serviceMessages(core, s);
    s.close();
    if (!m) { console.log('no messages from Telegram in the service chat'); process.exit(1); }
    const age = Math.round(Date.now() / 1000 - m.date);
    console.log(`${loginCode(m.text) ? 'login code: ' + loginCode(m.text) : 'newest message has no code'} (${age < 120 ? age + ' s' : Math.round(age / 60) + ' min'} ago)`);
    console.log('  ' + m.text.split('\n')[0].slice(0, 120));
  } else {
    console.log('usage: node js/tg.mjs login | dialogs | send-saved "text" | code');
  }
} catch (err) { console.error('error:', err.message); process.exit(1); }
