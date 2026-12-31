// Fuzz check of the generated TL reader: random but valid values of every Message, MessageMedia,
// MessageAction, Update, User and Chat constructor (with random optional fields, nested types and
// vectors) are wrapped in real answers and must decode with every item in place. Most nested types
// are skipped rather than read (tlgen lazy:), so this checks that skipping lands where reading would.
// Usage: node check_fuzz.mjs tgproto.wasm [rounds] [seed]
import fs from 'node:fs';
import { loadCore } from './tgclient.mjs';
import { loadSchema, encoder } from './tl_codec.mjs';
import * as tg from './tgflow.mjs';

const schema = loadSchema(new URL('../schema/api.tl', import.meta.url).pathname);
const encode = encoder(schema);
const core = await loadCore(fs.readFileSync(process.argv[2]));
const rounds = Number(process.argv[3] || 40);
let seed = Number(process.argv[4] || 12345);
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const byType = new Map();
for (const d of schema.byName.values()) if (!d.fn) { if (!byType.has(d.result)) byType.set(d.result, []); byType.get(d.result).push(d); }

function value(type, depth) {
  const vec = /^[Vv]ector<(.+)>$/.exec(type);
  if (vec) { const n = depth > 4 ? 0 : Math.floor(rnd() * 3); return Array.from({ length: n }, () => value(vec[1], depth + 1)); }
  switch (type) {
    case 'int': return Math.floor(rnd() * 1e6);
    case 'long': return BigInt(Math.floor(rnd() * 1e12));
    case 'double': return rnd() * 100;
    case 'string': return pick(['', 'a', 'привет', 'x'.repeat(260)]);
    case 'bytes': return Buffer.alloc(pick([0, 3, 4, 300]), 7);
    case 'int128': return Buffer.alloc(16, 1);
    case 'int256': return Buffer.alloc(32, 2);
    case 'Bool': return rnd() < 0.5;
    case 'true': return rnd() < 0.5;
  }
  if (/^[a-z]/.test(type.split('.').pop())) return object(schema.byName.get(type), depth);
  const ctors = byType.get(type);
  if (!ctors) throw new Error('no constructors for ' + type);
  // deep down, prefer the constructor with the fewest fields so values stay finite
  const c = depth > 5 ? ctors.reduce((a, b) => (b.params.length < a.params.length ? b : a)) : pick(ctors);
  return object(c, depth);
}
function object(def, depth) {
  const v = { _: def.name }, on = new Map(); // one decision per flag bit: fields that share a bit come together
  for (const p of def.params) {
    if (p.type === '#') continue;
    if (p.flagField) {
      const key = p.flagField + '.' + p.bit;
      if (!on.has(key)) on.set(key, depth <= 5 && rnd() < 0.5);
      if (!on.get(key)) continue;
    }
    v[p.name] = value(p.type, depth + 1);
  }
  return v;
}

const fails = []; const check = (name, ok) => { if (!ok) { fails.push(name); console.log('  FAIL ' + name); } };
const peerUser = { _: 'peerUser', user_id: 42n };
let msgs = 0, updates = 0, users = 0;
for (let r = 0; r < rounds; r++) {
  // messages.messages with one message of every media and action kind, plus a plain last message
  const list = [];
  const kinds = [...byType.get('MessageMedia'), ...byType.get('MessageAction')];
  for (const k of kinds) {
    const m = object(schema.byName.get(k.result === 'MessageMedia' ? 'message' : 'messageService'), 1);
    m.id = list.length + 1; m.peer_id = peerUser; delete m.from_id; delete m.saved_peer_id;
    if (k.result === 'MessageMedia') m.media = object(k, 2); else m.action = object(k, 2);
    list.push(m);
  }
  list.push({ _: 'message', id: list.length + 1, peer_id: peerUser, date: 1, message: 'last' });
  const bytes = encode({ _: 'messages.messages', messages: list, topics: [], chats: [], users: [] });
  let h;
  try { h = JSON.parse(tg.text(core, core.e.tg_history_json, bytes)); } catch (e) { check(`round ${r}: messages decode (${e.message})`, false); continue; }
  check(`round ${r}: all ${list.length} messages`, h.messages.length === list.length && h.messages.at(-1).text === 'last' && h.messages.every((m, i) => m.id === i + 1));
  msgs += list.length;

  // updates with one update of every kind, then a known one
  const ups = byType.get('Update').map((u) => object(u, 2));
  ups.push({ _: 'updateUserTyping', user_id: 7n, action: { _: 'sendMessageTypingAction' } });
  const ub = encode({ _: 'updates', updates: ups, users: [], chats: [], date: 1, seq: 0 });
  try { const ev = JSON.parse(tg.text(core, core.e.tg_updates_json, ub)); check(`round ${r}: updates decode to the end`, ev.events.some((e) => e.kind === 'typing' && e.peer === 'u7')); }
  catch (e) { check(`round ${r}: updates decode (${e.message})`, false); }
  updates += ups.length;

  // dialogs with users and chats of every constructor
  const us = byType.get('User').map((u, i) => ({ ...object(u, 2), id: BigInt(i + 1) }));
  const cs = byType.get('Chat').map((c, i) => ({ ...object(c, 2), id: BigInt(100 + i) }));
  const db = encode({ _: 'messages.dialogs', dialogs: [], messages: [], chats: cs, users: us });
  try { const d = JSON.parse(tg.text(core, core.e.tg_dialogs_json, db)); const want = us.filter((u) => u._ !== 'userEmpty').length + cs.filter((c) => c._ !== 'chatEmpty' && !c._.startsWith('community')).length; if (d.peers.length !== want) console.log('peers', d.peers.length, want, us.map((u) => u._).join(), cs.map((c) => c._).join()); check(`round ${r}: users and chats`, d.peers.length === want); }
  catch (e) { check(`round ${r}: dialogs decode (${e.message})`, false); }
  users += us.length + cs.length;
}
console.log(`${rounds} rounds: ${msgs} messages, ${updates} updates, ${users} users and chats`);
console.log(fails.length ? 'FUZZ FAIL' : 'FUZZ OK');
process.exit(fails.length ? 1 : 0);
