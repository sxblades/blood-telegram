// Offline test of the chat features in tgflow.mjs against FakeDC's in-memory account:
// replies with formatting, edits, deletes, forwards, reactions, read marks, typing, search,
// folders, profiles, sessions, muting, uploads (photo and file) and downloads (file, avatar).
// Usage: node check_features.mjs tgproto.wasm
import fs from 'node:fs';
import { loadCore } from './tgclient.mjs';
import * as tg from './tgflow.mjs';
import { FakeDC } from './fake_dc.mjs';
import { encode as encodeTL } from './fake_world.mjs';

const dc = new FakeDC(), w = dc.world; globalThis.__dc = dc; if (process.env.DBG) await import('/tmp/dbg.mjs');
const wasm = fs.readFileSync(process.argv[2]);
const core = await loadCore(wasm);
core.e = Object.assign(Object.create(null), core.e, { tg_trusted_keys: (_t, p) => { core.mem().set(dc.keyBlob, p); return dc.keyBlob.length; } });
const opts = { core, WebSocket: dc.socketClass(), urlFor: (n) => `wss://fake/dc${n}`, extraPrime: dc.P, log: () => {} };
const fails = []; const check = (name, ok) => { console.log((ok ? '  ok   ' : '  FAIL ') + name); if (!ok) fails.push(name); };

const r = await tg.login({ ...opts, apiId: 1, apiHash: 'h', ask: async (k) => ({ phone: '+15550100', code: dc.code, password: dc.password })[k] });
const s = r.s;
const d = await tg.dialogs(core, s);
const P = (k) => d.peers.find((p) => p.key === k);
const grace = P('u42'), team = P('c9'), news = P('h100'), self = P('u1000');

// reply with bold and a link
const ents = [{ type: 'bold', offset: 0, length: 5 }, { type: 'text_url', offset: 6, length: 4, url: 'https://example.org' }];
const sent = await tg.sendText(core, s, team, 'Важно: тут', { replyTo: 11, entities: ents });
const newId = sent.events.find((e) => e.kind === 'new')?.msg.id;
let th = await tg.history(core, s, team);
const mine = th.messages.find((m) => m.id === newId);
check('reply with bold and a link in a group', mine && mine.reply_to === 11 && mine.entities[0].type === 'bold' && mine.entities[1].url === 'https://example.org' && sent.events[0].kind === 'msg_id');
const qTeam = (await tg.dialogs(core, s)).peers.find((p) => p.key === 'c9');
const qs = await tg.sendText(core, s, qTeam, 'согласен', { replyTo: 11, quote: { text: 'команде', offset: 7 } });
const qm = qs.events.find((e) => e.kind === 'new')?.msg;
check('reply with a quote', qm?.reply_to === 11 && qm.quote === 'команде' && w.dialogs.get('c9').msgs.at(-1).quoteOffset === 7);

const ed = await tg.editText(core, s, team, newId, 'Важно: исправлено', [{ type: 'italic', offset: 0, length: 5 }]);
th = await tg.history(core, s, team);
check('edit shows the new text, formatting and edit date', ed.events[0].kind === 'edit' && th.messages.find((m) => m.id === newId).text === 'Важно: исправлено' && th.messages.find((m) => m.id === newId).edit_date > 0);
let refused = ''; try { await tg.editText(core, s, team, 11, 'not mine'); } catch (e) { refused = e.message; }
check("someone else's message can't be edited", refused === 'MESSAGE_AUTHOR_REQUIRED');

await tg.deleteMessages(core, s, team, [newId], true);
th = await tg.history(core, s, team);
check('delete for everyone removes it', !th.messages.some((m) => m.id === newId) && w.lastRevoke === true);

const fw = await tg.forward(core, s, grace, [7], self);
const saved = await tg.history(core, s, self);
check('forward to Saved Messages keeps the author', fw.events.some((e) => e.kind === 'new') && saved.messages[0].text === 'Привет из Blood' && saved.messages[0].fwd_from === 'u42');

await tg.react(core, s, news, 2, '❤');
let nh = await tg.history(core, s, news);
const r2 = nh.messages.find((m) => m.id === 2).reactions;
check('reaction added and marked as mine', r2.some((x) => x.emoji === '❤' && x.chosen && x.count === 1) && r2.some((x) => x.emoji === '👍' && x.count === 3));
await tg.react(core, s, news, 2, '');
nh = await tg.history(core, s, news);
check('reaction taken back', !nh.messages.find((m) => m.id === 2).reactions.some((x) => x.emoji === '❤'));
const fromDate = await tg.historyFromDate(core, s, grace, 1767150000 + 8);
check('jump to a date finds the first message from then', fromDate.messages.length === 1 && fromDate.messages[0].id === w.dialogs.get('u42').msgs.filter((m) => m.date >= 1767150008).sort((a, b) => a.id - b.id)[0].id);
const pinEv = await tg.pinMessage(core, s, grace, 9, { silent: true });
check('pin a message', pinEv.events.some((e) => e.kind === 'pinned' && e.peer === 'u42' && e.ids.join() === '9') && w.findMsg('u42', 9).pinned && w.lastPin.silent);
check('the newest pinned message is the one just pinned', (await tg.pinned(core, s, grace))?.id === 9);
const unpinEv = await tg.pinMessage(core, s, grace, 9, { unpin: true });
check('unpin a message', unpinEv.events.some((e) => e.kind === 'unpinned' && e.ids.join() === '9') && !w.findMsg('u42', 9).pinned);
const ttlEv = await tg.setAutoDelete(core, s, grace, 86400);
check('turn on auto-delete: the service message says so', ttlEv.events.some((e) => e.msg?.service === 'set messages to auto-delete after 86400s') && (await tg.fullUser(core, s, grace)).ttl === 86400);
await tg.setAutoDelete(core, s, grace, 0);
check('turn off auto-delete', !(await tg.fullUser(core, s, grace)).ttl && w.findMsg('u42', w.dialogs.get('u42').msgs.at(-1).id).service.period === 0);
const oldGroup = (await tg.dialogs(core, s, { folder: 1 })).peers.find((p) => p.key === 'h200');
await tg.setSlowMode(core, s, oldGroup, 30);
check('slow mode in a supergroup shows in its details', (await tg.fullChat(core, s, oldGroup)).slowmode === 30);
const before = (await tg.sessions(core, s)).length, savedSessions = [...w.sessions];
await tg.endOtherSessions(core, s);
check('terminate all other sessions keeps only this one', before > 1 && (await tg.sessions(core, s)).length === 1);
w.sessions = savedSessions;
const geoEv = await tg.sendLocation(core, s, grace, 48.4647, 35.0462);
const geoMsg = geoEv.events.find((e) => e.msg)?.msg;
check('share a location: the point comes back as a map item', geoMsg?.media?.type === 'geo' && geoMsg.media.label.startsWith('48.4647,35.0462'));
const cEv = await tg.sendContact(core, s, grace, { phone: '+1 555 0144', first: 'Alan', last: 'Turing' });
const cMsg = cEv.events.find((e) => e.msg)?.msg;
check('share a contact: name, phone and the Telegram account', cMsg?.media?.type === 'contact' && cMsg.media.name === 'Alan Turing' && cMsg.media.label === '+1 555 0144' && cMsg.media.id === 'u44');
const pollEv = await tg.sendPoll(core, s, self, { question: 'Куда идём?', answers: ['Кино', 'Парк', 'Домой'], multiple: true });
const newPoll = pollEv.events.find((e) => e.msg)?.msg;
check('create a poll with several answers', newPoll?.media?.poll?.question === 'Куда идём?' && newPoll.media.poll.answers.map((a) => a.text).join() === 'Кино,Парк,Домой' && newPoll.media.poll.multiple);
const quizEv = await tg.sendPoll(core, s, self, { question: '2+2?', answers: ['3', '4'], quiz: true, correct: 1 });
check('create a quiz with the right answer', quizEv.events.find((e) => e.msg)?.msg.media.poll.quiz && w.dialogs.get('u1000').msgs.at(-1).poll.correct === 1);
const gFiles = await tg.searchIn(core, s, null, '', 'files');
check('search all chats for files', gFiles.messages.length > 0 && gFiles.messages.every((m) => m.media?.type === 'doc' && m.media.kind === 'file'));
const gLinks = await tg.searchIn(core, s, null, '', 'links');
check('search all chats for links, across chats', gLinks.messages.some((m) => m.peer === 'h100'));
await tg.chatAction(core, s, grace, 'voice'); await tg.chatAction(core, s, grace, 'cancel');
check('tell the chat I am recording a voice message, then stop', w.actions.slice(-2).join() === 'sendMessageRecordAudioAction,sendMessageCancelAction');
const actEv = tg.events(core, encodeTL({ _: 'updateShort', update: { _: 'updateUserTyping', user_id: 42n, action: { _: 'sendMessageUploadPhotoAction', progress: 30 } }, date: 1 }));
check('their chat action comes with what they are doing', actEv.events[0]?.kind === 'typing' && actEv.events[0].action === 'photo');
const foundSets = await tg.searchStickerSets(core, s, 'соб');
check('find a sticker set by name', foundSets.length === 1 && foundSets[0].title === 'Собачки' && !foundSets[0].installed);
await tg.installStickerSet(core, s, foundSets[0]);
check('add a sticker set', (await tg.stickerSets(core, s)).map((x) => x.title).join() === 'Котики,Собачки');
const dogs = await tg.stickerSetByName(core, s, 'dogs');
check('open a set by its short name, with its stickers and their set', dogs.installed && dogs.stickers.length === 2 && dogs.stickers[0].set_id === foundSets[0].id);
await tg.installStickerSet(core, s, dogs, true);
check('remove a sticker set', (await tg.stickerSets(core, s)).map((x) => x.title).join() === 'Котики');
const newsHist = await tg.history(core, s, news, { limit: 10 });
const post1 = newsHist.messages.find((m) => m.id === 1);
check('a channel post says how many comments it has and where they are', post1.replies === 2 && post1.comments_in === 'h300');
const disc = await tg.discussion(core, s, news, 1);
const discGroup = disc.peers.find((p) => p.key === 'h300');
check('open the discussion of a post', disc.messages[0]?.peer === 'h300' && discGroup?.name === 'News chat');
const cms = await tg.comments(core, s, news, 1);
check('read the comments under a post, newest first', cms.messages.map((m) => m.text).join('|') === 'Согласен|Отличная новость' && cms.messages[0].from === 'u43');
await tg.sendText(core, s, discGroup, 'Мой комментарий', { replyTo: disc.messages[0].id });
check('leave a comment: it lands under the post and the count goes up', (await tg.comments(core, s, news, 1)).messages[0].text === 'Мой комментарий' && (await tg.history(core, s, news, { limit: 10 })).messages.find((m) => m.id === 1).replies === 3);
const devPeer = (await tg.dialogs(core, s)).peers.find((p) => p.key === 'h400');
check('a forum supergroup says so', devPeer?.forum === true);
const tps = await tg.topics(core, s, devPeer);
check('list a forum\'s topics, newest activity first', tps.topics.map((x) => x.title).join() === 'General,Дизайн,Ядро' && tps.messages.some((m) => m.id === 7));
const core2 = await tg.topicHistory(core, s, devPeer, 2);
check('a topic\'s messages carry their topic', core2.messages.map((m) => m.id).join() === '4,3,2' && core2.messages.every((m) => m.topic === 2) && core2.messages[0].reply_to === 3 && core2.messages[1].reply_to === 0);
await tg.sendText(core, s, devPeer, 'Проверка', { replyTo: 2 });
check('send into a topic', (await tg.topicHistory(core, s, devPeer, 2)).messages[0].text === 'Проверка' && w.dialogs.get('h400').msgs.at(-1).topic === 2);
const ctEv = await tg.createTopic(core, s, devPeer, 'Тесты');
check('create a topic', ctEv.events.some((e) => e.msg?.service === 'created the topic "Тесты"' && e.msg.topic === e.msg.id) && (await tg.topics(core, s, devPeer)).topics.some((x) => x.title === 'Тесты'));
const um = await tg.unreadMentions(core, s, team);
check('the unread messages that mention me', um.messages.map((m) => m.id).join() === '12');
await tg.readContents(core, s, team, [12]);
check('seeing a mention clears it', (await tg.unreadMentions(core, s, team)).messages.length === 0 && (await tg.dialogs(core, s)).dialogs.find((x) => x.peer === 'c9').mentions === 0);
const rs = await tg.resolveUsername(core, s, 'bloodweekly');
const weekly = rs.peers.find((p) => p.key === rs.results[0]);
check('resolve a username to a public channel I am not in', weekly?.name === 'Blood Weekly' && weekly.left === true);
check('read a public channel before joining', (await tg.history(core, s, weekly, { limit: 10 })).messages.map((m) => m.text).join() === 'Выпуск 2,Выпуск 1');
const jEv = await tg.join(core, s, weekly);
check('join it', jEv.peers.find((p) => p.key === 'h500')?.left === false && (await tg.dialogs(core, s)).dialogs.some((x) => x.peer === 'h500'));
let noUser = ''; try { await tg.resolveUsername(core, s, 'nobody_here'); } catch (err) { noUser = err.message; }
check('an unknown username says so', noUser.includes('USERNAME_NOT_OCCUPIED'));
const spEv = await tg.sendFile(core, s, self, Uint8Array.from([0xff, 0xd8, 1, 2, 3]), { name: 'secret.jpg', mime: 'image/jpeg', asPhoto: true, spoiler: true });
check('send a photo as a spoiler', spEv.events.find((e) => e.msg)?.msg.media?.spoiler === true);
const myMsg = w.dialogs.get('u42').msgs.find((m) => m.out); myMsg.reactions = { '❤': 1 }; myMsg.newReaction = true;
check('a chat counts new reactions to my messages', (await tg.dialogs(core, s)).dialogs.find((x) => x.peer === 'u42').reactions_unread === 1);
const ur = await tg.unreadReactions(core, s, grace);
check('list my messages with new reactions', ur.messages.length === 1 && ur.messages[0].id === myMsg.id && ur.messages[0].reactions[0]?.emoji === '❤');
await tg.readReactions(core, s, grace);
check('mark reactions seen', (await tg.dialogs(core, s)).dialogs.find((x) => x.peer === 'u42').reactions_unread === 0);
const byLinus = await tg.searchFrom(core, s, team, P('u43'));
check('search a group for one member\'s messages', byLinus.messages.length > 0 && byLinus.messages.every((m) => m.from === 'u43'));
check('a member\'s messages with words', (await tg.searchFrom(core, s, team, P('u42'), 'смотри')).messages.map((m) => m.id).join() === '12');
await tg.sendText(core, s, P('u43'), 'отвечаю лично', { replyTo: 12, replyPeer: team });
const priv = (await tg.history(core, s, P('u43'), { limit: 1 })).messages[0];
check('reply privately to a group message', priv.text === 'отвечаю лично' && priv.reply_to === 12 && priv.reply_peer === 'c9');
const gifs0 = await tg.savedGifs(core, s);
await tg.saveGif(core, s, gifs0[0], true);
check('remove a saved GIF', (await tg.savedGifs(core, s)).length === gifs0.length - 1);
await tg.saveGif(core, s, gifs0[0]);
check('save a GIF again, first in the list', (await tg.savedGifs(core, s))[0].id === gifs0[0].id);
w.floodNext = { method: 'messages.getHistory', sec: 1, times: 1 };
const t0f = Date.now(), afterFlood = await tg.history(core, s, grace, { limit: 5 });
check('a short FLOOD_WAIT is waited out and the request sent again', w.floods === 1 && afterFlood.messages.length > 0 && Date.now() - t0f >= 1000);
w.floodNext = { method: 'messages.getHistory', sec: 300, times: 1 };
let longWait = null; try { await tg.history(core, s, grace, { limit: 5 }); } catch (err) { longWait = err; }
check('a long FLOOD_WAIT fails at once and says how long', longWait?.wait === 300 && w.floods === 2);
check('notifications for groups are on by default', (await tg.notifyScope(core, s, 1)).mute_until === 0);
await tg.setNotifyScope(core, s, 1, { muteUntil: 2147483647, previews: false });
const grpN = await tg.notifyScope(core, s, 1);
check('turn off notifications for all groups', grpN.mute_until === 2147483647 && grpN.previews === false && (await tg.notifyScope(core, s, 0)).mute_until === 0);
await tg.setNotifyScope(core, s, 1, {});
await tg.mute(core, s, grace, 0);
const dGrace = (await tg.dialogs(core, s)).dialogs.find((x) => x.peer === 'u42'), dTeam = (await tg.dialogs(core, s)).dialogs.find((x) => x.peer === 'c9');
check('a chat with its own setting is told apart from one that follows the default', dGrace.mute_set && !dGrace.muted && !dTeam.mute_set);
await tg.saveDraft(core, s, grace, 'черновик с сервера');
check('draft saved on the server and listed with the chat', (await tg.dialogs(core, s)).dialogs.find((x) => x.peer === 'u42').draft === 'черновик с сервера');
await tg.saveDraft(core, s, grace, '');
check('draft cleared on the server', !(await tg.dialogs(core, s)).dialogs.find((x) => x.peer === 'u42').draft);
const drEv = tg.events(core, encodeTL({ _: 'updates', updates: [{ _: 'updateDraftMessage', peer: { _: 'peerUser', user_id: 42n }, draft: { _: 'draftMessage', message: 'с телефона', date: 1 } }], users: [], chats: [], date: 1, seq: 0 }));
check('a draft from another device arrives as an event', drEv.events.some((e) => e.kind === 'draft' && e.peer === 'u42' && e.from === 'с телефона'));
const allR = await tg.availableReactions(core, s);
check('all available reactions, without retired ones', allR.length === 13 && allR.some((r) => r.emoji === '🐳' && r.premium) && !allR.some((r) => r.emoji === '💩'));
check('channel posts carry views', nh.messages.find((m) => m.id === 1).views === 120);
const wpm = nh.messages.find((m) => m.id === 2).media;
check('link preview with site, title, description and picture', wpm?.type === 'webpage' && wpm.site === 'Blood Blog' && wpm.title === 'Telegram на Blood' && wpm.description.startsWith('Как') && wpm.kind === 'large' && wpm.id === '555' && wpm.url === 'https://blood.example/post');

await tg.readHistory(core, s, grace, 9); await tg.readHistory(core, s, news, 2);
const d2 = await tg.dialogs(core, s);
check('read marks clear unread counts (user and channel)', d2.dialogs.find((x) => x.peer === 'u42').unread === 0 && d2.dialogs.find((x) => x.peer === 'h100').unread === 0);
await tg.typing(core, s, grace);
check('typing is accepted', w.log.includes('messages.setTyping'));

const inChat = await tg.search(core, s, grace, 'привет');
const global = await tg.search(core, s, null, 'новост');
check('search in a chat and across chats', inChat.messages.length === 2 && inChat.messages[1].id === 7 && global.messages.length === 2 && global.messages[0].peer === 'h100');
const found = await tg.searchPeers(core, s, 'gra');
check('people search by name', found.mine[0] === 'u42' && found.peers.some((p) => p.key === 'u42' && p.name === 'Grace'));

const filters = await tg.dialogFilters(core, s);
check('chat folders', filters.length === 1 && filters[0].title === 'Work' && filters[0].groups && filters[0].include[0] === 'c9');

const meFull = await tg.fullUser(core, s);
const gFull = await tg.fullUser(core, s, grace);
check('profiles with bio', meFull.key === 'u1000' && meFull.about === 'Analytical engine' && gFull.about === 'Compilers' && gFull.peers[0].status === 'online');
await tg.updateProfile(core, s, 'Ada', 'King', 'Poetical science');
check('profile edit', (await tg.fullUser(core, s)).about === 'Poetical science' && (await tg.fullUser(core, s)).peers[0].name === 'Ada King');

const ss = await tg.sessions(core, s);
check('active sessions listed', ss.length === 2 && ss[0].current && ss[1].device === 'Pixel 9' && ss[1].app === 'Telegram Android 12.0');
await tg.endSession(core, s, ss[1].hash);
check('ending another session', (await tg.sessions(core, s)).length === 1);

await tg.mute(core, s, grace, 2147483647);
check('mute a chat', (await tg.dialogs(core, s)).dialogs.find((x) => x.peer === 'u42').muted);
await tg.mute(core, s, grace, 0);

// uploads: a 1.2 MB photo (3 parts) and a small file, then read both back
const big = new Uint8Array(1200 * 1024); for (let i = 0; i < big.length; i += 4096) big[i] = i & 255; big.set([0xff, 0xd8], 0);
let progress = 0;
const up = await tg.sendFile(core, s, grace, big, { name: 'pic.jpg', mime: 'image/jpeg', asPhoto: true, caption: 'фото', onProgress: (n, t) => { progress = `${n}/${t}`; } });
const upMsg = up.events.find((e) => e.kind === 'new').msg;
check('photo upload in parts, sent with caption', progress === '3/3' && upMsg.media.type === 'photo' && upMsg.text === 'фото');
const media = tg.mediaLoader({ ...opts, home: s, homeDc: r.dc, apiId: 1 });
check('uploaded photo downloads back byte for byte', Buffer.from(await media.photo(upMsg.media)).equals(Buffer.from(big)));
const byId = await tg.getMessages(core, s, grace, [upMsg.id]);
check('messages read back by id', byId.messages.length === 1 && byId.messages[0].id === upMsg.id && byId.messages[0].text === 'фото');
dc.world.rotateRef(upMsg.media.id);
let renewed = 0;
const media2 = tg.mediaLoader({ ...opts, home: s, homeDc: r.dc, apiId: 1, refresh: async (m) => { renewed++; return (await tg.getMessages(core, s, grace, [upMsg.id])).messages[0].media; } });
const stale = { ...upMsg.media };
check('an expired file reference is renewed from the message and the download goes on', Buffer.from(await media2.photo(stale)).equals(Buffer.from(big)) && renewed === 1 && stale.file_reference !== upMsg.media.file_reference);
const doc = await tg.sendFile(core, s, team, new TextEncoder().encode('hello file'), { name: 'notes.txt', mime: 'text/plain' });
const docMsg = doc.events.find((e) => e.kind === 'new').msg;
check('file upload keeps name and type', docMsg.media.type === 'doc' && docMsg.media.name === 'notes.txt' && docMsg.media.mime === 'text/plain' && docMsg.media.bytes === 10);
check('file downloads back', new TextDecoder().decode(await media.document(docMsg.media)) === 'hello file');
const pdf = (await tg.history(core, s, team)).messages.find((m) => m.id === 12).media;
check('a 50 KB PDF from history downloads in one piece', Buffer.from(await media.document(pdf)).equals(w.pdfBytes));
const avatar = await media.peerPhoto(grace);
check('profile picture downloads', avatar.length === w.files.get('3001').bytes.length && grace.thumb === '010808');
media.close();

// pinned message
const pin = await tg.pinned(core, s, grace);
check('pinned message of a chat', pin?.id === 7 && pin.pinned);

// a network drop: messages that arrive meanwhile come back with getDifference after reconnecting
const state = await tg.getState(core, s);
let lostWhy = null;
const s2 = (await tg.openDc({ ...opts, dc: r.dc, apiId: 1, authKey: s.authKey, onClose: (why) => { lostWhy = why; } })).s;
s.close();
dc.dropAll();
await new Promise((ok) => setTimeout(ok, 20));
check('a dropped connection is reported and stops taking requests', lostWhy === 'closed' && await s2.invoke(new Uint8Array(4)).then(() => false, (e) => e.message === 'connection lost'));
w.incoming('u42', { id: 900, from: 'u42', text: 'пока тебя не было', date: 1767400000 });
w.incoming('c9', { id: 901, from: 'u43', text: 'и тут тоже', date: 1767400001 });
const s3 = (await tg.openDc({ ...opts, dc: r.dc, apiId: 1, authKey: s.authKey })).s;
const missed = await tg.catchUp(core, s3, state);
check('catch-up after reconnecting returns the missed messages', missed.events.filter((e) => e.kind === 'new').map((e) => e.msg.text).join('|') === 'пока тебя не было|и тут тоже' && missed.state.pts > state.pts && !missed.tooLong);
const again = await tg.catchUp(core, s3, missed.state);
check('nothing more to catch up', again.events.length === 0);

// polls, contacts, new chats, members, stickers, profile photo
const team2 = (await tg.dialogs(core, s3)).peers.find((p) => p.key === 'c9');
const th2 = await tg.history(core, s3, team2);
const pollMsg = th2.messages.find((m) => m.media?.type === 'poll');
check('poll with question, answers and votes', pollMsg && pollMsg.media.poll.question === 'Когда созвон?' && pollMsg.media.poll.answers.length === 2 && pollMsg.media.poll.answers[0].voters === 1 && pollMsg.media.poll.total === 1);
const voted = await tg.vote(core, s3, team2, pollMsg.id, [pollMsg.media.poll.answers[1].option]);
const after = voted.events[0].msg.media.poll;
check('voting moves my vote', after.answers[1].chosen && after.answers[1].voters === 1 && after.answers[0].voters === 1 && after.total === 2);
const cs = await tg.contacts(core, s3);
check('contacts list', cs.keys.join() === 'u42,u43' && cs.peers.some((p) => p.name === 'Linus'));
const grp = await tg.createGroup(core, s3, 'Новая группа', cs.peers.filter((p) => p.key === 'u42'));
check('create a group', grp.keys[0]?.startsWith('c') && grp.peers.some((p) => p.key === grp.keys[0] && p.name === 'Новая группа'));
const chn = await tg.createChannel(core, s3, 'Мой канал', 'про Blood', true);
const chnPeer = chn.peers.find((p) => p.key === chn.keys[0]);
check('create a channel', chnPeer?.broadcast && chnPeer.name === 'Мой канал');
const tf = await tg.fullChat(core, s3, team2);
check('group info: about and members', tf.about === 'Рабочий чат' && tf.keys.length === 3 && tf.peers.some((p) => p.key === 'u43'));
const og = (await tg.dialogs(core, s3, { folder: 1 })).peers.find((p) => p.key === 'h200');
const ogf = await tg.fullChat(core, s3, og);
check('supergroup info with members', ogf.count === 2 && ogf.keys.includes('u43'));
const sets = await tg.stickerSets(core, s3);
const set = await tg.stickerSet(core, s3, sets[0]);
check('sticker sets and stickers', sets[0].title === 'Котики' && set.stickers.length === 2 && set.stickers[0].emoji === '😺' && set.stickers[0].kind === 'sticker');
const sentSticker = await tg.sendDocument(core, s3, team2, set.stickers[0]);
check('send a sticker', sentSticker.events.find((e) => e.kind === 'new')?.msg.media.kind === 'sticker');
const avatarBytes = new Uint8Array(3000); avatarBytes.set([0xff, 0xd8], 0);
await tg.setProfilePhoto(core, s3, avatarBytes);
check('profile picture upload', Buffer.from(w.profileUpload).equals(Buffer.from(avatarBytes)));

// bot buttons: inline keyboard (url, callback, copy) and reply keyboard
const botD = await tg.dialogs(core, s3);
const bot = botD.peers.find((p) => p.key === 'u50');
const bh = await tg.history(core, s3, bot);
const kb = bh.messages.find((m) => m.id === 30).buttons;
check('inline keyboard rows and kinds', bot.bot && kb.length === 2 && kb[0][0].kind === 'url' && kb[0][0].url === 'https://blood.example/' && kb[0][1].kind === 'callback' && kb[1][0].kind === 'copy' && kb[1][0].url === 'BLOOD-42');
check('reply keyboard', bh.messages.find((m) => m.id === 31).buttons[0].map((b) => b.kind + ':' + b.text).join() === 'reply:Да,reply:Нет');
const ans = await tg.botCallback(core, s3, bot, 30, kb[0][1].data);
check('callback button answer', ans.message === 'Нажато: press:1' && !ans.alert);

// shared media by kind
const smPeers = (await tg.dialogs(core, s3)).peers;
const smLinus = smPeers.find((p) => p.key === 'u43'), smTeam = smPeers.find((p) => p.key === 'c9'), smNews = smPeers.find((p) => p.key === 'h100');
const smMedia = await tg.sharedMedia(core, s3, smLinus, 'media');
check('shared photos and videos', smMedia.messages.map((m) => m.id).sort().join() === '22,24,25');
check('shared GIFs and voice', (await tg.sharedMedia(core, s3, smLinus, 'gifs')).messages.map((m) => m.id).join() === '21' && (await tg.sharedMedia(core, s3, smLinus, 'voice')).messages.map((m) => m.id).join() === '23');
check('shared files', (await tg.sharedMedia(core, s3, smTeam, 'files')).messages.some((m) => m.media?.name === 'report.pdf'));
check('shared links', (await tg.sharedMedia(core, s3, smNews, 'links')).messages.some((m) => m.id === 2));

// chat list actions, saved GIFs, voice
const dl = await tg.dialogs(core, s3);
const linus = dl.peers.find((p) => p.key === 'u43');
await tg.pinChat(core, s3, linus, true);
check('pin a chat', (await tg.dialogs(core, s3)).dialogs[0].peer === 'u43' && (await tg.dialogs(core, s3)).dialogs[0].pinned);
await tg.pinChat(core, s3, linus, false);
await tg.archiveChat(core, s3, linus, true);
check('archive a chat', !(await tg.dialogs(core, s3)).dialogs.some((x) => x.peer === 'u43') && (await tg.dialogs(core, s3, { folder: 1 })).dialogs.some((x) => x.peer === 'u43'));
await tg.archiveChat(core, s3, linus, false);
check('unarchive a chat', (await tg.dialogs(core, s3)).dialogs.some((x) => x.peer === 'u43'));
await tg.markUnread(core, s3, linus, true);
check('mark as unread', (await tg.dialogs(core, s3)).dialogs.find((x) => x.peer === 'u43').unread >= 1);
const gifs = await tg.savedGifs(core, s3);
check('saved GIFs', gifs.length === 1 && gifs[0].kind === 'gif');
const voiceBytes = new TextEncoder().encode('OggS-voice-bytes');
const vo = await tg.sendVoice(core, s3, linus, voiceBytes, { mime: 'audio/ogg', duration: 4, waveform: Uint8Array.from(Buffer.from('a0fc28920f', 'hex')) });
const vm = vo.events.find((e) => e.kind === 'new')?.msg.media;
check('voice message sent with its length and waveform', vm?.kind === 'voice' && vm.waveform === 'a0fc28920f' && vm.duration === 4 && Buffer.from(w.lastUpload).equals(Buffer.from(voiceBytes)));
const newG = (await tg.dialogs(core, s3)).peers.find((p) => p.name === 'Новая группа');
await tg.deleteChat(core, s3, newG);
check('leave a group', !(await tg.dialogs(core, s3)).dialogs.some((x) => x.peer === newG.key));
await tg.deleteChat(core, s3, linus, true);
check('delete a private chat for both sides', !(await tg.dialogs(core, s3)).dialogs.some((x) => x.peer === 'u43') && w.lastRevoke === true);

// privacy, blocked users, username, 2FA status
const pv0 = await tg.privacy(core, s3, 1);
check('privacy: last seen defaults to everybody', pv0.value === 0);
const gr = (await tg.dialogs(core, s3)).peers.find((p) => p.key === 'u42');
const pv1 = await tg.setPrivacy(core, s3, 1, 1, { deny: [gr] });
check('privacy: contacts only, never Grace', pv1.value === 1 && pv1.deny.join() === 'u42' && pv1.peers.some((p) => p.key === 'u42'));
check('privacy: phone number defaults to contacts', (await tg.privacy(core, s3, 0)).value === 1);
await tg.block(core, s3, gr, true);
const bl = await tg.blocked(core, s3);
check('block a user', bl.keys.join() === 'u42' && bl.peers[0].name === 'Grace');
await tg.block(core, s3, gr, false);
check('unblock a user', (await tg.blocked(core, s3)).keys.length === 0);
check('username taken', (await tg.checkUsername(core, s3, 'grace_h')) === false);
check('username free', (await tg.checkUsername(core, s3, 'ada_blood')) === true);
let badName = '';
try { await tg.checkUsername(core, s3, '1x'); } catch (e) { badName = e.message; }
check('username invalid', badName.includes('USERNAME_INVALID'));
await tg.setUsername(core, s3, 'ada_blood');
check('username changed', w.users.get(1000n).username === 'ada_blood');
const pw = await tg.passwordInfo(core, s3);
check('2FA status', pw.has_password === true);

// group admin: title, about, invite link, add and remove members
const dlA = await tg.dialogs(core, s3);
const gTeam = dlA.peers.find((p) => p.key === 'c9'), newsP = dlA.peers.find((p) => p.key === 'h100');
check('admin flag: my group yes, the news channel no', gTeam.admin === true && newsP.admin === false);
const te = await tg.editTitle(core, s3, gTeam, 'Team Blood');
check('rename a group', w.chats.get(9n).title === 'Team Blood' && te.peers.some((p) => p.key === 'c9' && p.name === 'Team Blood'));
await tg.editAbout(core, s3, gTeam, 'Чат проекта');
check('edit group description', (await tg.fullChat(core, s3, gTeam)).about === 'Чат проекта');
check('invite link', (await tg.inviteLink(core, s3, gTeam)).link === 'https://t.me/+fakec9');
const lin2 = (await tg.contacts(core, s3)).peers.find((p) => p.key === 'u43');
await tg.removeMember(core, s3, gTeam, lin2);
check('remove a member', !(await tg.fullChat(core, s3, gTeam)).keys.includes('u43'));
await tg.addMembers(core, s3, gTeam, [lin2]);
check('add a member', (await tg.fullChat(core, s3, gTeam)).keys.includes('u43'));
const ch2 = await tg.createChannel(core, s3, 'Мой канал', '', true);
const myCh = ch2.peers.find((p) => p.kind === 'channel');
await tg.addMembers(core, s3, myCh, [lin2]);
check('invite to my channel', (await tg.fullChat(core, s3, myCh)).keys.includes('u43') && myCh.admin === true);
await tg.removeMember(core, s3, myCh, lin2);
check('remove from my channel', !(await tg.fullChat(core, s3, myCh)).keys.includes('u43'));

// admins: promote and demote in a basic group and in my channel
const aTeam = (await tg.dialogs(core, s3)).peers.find((p) => p.key === 'c9');
const aGrace = (await tg.contacts(core, s3)).peers.find((p) => p.key === 'u42');
let fc = await tg.fullChat(core, s3, aTeam);
check('member roles: I created the group', fc.roles[fc.keys.indexOf('u1000')] === 'creator' && fc.roles[fc.keys.indexOf('u42')] === '');
await tg.setAdmin(core, s3, aTeam, aGrace, true);
fc = await tg.fullChat(core, s3, aTeam);
check('make a group member an admin', fc.roles[fc.keys.indexOf('u42')] === 'admin');
await tg.setAdmin(core, s3, aTeam, aGrace, false);
fc = await tg.fullChat(core, s3, aTeam);
check('take admin rights away', fc.roles[fc.keys.indexOf('u42')] === '');
await tg.addMembers(core, s3, myCh, [aGrace]);
await tg.setAdmin(core, s3, myCh, aGrace, true);
fc = await tg.fullChat(core, s3, myCh);
check('channel admin with rights but not adding admins', fc.roles[fc.keys.indexOf('u42')] === 'admin' && w.lastRights.delete_messages && !w.lastRights.add_admins && fc.roles[fc.keys.indexOf('u1000')] === 'creator');

// who read a message in a small group
w.findMsg('c9', 11).readBy = [[42n, 1767300000], [43n, 1767300500]];
const rb = await tg.readBy(core, s3, aTeam, 11);
check('who read a message', rb.length === 2 && rb[0].peer === 'u42' && rb[1].date === 1767300500);

// create, edit and delete a chat folder
const flPeers = (await tg.dialogs(core, s3)).peers;
const fGrace = flPeers.find((p) => p.key === 'u42'), fNewsF = flPeers.find((p) => p.key === 'h100');
await tg.saveFilter(core, s3, 3, { title: 'Личное', emoticon: '🏠', contacts: true, exclude_muted: true, include: [fGrace], pinned: [fGrace], exclude: [fNewsF] });
let fl = await tg.dialogFilters(core, s3);
const mine3 = fl.find((f) => f.id === 3);
check('create a folder', mine3?.title === 'Личное' && mine3.contacts && mine3.exclude_muted && mine3.pinned.join() === 'u42' && mine3.exclude.join() === 'h100' && mine3.emoticon === '🏠');
await tg.saveFilter(core, s3, 3, { title: 'Дом', groups: true, include: [] });
fl = await tg.dialogFilters(core, s3);
check('rename and change a folder', fl.find((f) => f.id === 3).title === 'Дом' && fl.find((f) => f.id === 3).groups && !fl.find((f) => f.id === 3).contacts);
await tg.saveFilter(core, s3, 3, null);
check('delete a folder', !(await tg.dialogFilters(core, s3)).some((f) => f.id === 3));

// scheduled messages
const sGrace = (await tg.dialogs(core, s3)).peers.find((p) => p.key === 'u42');
const when = Math.floor(Date.now() / 1000) + 3600;
await tg.sendScheduled(core, s3, sGrace, 'напомнить завтра', when);
await tg.sendScheduled(core, s3, sGrace, 'второе позже', when + 60);
let sch = await tg.scheduled(core, s3, sGrace);
check('scheduled messages listed with their time', sch.messages.length === 2 && sch.messages[0].date === when && sch.messages[0].out && !w.dialogs.get('u42').msgs.some((m) => m.text === 'напомнить завтра'));
const nowEv = await tg.sendScheduledNow(core, s3, sGrace, [sch.messages[0].id]);
check('send a scheduled message now', nowEv.events.some((e) => e.kind === 'new' && e.msg.text === 'напомнить завтра') && w.dialogs.get('u42').msgs.at(-1).text === 'напомнить завтра');
await tg.deleteScheduled(core, s3, sGrace, [(await tg.scheduled(core, s3, sGrace)).messages[0].id]);
check('delete a scheduled message', (await tg.scheduled(core, s3, sGrace)).messages.length === 0);

// add and delete a contact by phone number
const nobody = await tg.addContact(core, s3, '+1 555 0999', 'Никто');
check('a number nobody uses adds nobody', nobody.keys.length === 0);
const alan = await tg.addContact(core, s3, '+1 555 0144', 'Алан', 'Тьюринг');
check('add a contact by phone number', alan.keys.join() === 'u44' && alan.peers[0].name === 'Алан Тьюринг' && (await tg.contacts(core, s3)).keys.includes('u44'));
await tg.deleteContact(core, s3, alan.peers[0]);
check('delete a contact', !(await tg.contacts(core, s3)).keys.includes('u44'));

// forward without the author, link to a channel post
const fNews = (await tg.dialogs(core, s3)).peers.find((p) => p.key === 'h100');
const fSaved = (await tg.dialogs(core, s3)).peers.find((p) => p.is_self);
const fw2 = await tg.forward(core, s3, fNews, [1], fSaved, { dropAuthor: true });
const copy = fw2.events.find((e) => e.kind === 'new')?.msg;
check('forward without the author', copy && !copy.fwd_from && copy.text === 'Новости дня');
check('link to a channel post', (await tg.messageLink(core, s3, fNews, 2)).link === 'https://t.me/bloodnews/2' && fNews.username === 'bloodnews');
s3.close();
console.log(fails.length ? 'FEATURES FAIL' : 'FEATURES OK');
process.exit(fails.length ? 1 : 0);
