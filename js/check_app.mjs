// Offline test of the web client (web/app.html + app.mjs + ui.mjs) in jsdom against FakeDC's account:
// sign-in, chat list with folders and archive, history with own messages, dates, photos, replies,
// edits, reactions, deletes, forwards, search, a pushed message, settings, sessions, uploads, files,
// reload with the saved session, import of session.json and log out.
// Usage: node check_app.mjs tgproto.wasm /path/to/node_modules   (any node_modules that has jsdom)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadCore } from './tgclient.mjs';
import { FakeDC } from './fake_dc.mjs';
import { encode } from './fake_world.mjs';

const { JSDOM } = createRequire(path.join(process.argv[3], 'x.js'))('jsdom');
const html = fs.readFileSync(new URL('../web/app.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '')
  .replace(/<link rel="stylesheet" href="app.css">/, () => `<style>${fs.readFileSync(new URL('../web/app.css', import.meta.url), 'utf8')}</style>`);
const dom = new JSDOM(html, { url: 'http://localhost/web/app.html', pretendToBeVisual: true });
const w = dom.window;
Object.assign(globalThis, { document: w.document, localStorage: w.localStorage, FileReader: w.FileReader, CSS: w.CSS, getComputedStyle: w.getComputedStyle });
let reloaded = 0; globalThis.location = { reload: () => reloaded++ };

const dc = new FakeDC(), world = dc.world;
const wasm = fs.readFileSync(process.argv[2]);
globalThis.__bloodTest = { WebSocket: dc.socketClass(), urlFor: (n) => `wss://fake/dc${n}`, extraPrime: dc.P,
  core: async () => { const core = await loadCore(wasm);
    core.e = Object.assign(Object.create(null), core.e, { tg_trusted_keys: (_t, p) => { core.mem().set(dc.keyBlob, p); return dc.keyBlob.length; } });
    return core; } };
const T = globalThis.__bloodTest; T.reconnectDelay = 30; T.pingEvery = 0;

const $ = (id) => w.document.getElementById(id);
const $$ = (sel, root = w.document) => [...root.querySelectorAll(sel)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f, ms = 15000) { for (let t = 0; t < ms; t += 20) { if (f()) return; await sleep(20); } throw new Error('timed out waiting for ' + what); }
const submit = (form) => form.dispatchEvent(new w.Event('submit', { cancelable: true }));
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const shown = (el) => { for (let e = el; e; e = e.parentElement) if (w.getComputedStyle(e).display === 'none') return false; return true; };
const fails = []; const check = (name, ok) => { console.log((ok ? '  ok   ' : '  FAIL ') + name); if (!ok) fails.push(name); };
const row = (name) => $$('#chats .row').find((r) => r.querySelector('.name')?.textContent.includes(name));
const bubbles = () => $$('#msgs .msg');
const typeAndSend = async (text) => { $('text').value = text; $('text').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' })); };

await import('../web/app.mjs');
await until('login screen', () => !$('login').hidden);
check('fresh browser shows only the api_id/api_hash step', shown($('f-api')) && !shown($('f-ask')) && !shown($('main')));
$('f-api').elements.apiId.value = '12345'; $('f-api').elements.apiHash.value = 'fakehash'; submit($('f-api'));
for (const [label, value] of [['Номер телефона', '+1 555 0100'], ['Код из Telegram', dc.code], ['Облачный пароль', dc.password]]) {
  await until(label + ' prompt', () => !$('f-ask').hidden && $('ask-label').textContent.includes(label));
  check(label + ' step is the only one on screen', shown($('f-ask')) && !shown($('f-api')) && !shown($('import')));
  $('f-ask').elements.v.value = value; submit($('f-ask'));
}
await until('chat list', () => !$('main').hidden && $$('#chats .row').length > 3);
check('main view replaces the sign-in screen', shown($('main')) && !shown($('login')) && !shown($('composer')));
await until('archive row', () => row('Архив'));
const names = $$('#chats .row .name').map((n) => n.textContent);
check('chat list: archive row, then chats newest first', names[0].startsWith('Архив') && names[1].startsWith('Grace') && names.some((n) => n.startsWith('News')) && names.some((n) => n.startsWith('Избранное')));
check('unread badges, muted badge grey, group preview with author', row('Grace').querySelector('.badge').textContent === '2' && row('News').querySelector('.badge.muted') && row('Team').querySelector('.sub').textContent.startsWith('Grace: Файл') === false && row('Team').querySelector('.sub').textContent.includes('Когда созвон'));
check('unread mention shows an @ badge', row('Team').querySelector('.badge.at')?.textContent === '@');
await until('folders', () => $$('#folders button').length === 2);
click($$('#folders button')[1]);
check('folder "Work" shows the groups: Team and Blood Dev', $$('#chats .row').length === 2 && row('Team') && row('Blood Dev'));
click($$('#folders button')[0]);
click(row('Архив'));
check('archive shows the old group', row('Old group') && !$('archive-bar').hidden);
click($('archive-bar').querySelector('.back'));
await until('avatar', () => row('Grace').querySelector('.avatar img'));
check('Grace\'s profile picture loads in the list', row('Grace').querySelector('.avatar img').src.startsWith('blob:'));

// Grace: history, own messages, photo from DC2, read mark
click(row('Grace'));
await until('history', () => bubbles().length === 4);
check('own messages on the right, also the one sent without the out flag', bubbles().map((b) => b.classList.contains('out')).join() === 'true,false,true,false');
check('date separators', $$('#msgs .day').length >= 1);
check('"Unread messages" sits above the first unread message', $('msgs').querySelector('.unread-sep')?.textContent === 'Непрочитанные сообщения' && $('msgs').querySelector('.unread-sep').nextElementSibling?.classList.contains('msg') && !$('msgs').querySelector('.unread-sep').nextElementSibling.classList.contains('out'));
await until('photo', () => $('msgs').querySelector('.photo img'), 30000);
check('photo from DC2 shows', $('msgs').querySelector('.photo img').src.startsWith('blob:') && dc.log.includes('importAuthorization'));
await until('read', () => world.dialogs.get('u42').unread === 0);
check('opening the chat marks it read', !row('Grace').querySelector('.badge')?.textContent.match(/\d/));
check('header shows online status', $('sub').textContent === 'в сети');
await until('pinned bar', () => !$('pinned').hidden);
check('pinned message bar', $('pinned').textContent.includes('Привет из Blood'));

// reply with formatting via the context menu
const graceMsg = bubbles().find((b) => b.textContent.includes('Привет из Blood'));
graceMsg.dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }));
check('context menu with reactions and actions', !$('ctx').hidden && $$('#ctx .react [data-e]').length === 8 && $('ctx').querySelector('[data-more]') && $$('#ctx [data-a]').map((b) => b.dataset.a).join() === 'reply,copy,forward,unpinMsg,select,del');
click($('ctx').querySelector('[data-a="reply"]'));
check('reply bar names Grace', !$('bar').hidden && $('bar').textContent.includes('Grace'));
await typeAndSend('**жирно** и [ссылка](https://example.org)');
await until('sent reply', () => bubbles().length === 5);
const last = bubbles().at(-1);
check('reply sent with quote, bold and link', last.classList.contains('out') && last.querySelector('.quote').textContent.includes('Привет из Blood') && last.querySelector('.text b')?.textContent === 'жирно' && last.querySelector('a').href === 'https://example.org/');
check('the server got the entities', world.dialogs.get('u42').msgs.at(-1).entities?.length === 2 && world.dialogs.get('u42').msgs.at(-1).reply === 7);

// edit the last own message with ArrowUp
$('text').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowUp' }));
check('ArrowUp starts editing with markdown restored', !$('bar').hidden && $('text').value === '**жирно** и [ссылка](https://example.org)');
await typeAndSend('исправлено');
await until('edited', () => bubbles().at(-1).textContent.includes('исправлено'));
check('edited message shows the mark', bubbles().at(-1).querySelector('.meta').textContent.includes('изм.'));

// reaction, then delete
T.app.showCtx(7, 10, 10); click($('ctx').querySelector('[data-e="🔥"]'));
await until('reaction', () => world.dialogs.get('u42').msgs.find((m) => m.id === 7).reactions?.['🔥'] === 1);
check('reaction shown and sent', bubbles().find((b) => b.dataset.id === '7').querySelector('.reactions .mine')?.textContent.includes('🔥'));
T.app.showCtx(8, 10, 10); click($('ctx').querySelector('[data-more]'));
await until('all reactions', () => $$('#ctx .react.all [data-e]').length === 12);
check('all reactions without premium ones', !$('ctx').querySelector('[data-e="🐳"]'));
click($('ctx').querySelector('[data-e="🎉"]'));
await until('party reaction', () => world.dialogs.get('u42').msgs.find((m) => m.id === 8).reactions?.['🎉'] === 1);
check('a reaction from the full list is sent', true);
const editedId = Number(bubbles().at(-1).dataset.id);
T.app.showCtx(editedId, 10, 10); click($('ctx').querySelector('[data-a="del"]'));
check('delete asks, offering delete for everyone', !$('modal').hidden && $('revoke')?.checked);
click($('modal').querySelector('[data-x="ok"]'));
await until('deleted', () => bubbles().length === 4);
check('deleted for everyone', world.lastRevoke === true && !world.dialogs.get('u42').msgs.some((m) => m.id === editedId));

// forward Grace's message to Saved Messages
T.app.showCtx(7, 10, 10); click($('ctx').querySelector('[data-a="forward"]'));
const target = $$('#modal .row').find((r) => r.textContent.includes('Избранное'));
click(target);
await until('forwarded', () => world.dialogs.get('u1000').msgs.at(-1).fwd === 'u42');
check('forward to Saved Messages', world.dialogs.get('u1000').msgs.at(-1).text === 'Привет из Blood');

// a message pushed while another chat is open
world.dialogs.get('c9').msgs.push({ id: world.newId('c9'), from: 'u43', text: 'новое в группе', date: 1767300000 });
dc.push(encode({ _: 'updates', updates: [{ _: 'updateNewMessage', message: world.msgTL('c9', world.dialogs.get('c9').msgs.at(-1)), pts: 1, pts_count: 1 }], users: [world.userTL(43n)], chats: [world.chatTL('c9')], date: 1, seq: 0 }));
await until('pushed', () => row('Team').querySelector('.sub').textContent.includes('новое в группе'));
check('pushed message moves Team up with a badge', $$('#chats .row .name')[1].textContent.startsWith('Team') && row('Team').querySelector('.badge:not(.at)').textContent === '2');
dc.push(encode({ _: 'updateShort', update: { _: 'updateUserTyping', user_id: 42n, action: { _: 'sendMessageTypingAction' } }, date: 1 }));
await until('typing', () => $('sub').textContent === 'печатает…');
check('typing shows in the header', true);
dc.push(encode({ _: 'updateShort', update: { _: 'updateUserTyping', user_id: 42n, action: { _: 'sendMessageRecordAudioAction' } }, date: 1 }));
await until('recording voice', () => $('sub').textContent === 'записывает голосовое…' && row('Grace').querySelector('.sub').textContent === 'записывает голосовое…');
check('recording a voice message shows in the header and the chat list', true);
dc.push(encode({ _: 'updateShort', update: { _: 'updateUserTyping', user_id: 42n, action: { _: 'sendMessageCancelAction' } }, date: 1 }));
await until('action cancelled', () => $('sub').textContent !== 'записывает голосовое…');
check('a cancelled action goes away at once', true);

// drafts survive switching chats
$('text').value = 'недописанное';
click(row('Linus'));
await until('linus history', () => bubbles().length === 5);
await until('draft in list', () => row('Grace').querySelector('.draft'), 9000);
check('draft shown in the chat list', row('Grace').querySelector('.sub').textContent.includes('недописанное'));

// media of every kind in Linus's chat
await until('sticker', () => $('msgs').querySelector('.sticker-box img'));
check('sticker shows inline without a bubble', $('msgs').querySelector('.msg.sticker .sticker-box img').src.startsWith('blob:'));
await until('gif', () => $('msgs').querySelector('.video video'));
check('GIF plays inline', $('msgs').querySelector('.video video').loop === true);
await until('video thumb', () => $$('#msgs .video img').length === 1);
click($$('#msgs .video').find((v) => v.querySelector('img')));
await until('video plays', () => $$('#msgs .video video').length === 2);
check('video thumbnail, then the full video on click', $$('#msgs .video video').some((v) => v.controls));
const vbox = $$('#msgs .voice').find((v) => v.textContent.includes('0:03'));
check('voice message shows its waveform', vbox && vbox.querySelectorAll('.wave i').length === 40 && vbox.querySelector('.wave i').style.height === '2px' && [...vbox.querySelectorAll('.wave i')].some((i) => i.style.height === '26px'));
click(vbox.querySelector('.vplay'));
await until('voice', () => vbox._audio?.src.startsWith('blob:'));
check('voice message plays in place with a pause button', vbox.querySelector('.vplay').textContent === '❚❚');
click(vbox.querySelector('.vplay'));
await until('album', () => $$('#msgs .album .photo img').length === 2);
check('album shows as one bubble with two photos and the caption', $$('#msgs .album').length === 1 && $('msgs').querySelector('.album').closest('.msg').textContent.includes('альбом'));
// media viewer: open the first album photo, go to the next, close with Esc
click($$('#msgs .album .photo img')[0]);
await until('viewer', () => w.document.querySelector('.viewer.gallery img')?.src.startsWith('blob:'));
check('viewer shows the photo with its author and the count', w.document.querySelector('.viewer .who b').textContent === 'Linus' && w.document.querySelector('.viewer .count').textContent === '1 / 2');
click(w.document.querySelector('.viewer .next'));
await until('second photo', () => w.document.querySelector('.viewer .count').textContent === '2 / 2' && w.document.querySelector('.viewer figcaption').textContent === 'альбом');
check('next photo with its caption, download link ready', w.document.querySelector('.viewer .dl').getAttribute('href')?.startsWith('blob:') && w.document.querySelector('.viewer .next').hidden);
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('Esc closes the viewer', !w.document.querySelector('.viewer'));
click(row('Grace'));
await until('grace again', () => bubbles().length >= 4);
check('draft restored in the composer', $('text').value === 'недописанное');
check('the draft is kept on the server for other devices', world.dialogs.get('u42').draft === 'недописанное');
dc.push(encode({ _: 'updateShort', update: { _: 'updateDraftMessage', peer: { _: 'peerUser', user_id: 43n }, draft: { _: 'draftMessage', message: 'с телефона', date: 1 } }, date: 1 }));
await until('draft from another device', () => row('Linus')?.querySelector('.draft') && row('Linus').querySelector('.sub').textContent.includes('с телефона'));
check('a draft written on another device shows in the chat list', true);
dc.push(encode({ _: 'updateShort', update: { _: 'updateDraftMessage', peer: { _: 'peerUser', user_id: 43n }, draft: { _: 'draftMessageEmpty' } }, date: 1 }));
await until('draft cleared elsewhere', () => !row('Linus')?.querySelector('.draft'));
check('a draft cleared on another device goes away here', true);
await T.app.jumpToDate(new Date(1767150006 * 1000).toISOString().slice(0, 10));
const firstOfDay = world.dialogs.get('u42').msgs.filter((m) => m.date >= Math.floor(new Date(new Date(1767150006 * 1000).toISOString().slice(0, 10) + 'T00:00:00').getTime() / 1000)).sort((a, b) => a.id - b.id)[0];
await until('date jump', () => $('msgs').querySelector(`[data-id="${firstOfDay.id}"]`)?.classList.contains('flash'));
check('jump to a date shows the first message of that day', true);
// pin a message: the bar above the chat shows it; unpin brings back the older pinned one
T.app.showCtx(9, 10, 10); click($('ctx').querySelector('[data-a="pinMsg"]'));
await until('pin sheet', () => $('pin-opt'));
click($('modal').querySelector('[data-x="ok"]'));
await until('pinned bar', () => world.findMsg('u42', 9).pinned && $('pinned').textContent.includes('смотри'));
check('pin a message for both sides', world.lastPin.oneSide === false);
T.app.showCtx(9, 10, 10); click($('ctx').querySelector('[data-a="unpinMsg"]'));
await until('unpinned', () => !world.findMsg('u42', 9).pinned && $('pinned').textContent.includes('Привет из Blood'));
check('unpin shows the previous pinned message', true);
// several pinned: the bar counts them (#2 newest), a tap goes to one and shows the next older; ☰ lists them; Unpin all
T.app.showCtx(9, 10, 10); click($('ctx').querySelector('[data-a="pinMsg"]'));
await until('pin sheet 2', () => $('pin-opt'));
click($('modal').querySelector('[data-x="ok"]'));
await until('two pinned', () => $('pinned-n').textContent === ' #2' && !$('pinned-list').hidden);
check('the bar shows the newest of two pinned as #2', $('pinned').textContent.includes('смотри'));
click($('pinned').querySelector('.body'));
await until('next older', () => $('pinned-n').textContent === ' #1');
check('a tap on the bar shows the next older pinned message', $('pinned').textContent.includes('Привет из Blood'));
click($('pinned-list'));
await until('pinned list', () => $('modal').querySelectorAll('.pin-list [data-id]').length === 2);
check('the list names how many are pinned', /2 закреплённых сообщения/.test($('modal').textContent));
click($('modal').querySelector('[data-x="all"]'));
await until('unpin all ask', () => $('modal').textContent.includes('Открепить все закреплённые'));
click($('modal').querySelector('[data-x="ok"]'));
await until('unpinned all', () => $('pinned').hidden && world.unpinnedAll === 1);
check('Unpin all clears the bar and every pin', !world.findMsg('u42', 9).pinned && !(world.dialogs.get('u42').msgs.some((m) => m.pinned)));
$('text').value = '';

// group: authors, document card, download
click(row('Team'));
await until('team history', () => bubbles().length >= 3);
check('group shows author names and a service message', bubbles().some((b) => b.querySelector('.author')?.textContent === 'Linus') && $$('#msgs .service').some((x) => x.textContent.includes('создал(а) группу «Team»')));
const docBtn = $$('#msgs .doc .ic').find((b) => b.closest('.msg').textContent.includes('report.pdf'));
let downloaded = null; const realCreate = URL.createObjectURL; URL.createObjectURL = (b) => { downloaded = b; return realCreate(b); };
click(docBtn);
await until('download', () => downloaded && downloaded.size === world.pdfBytes.length);
URL.createObjectURL = realCreate;
check('document downloads in full', downloaded.size === world.pdfBytes.length);

// upload a file into Team
const uploading = T.app.attach([new w.File([new Uint8Array([1, 2, 3, 4, 5])], 'data.bin', { type: 'application/octet-stream' })]);
await until('upload modal', () => !$('modal').hidden);
click($('modal').querySelector('[data-x="ok"]'));
await uploading; await until('uploaded', () => bubbles().some((b) => b.textContent.includes('data.bin')));
check('file upload appears in the chat', Buffer.from(world.lastUpload).equals(Buffer.from([1, 2, 3, 4, 5])));

// poll in Team: vote, then retract
click(row('Team'));
await until('team poll', () => $('msgs').querySelector('.poll'));
click($$('#msgs .poll .opt').find((b) => b.textContent === 'Вечером'));
await until('voted', () => $('msgs').querySelector('.poll .res'));
check('vote shows results with my choice', $$('#msgs .poll .res').length === 2 && $('msgs').querySelector('.poll .mine').textContent === 'Вечером' && world.dialogs.get('c9').msgs.find((m) => m.id === 13).poll.chosen === 1);
click($('msgs').querySelector('.poll .retract'));
await until('retracted', () => $('msgs').querySelector('.poll .opt'));
check('retract brings the answers back', world.dialogs.get('c9').msgs.find((m) => m.id === 13).poll.chosen === null);

// reply with a quote: the selected part of a message
globalThis.getSelection = () => ({ toString: () => 'команде' });
T.app.showCtx(11, 10, 10); click($('ctx').querySelector('[data-a="reply"]'));
delete globalThis.getSelection;
check('reply bar shows the quote', $('bar').textContent.includes('«команде»'));
await typeAndSend('ок, с цитатой');
await until('quoted reply', () => world.dialogs.get('c9').msgs.at(-1).text === 'ок, с цитатой');
check('reply sent with the quote', world.dialogs.get('c9').msgs.at(-1).quote === 'команде' && world.dialogs.get('c9').msgs.at(-1).quoteOffset === 7);
await until('quote shown', () => bubbles().at(-1).querySelector('.quote')?.textContent.includes('«команде»'));
check('the reply shows the quoted part', true);

// mentions: shown as links, @ picker by username and by name
check('mention of me shows as a link to my chat', $('msgs').querySelector('.mention[data-peer="u1000"]')?.textContent === 'Ada');
$('text').value = '@gr'; $('text').setSelectionRange(3, 3); $('text').dispatchEvent(new w.Event('input'));
await until('mention list', () => !$('mention-pop').hidden && $$('#mention-pop .row').length === 1);
click($('mention-pop').querySelector('.row'));
check('picking a member with a username inserts @username', $('text').value === '@grace_h ' && $('mention-pop').hidden);
$('text').value = 'спасибо @li'; $('text').setSelectionRange(11, 11); $('text').dispatchEvent(new w.Event('input'));
await until('mention list 2', () => !$('mention-pop').hidden && $('mention-pop').textContent.includes('Linus'));
click($('mention-pop').querySelector('.row'));
await typeAndSend($('text').value);
await until('mention sent', () => world.dialogs.get('c9').msgs.at(-1).text === 'спасибо Linus');
const ment = world.dialogs.get('c9').msgs.at(-1).entities?.[0];
check('a member without a username is mentioned by name', ment?._ === 'messageEntityMentionName' && ment.user_id === 43n && ment.offset === 8 && ment.length === 5);
await until('mention link', () => bubbles().at(-1).querySelector('.mention[data-peer="u43"]'));
check('the sent mention shows as a link', true);

// who read my message in the group
const myTeamMsg = world.dialogs.get('c9').msgs.filter((m) => m.out && m.text).at(-1);
myTeamMsg.readBy = [[42n, 1767300000]];
T.app.showCtx(myTeamMsg.id, 10, 10);
await until('seen by', () => $('ctx').querySelector('[data-a="seen"]'));
check('own group message shows who read it', $('ctx').querySelector('[data-a="seen"]').textContent.includes('1'));
click($('ctx').querySelector('[data-a="seen"]'));
await until('seen list', () => !$('modal').hidden && $('modal').textContent.includes('Grace'));
click($('modal').querySelector('[data-x="cancel"]'));
check('seen-by list names the reader', true);

// mute for a while from the chat list menu
row('Grace').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
click($('ctx').querySelector('[data-a="mute"]'));
await until('mute durations', () => $('ctx').querySelector('[data-m="3600"]'));
click($('ctx').querySelector('[data-m="3600"]'));
await until('muted for an hour', () => world.dialogs.get('u42').muted && world.lastMuteUntil > Date.now() / 1000 + 3500 && world.lastMuteUntil < Date.now() / 1000 + 3700 && T.app.st.dialogs.get('u42').muted);
check('mute for 1 hour', T.app.st.dialogs.get('u42').muted);
row('Grace').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
click($('ctx').querySelector('[data-a="unmute"]'));
await until('unmuted', () => !world.dialogs.get('u42').muted && !T.app.st.dialogs.get('u42').muted);
check('unmute', true);

// scheduled messages: send later, list, send now, delete
click(row('Grace'));
await until('grace open', () => $('title').textContent === 'Grace');
$('text').value = 'позже 1';
T.app.scheduleSend();
await until('schedule sheet', () => $('sch-at'));
click($('modal').querySelector('[data-x="ok"]'));
await until('scheduled 1', () => (world.dialogs.get('u42').sched || []).length === 1 && !$('sched-btn').hidden);
check('send later stores the message and shows the calendar button', $('text').value === '' && !world.dialogs.get('u42').msgs.some((m) => m.text === 'позже 1'));
$('text').value = 'позже 2';
$('send').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
click($('ctx').querySelector('[data-a="later"]'));
await until('schedule sheet 2', () => $('sch-at'));
click($('modal').querySelector('[data-x="ok"]'));
await until('scheduled 2', () => (world.dialogs.get('u42').sched || []).length === 2);
click($('sched-btn'));
await until('scheduled list', () => $$('#modal .row.sched').length === 2);
check('scheduled list shows both', $('modal').textContent.includes('позже 1') && $('modal').textContent.includes('позже 2'));
click($('modal').querySelector('[data-now]'));
await until('sent now', () => bubbles().at(-1)?.textContent.includes('позже 1') && $$('#modal .row.sched').length === 1);
check('send a scheduled message now', world.dialogs.get('u42').msgs.at(-1).text === 'позже 1');
click($('modal').querySelector('[data-del]'));
await until('deleted', () => (world.dialogs.get('u42').sched || []).length === 0 && $$('#modal .row.sched').length === 0);
click($('modal').querySelector('[data-x="cancel"]'));
check('delete a scheduled message', true);
click(row('Team'));
await until('team again', () => $('title').textContent.startsWith('Team') && $('msgs').querySelector('.poll'));

// group info with members
await T.app.showInfo();
await until('members', () => $$('#info .row').length === 3);
check('group info lists about and members', $('info').textContent.includes('Рабочий чат') && $$('#info .row').some((r) => r.textContent.includes('Linus')));
$('info').hidden = true;

// sticker picker: send a sticker into Team
click($('emoji-btn'));
click($('emoji').querySelector('[data-tab="stickers"]'));
await until('stickers', () => $$('#sticker-grid button:not([data-sec]) img').length === 2);
check('sticker picker shows the installed set', $('sticker-grid').textContent.includes('Котики'));
check('a Recent row comes first', $('sticker-grid').querySelector('.set-title').textContent === 'Недавние' && $$('#sticker-grid button[data-sec="recent"]').length === 1);
click($$('#sticker-grid button:not([data-sec])')[0]);
await until('sticker sent', () => bubbles().at(-1)?.classList.contains('sticker'));
check('sticker sent from the picker', world.dialogs.get('c9').msgs.at(-1).media?.document?.id === 5001n);
// favourites: from the sent sticker's menu, then a Favorites row above Recent; right-click a favourite takes it off
T.app.showCtx(world.dialogs.get('c9').msgs.at(-1).id, 10, 10);
click($('ctx').querySelector('[data-a="favAdd"]'));
await until('faved', () => (world.favedIds || []).includes(5001n));
$('sticker-grid').removeAttribute('data-loaded');
click($('emoji-btn')); click($('emoji').querySelector('[data-tab="stickers"]'));
await until('fav row', () => $$('#sticker-grid button[data-sec="fav"]').length === 1);
check('Favorites come first and the sent sticker leaves Recent for them', $('sticker-grid').querySelector('.set-title').textContent === 'Избранные' && $$('#sticker-grid button[data-sec="recent"]').length === 1);
$$('#sticker-grid button[data-sec="fav"]')[0].dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
await until('sticker menu', () => !$('sticker-menu').hidden);
click($('sticker-menu').querySelector('[data-s="fav"]'));
await until('unfaved', () => !(world.favedIds || []).includes(5001n));
check('remove a sticker from Favorites', true);
$$('#sticker-grid button[data-sec="recent"]')[0].dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
await until('recent menu', () => !$('sticker-menu').hidden && $('sticker-menu').querySelector('[data-s="rmRecent"]'));
const recentBefore = world.recentIds.length;
click($('sticker-menu').querySelector('[data-s="rmRecent"]'));
await until('recent removed', () => world.recentIds.length === recentBefore - 1);
check('remove a sticker from Recent', true);
$('emoji').hidden = true; $('sticker-menu').hidden = true;

// new group with Grace
const creating = T.app.newChat('group');
await until('contacts', () => $$('#modal .row').length === 2);
click($$('#modal .row').find((r) => r.textContent.includes('Grace')));
click($('modal').querySelector('[data-x="ok"]'));
await until('title', () => $('nt-title'));
$('nt-title').value = 'Проект Blood';
click($('modal').querySelector('[data-x="ok"]'));
await creating;
await until('group opened', () => $('title').textContent === 'Проект Blood');
check('new group created and opened', row('Проект Blood') && $$('#msgs .service').length === 1);

// new message to a contact
const msgTo = T.app.newChat('message');
await until('contacts 2', () => $$('#modal .row').length === 2);
click($$('#modal .row').find((r) => r.textContent.includes('Linus')));
await msgTo;
await until('linus opened', () => $('title').textContent === 'Linus');
check('new message opens the chat with the contact', true);

// select two messages and delete them together
const lin = world.dialogs.get('u43').msgs.length;
const [m1, m2] = bubbles().slice(-2).map((li) => Number(li.dataset.id));
T.app.showCtx(m1, 10, 10); click($('ctx').querySelector('[data-a="select"]'));
click(bubbles().find((li) => Number(li.dataset.id) === m2).querySelector('.bubble') || bubbles().find((li) => Number(li.dataset.id) === m2));
check('selecting messages shows the count', !$('select-bar').hidden && $('select-n').textContent.startsWith('2'));
click($('sel-del'));
await until('delete sheet', () => !$('modal').hidden);
click($('modal').querySelector('[data-x="ok"]'));
await until('two gone', () => world.dialogs.get('u43').msgs.length === lin - 2 && !bubbles().some((li) => [m1, m2].includes(Number(li.dataset.id))));
check('two selected messages deleted at once', $('select-bar').hidden);

// GIF panel
click($('emoji-btn'));
click($('emoji').querySelector('[data-tab="gifs"]'));
await until('gifs', () => $$('#gif-grid button').length === 1);
click($$('#gif-grid button')[0]);
await until('gif sent', () => world.dialogs.get('u43').msgs.at(-1).media?.document?.id === 4002n);
check('GIF sent from the GIF panel', true);

// voice message: mic button records and sends
let recStopped = 0;
globalThis.MediaRecorder = class { static isTypeSupported(x) { return x === 'audio/ogg;codecs=opus'; }
  constructor(_s, o) { this.mimeType = o.mimeType; } start() {}
  stop() { recStopped++; this.ondataavailable({ data: new Blob([new Uint8Array([79, 103, 103, 83, 1, 2])]) }); this.onstop(); } };
Object.defineProperty(globalThis.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
check('empty composer shows the mic instead of send', !$('mic').hidden && $('send').hidden);
click($('mic'));
await until('recording', () => $('mic').classList.contains('rec'));
click($('mic'));
await until('voice sent', () => bubbles().at(-1)?.querySelector('.voice, audio, .doc'));
const vmsg = world.dialogs.get('u43').msgs.at(-1);
check('voice message recorded and sent', recStopped === 1 && vmsg.media?.document?.mime_type === 'audio/ogg' && Buffer.from(world.lastUpload).equals(Buffer.from([79, 103, 103, 83, 1, 2])));
$('text').value = 'x'; $('text').dispatchEvent(new w.Event('input'));
check('typing swaps the mic for send', $('mic').hidden && !$('send').hidden);
$('text').value = ''; $('text').dispatchEvent(new w.Event('input'));

// chat list menu: pin, archive, unarchive, leave
const rowCtx = (name) => row(name).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
rowCtx('Linus'); click($('ctx').querySelector('[data-a="pin"]'));
await until('pinned', () => T.app.st.dialogs.get('u43').pinned && row('Linus').querySelector('.pin'));
check('pin from the chat menu moves the chat up', world.dialogs.get('u43').pinned === true);
rowCtx('Linus'); click($('ctx').querySelector('[data-a="unpin"]'));
await until('unpinned', () => world.dialogs.get('u43').pinned === false && !T.app.st.dialogs.get('u43').pinned);
rowCtx('Linus'); click($('ctx').querySelector('[data-a="toArchive"]'));
await until('archived', () => !row('Linus') && world.dialogs.get('u43').folder === 1);
check('archive from the chat menu hides the chat', true);
click($$('#chats .row').find((r) => r.dataset.k === 'archive'));
await until('archive list', () => row('Linus'));
rowCtx('Linus'); click($('ctx').querySelector('[data-a="fromArchive"]'));
await until('back', () => T.app.st.dialogs.get('u43').folder === 0 && !row('Linus'));
click($('archive-bar').querySelector('button'));
await until('main list', () => row('Linus'));
check('unarchive brings it back', true);
rowCtx('Проект Blood'); click($('ctx').querySelector('[data-a="leave"]'));
await until('leave sheet', () => !$('modal').hidden);
click($('modal').querySelector('[data-x="ok"]'));
await until('left', () => !row('Проект Blood'));
check('leave a group from the chat menu', ![...world.dialogs.keys()].some((k) => world.dialogs.get(k)?.title === 'Проект Blood'));

// profile photo
await T.app.showSettings('main');
const ph = $('ph-file');
Object.defineProperty(ph, 'files', { configurable: true, value: [new w.File([new Uint8Array([0xff, 0xd8, 1, 2, 3])], 'me.jpg', { type: 'image/jpeg' })] });
ph.dispatchEvent(new w.Event('change'));
await until('photo set', () => world.profileUpload && $('settings').querySelector('.avatar.big img'));
check('profile photo uploaded and shown in settings', Buffer.from(world.profileUpload).equals(Buffer.from([0xff, 0xd8, 1, 2, 3])));
$('settings').hidden = true;

// privacy settings: last seen for contacts only, never Grace; blocked users; username
await T.app.showSettings('privacy');
await until('privacy rows', () => $('settings').querySelector('[data-pv="1"]')?.textContent === 'Все' && $('bl-n').textContent === 'Нет' && $('pw-s').textContent === 'Вкл');
check('privacy page shows each setting, blocked users and the cloud password', $('settings').querySelector('[data-pv="0"]').textContent === 'Мои контакты');
click($('settings').querySelector('[data-go="pv1"]'));
await until('last seen page', () => $('settings').querySelector('[name="pv"]'));
const radio = $$('#settings [name="pv"]').find((r) => r.value === '1'); radio.checked = true; radio.dispatchEvent(new w.Event('change'));
await until('exceptions', () => $('settings').querySelector('[data-add="allow"]') && $('settings').querySelector('[data-add="deny"]'));
for (const r of $$('#modal .row')) r.remove();
click($('settings').querySelector('[data-add="deny"]'));
await until('contacts for exception', () => $$('#modal .row').length === 2);
click($$('#modal .row').find((r) => r.textContent.includes('Grace')));
click($('modal').querySelector('[data-x="ok"]'));
await until('exception saved', () => $('settings').querySelector('[data-rm="deny:u42"]'));
await until('hide read time switch', () => $('gp-read') && !$('gp-read').disabled);
$('gp-read').checked = true; $('gp-read').dispatchEvent(new w.Event('change'));
await until('read time hidden', () => world.globalPrivacy?.hide_read_marks === true && !$('gp-read').disabled);
check('Last seen has a switch to hide read time, and other settings go back unchanged', world.globalPrivacy.display_gifts_button === true && !world.globalPrivacy.keep_archived_unmuted);
T.app.archiveSettings();
await until('archive settings', () => $('gp-unmuted') && !$('gp-unmuted').disabled && !$('gp-folders').disabled && !$('gp-archive2').disabled);
$('gp-unmuted').checked = true; $('gp-unmuted').dispatchEvent(new w.Event('change'));
await until('keep unmuted saved', () => world.globalPrivacy.keep_archived_unmuted === true && !$('gp-unmuted').disabled);
$('gp-archive2').checked = true; $('gp-archive2').dispatchEvent(new w.Event('change'));
await until('archive and mute saved', () => world.globalPrivacy.archive_and_mute_new_noncontact_peers === true && !$('gp-archive2').disabled);
check('archive settings: keep unmuted chats archived, archive and mute new chats from unknown users', world.globalPrivacy.hide_read_marks === true && !world.globalPrivacy.keep_archived_folders);
click($('modal').querySelector('[data-x="ok"]'));
check('last seen: my contacts, never Grace', world.privacy.get('inputPrivacyKeyStatusTimestamp').map((r) => r._).join() === 'privacyValueDisallowUsers,privacyValueAllowContacts');
click($('settings').querySelector('[data-back="privacy"]'));
await until('summary', () => $('settings').querySelector('[data-pv="1"]')?.textContent === 'Мои контакты (−1)');
check('privacy summary shows the exception', true);
click($('settings').querySelector('[data-go="blocked"]'));
await until('blocked page', () => $('bl-add') && !$('bl-list').textContent.includes('Загрузка'));
for (const r of $$('#modal .row')) r.remove();
click($('bl-add'));
await until('contacts to block', () => $$('#modal .row').length === 2);
click($$('#modal .row').find((r) => r.textContent.includes('Linus')));
await until('blocked list', () => $('settings').querySelector('[data-unblock="u43"]'));
check('block a user from settings', world.blockedSet.has(43n));
click($('settings').querySelector('[data-unblock="u43"]'));
await until('unblocked', () => !world.blockedSet.has(43n) && !$('settings').querySelector('[data-unblock]') && $('bl-add'));
check('unblock a user', true);
// auto-delete in a private chat: the info panel sets it, the chat shows the service message
click(row('Grace'));
await until('grace for ttl', () => T.app.st.open === 'u42');
T.app.showInfo();
await until('ttl item', () => $('ttl-btn') && $('ttl-v').textContent === 'Выкл');
click($('ttl-btn'));
await until('ttl options', () => $$('#modal input[name="pick-opt"]').length === 4);
$$('#modal input[name="pick-opt"]')[1].checked = true; click($('modal').querySelector('[data-x="ok"]'));
await until('ttl set', () => world.ttl.u42 === 86400 && $('ttl-v').textContent === '1 день' && $$('#msgs .service').some((x) => x.textContent.includes('установил(а) автоудаление сообщений: 1 день')));
check('turn on auto-delete for a chat', true);
click($('ttl-btn'));
await until('ttl options 2', () => $$('#modal input[name="pick-opt"]').length === 4);
$$('#modal input[name="pick-opt"]')[0].checked = true; click($('modal').querySelector('[data-x="ok"]'));
await until('ttl off', () => world.ttl.u42 === 0 && $('ttl-v').textContent === 'Выкл');
check('turn auto-delete off again', $$('#msgs .service').some((x) => x.textContent.includes('отключил(а) автоудаление')));
$('info').hidden = true;
// slow mode in a supergroup I run
world.channels.get(200n).creator = true; T.app.st.peers.get('h200').admin = true;
await T.app.openChat('h200');
T.app.showInfo();
await until('slow item', () => $('slow-btn'));
click($('slow-btn'));
await until('slow options', () => $$('#modal input[name="pick-opt"]').length === 7);
$$('#modal input[name="pick-opt"]')[2].checked = true; click($('modal').querySelector('[data-x="ok"]'));
await until('slow set', () => world.channels.get(200n).slowmode === 30 && $('slow-v').textContent === '30 сек');
check('slow mode for a supergroup', true);
$('info').hidden = true;

// attach menu: a quiz, a location and a contact card in Saved Messages
$('settings').hidden = true; $('modal').hidden = true;
await T.app.openChat('u1000');
click($('attach-btn'));
check('attach menu offers media, file, poll, location and contact', !$('attach-menu').hidden && $$('#attach-menu [data-att]').map((b) => b.dataset.att).join() === 'media,file,poll,geo,contact');
click($('attach-menu').querySelector('[data-att="poll"]'));
await until('poll sheet', () => $('poll-q'));
$('poll-q').value = 'Сколько будет 2+2?';
const pollInputs = $$('#poll-opts [type=text]'); pollInputs[0].value = '3'; pollInputs[1].value = '4';
$('poll-quiz').checked = true; $('poll-quiz').dispatchEvent(new w.Event('change'));
$$('#poll-opts [type=radio]')[1].checked = true;
click($('modal').querySelector('[data-x="ok"]'));
await until('quiz sent', () => world.dialogs.get('u1000').msgs.at(-1).poll?.quiz && $$('#msgs .poll').some((x) => x.textContent.includes('Сколько будет 2+2?')));
check('create a quiz from the attach menu', world.dialogs.get('u1000').msgs.at(-1).poll.correct === 1 && world.dialogs.get('u1000').msgs.at(-1).poll.answers.join() === '3,4');
// a poll with public votes: vote, see who voted, then close it
click($('attach-btn')); click($('attach-menu').querySelector('[data-att="poll"]'));
await until('poll sheet 2', () => $('poll-q'));
$('poll-q').value = 'Куда идём?';
const pollInputs2 = $$('#poll-opts [type=text]'); pollInputs2[0].value = 'В кино'; pollInputs2[1].value = 'В парк';
$('poll-anon').checked = false; $('poll-anon').dispatchEvent(new w.Event('change'));
click($('modal').querySelector('[data-x="ok"]'));
await until('public poll sent', () => world.dialogs.get('u1000').msgs.at(-1).poll?.public && $$('#msgs .poll').some((x) => x.textContent.includes('Куда идём?')));
const pubPoll = () => $$('#msgs .poll').find((x) => x.textContent.includes('Куда идём?'));
click([...pubPoll().querySelectorAll('.opt')].find((b) => b.textContent === 'В парк'));
await until('public voted', () => pubPoll()?.querySelector('.voters'));
click(pubPoll().querySelector('.voters'));
await until('voters sheet', () => $$('#modal [data-answer] .row').length === 1);
check('a public poll shows who chose each answer', $('modal').querySelector('[data-answer="31"] [data-k="u1000"]') && !$('modal').querySelector('[data-answer="30"] .row'));
click($('modal').querySelector('[data-x="ok"]'));
const pubId = Number(pubPoll().dataset.id);
$('msgs').querySelector(`.msg[data-id="${pubId}"]`).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }));
check('my open poll can be stopped from the menu', $('ctx').querySelector('[data-a="stopPoll"]'));
click($('ctx').querySelector('[data-a="stopPoll"]'));
await until('stop poll sheet', () => !$('modal').hidden && $('modal').querySelector('[data-x="ok"].danger'));
click($('modal').querySelector('[data-x="ok"]'));
await until('poll closed', () => world.dialogs.get('u1000').msgs.find((m) => m.id === pubId).poll.closed && pubPoll()?.textContent.includes('Итоги'));
check('a stopped poll shows its final results, with no retract', !pubPoll().querySelector('.retract'));
for (const nav of [w.navigator, globalThis.navigator]) Object.defineProperty(nav, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 48.4647, longitude: 35.0462 } }) } });
click($('attach-btn')); click($('attach-menu').querySelector('[data-att="geo"]'));
await until('location sheet', () => !$('modal').hidden && $('modal').textContent.includes('48.46470'));
click($('modal').querySelector('[data-x="ok"]'));
await until('location sent', () => $$('#msgs .geo').length === 1);
check('share my location: a map card that opens OpenStreetMap', $('msgs').querySelector('.geo').getAttribute('href').startsWith('https://www.openstreetmap.org/?mlat=48.4647&mlon=35.0462'));
world.users.get(43n).phone = '15550143';
click($('attach-btn')); click($('attach-menu').querySelector('[data-att="contact"]'));
await until('contact picker', () => $$('#modal .row').some((r) => r.textContent.includes('Linus')));
click($$('#modal .row').find((r) => r.textContent.includes('Linus')));
await until('contact sent', () => $$('#msgs .contact-card').length === 1);
check('share a contact: a card with name and phone', $('msgs').querySelector('.contact-card').textContent.includes('Linus') && $('msgs').querySelector('.contact-card').textContent.includes('15550143'));
click($('msgs').querySelector('.contact-card [data-open]'));
await until('contact opens chat', () => T.app.st.open === 'u43');
check('the contact card opens a chat with them', true);

// sticker sets: a sticker in a chat opens its set, which can be added; Settings > Stickers lists and finds sets
$('settings').hidden = true; $('modal').hidden = true;
await T.app.openChat('u43');
await until('linus sticker', () => $('msgs').querySelector('.sticker-box[data-id="20"]'));
click($('msgs').querySelector('.sticker-box[data-id="20"]'));
await until('set preview', () => !$('modal').hidden && $('modal').querySelector('h3').textContent === 'Собачки' && $$('#modal .set-grid button').length === 2);
check('a sticker opens its set with an Add button', $('modal').querySelector('[data-x="toggle"]').textContent === 'Добавить 2 стикера');
click($('modal').querySelector('[data-x="toggle"]'));
await until('set added', () => world.stickerPacks[1].installed);
await T.app.showSettings('stickers');
await until('my sets', () => $$('#sets [data-rm-set]').length === 2);
check('Settings > Stickers lists my sets', $('sets').textContent.includes('Котики') && $('sets').textContent.includes('Собачки'));
click($('sets').querySelector('[data-rm-set="9101"]'));
await until('set removed', () => !world.stickerPacks[1].installed && $$('#sets [data-rm-set]').length === 1);
check('remove a set from Settings', true);
$('set-q').value = 'соб'; $('set-q').dispatchEvent(new w.Event('input'));
await until('found sets', () => $('set-found').querySelector('[data-add-set="9101"]'));
check('find a set by name with an Add button', true);
$('settings').hidden = true;
// send without sound, and without the link preview after closing it
await T.app.openChat('u43');
$('text').value = 'смотри https://example.org/page'; $('text').dispatchEvent(new w.Event('input'));
check('a link in the field shows the preview bar', !$('link-bar').hidden && $('link-bar').textContent.includes('https://example.org/page'));
click($('link-bar').querySelector('.close'));
check('the preview bar can be closed', $('link-bar').hidden);
$('send').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
check('the send button menu has Send without sound', !$('ctx').hidden && $('ctx').querySelector('[data-a="silent"]').textContent.includes('Отправить без звука'));
click($('ctx').querySelector('[data-a="silent"]'));
await until('silent sent', () => world.dialogs.get('u43').msgs.at(-1).text === 'смотри https://example.org/page');
check('sent without sound and without a preview', world.dialogs.get('u43').msgs.at(-1).silent === true && world.dialogs.get('u43').msgs.at(-1).noWebpage === true && $('link-bar').hidden);
$('text').value = 'обычное'; $('text').dispatchEvent(new w.Event('input')); click($('send'));
await until('plain sent', () => world.dialogs.get('u43').msgs.at(-1).text === 'обычное');
check('a plain send has no flags', !world.dialogs.get('u43').msgs.at(-1).silent);
// one emoji alone in the field: stickers for it above the field
await T.app.openChat('u43');
const sentBefore = world.dialogs.get('u43').msgs.length;
$('text').value = '😺'; $('text').dispatchEvent(new w.Event('input'));
await until('sticker suggestions', () => !$('sticker-suggest').hidden && $$('#sticker-suggest button').length === 1);
check('one emoji typed alone shows stickers for it', world.stickerAsks === 1);
click($$('#sticker-suggest button')[0]);
await until('suggested sticker sent', () => world.dialogs.get('u43').msgs.length === sentBefore + 1 && world.dialogs.get('u43').msgs.at(-1).media);
check('a tap sends the sticker and clears the field', $('text').value === '' && $('sticker-suggest').hidden);
$('text').value = 'привет 😺'; $('text').dispatchEvent(new w.Event('input'));
await new Promise((ok) => setTimeout(ok, 100));
check('text with an emoji shows no stickers', $('sticker-suggest').hidden && world.stickerAsks === 1);
await T.app.showSettings('stickers');
$('p-suggest').checked = false; $('p-suggest').dispatchEvent(new w.Event('change'));
$('settings').hidden = true;
$('text').value = '😺'; $('text').dispatchEvent(new w.Event('input'));
await new Promise((ok) => setTimeout(ok, 100));
check('the suggestions can be turned off in Settings > Stickers', $('sticker-suggest').hidden && T.app.prefs.suggestStickers === false);
T.app.prefs.suggestStickers = true; $('text').value = ''; $('text').dispatchEvent(new w.Event('input'));

// a forum supergroup: topics first, then a topic's own messages
click(row('Blood Dev'));
await until('topics', () => $$('#msgs .row.topic').length === 3);
check('a forum opens on its topics, newest activity first', $$('#msgs .row.topic .name').map((x) => x.textContent).join() === 'General,Дизайн,Ядро' && $('sub').textContent === '3 темы' && $('composer').hidden);
click($$('#msgs .row.topic').find((r) => r.textContent.includes('Ядро')));
await until('topic open', () => $('title').textContent === 'Ядро' && bubbles().some((b) => b.textContent.includes('Ура')));
check('a topic shows only its messages, with the group under its name', !bubbles().some((b) => b.textContent.includes('Всем привет') || b.textContent.includes('Новые иконки')) && $('sub').textContent === 'Blood Dev' && !$('topic-back').hidden);
await typeAndSend('пишу в тему');
await until('sent to topic', () => world.dialogs.get('h400').msgs.at(-1).text === 'пишу в тему');
check('a message sent in a topic lands in that topic', world.dialogs.get('h400').msgs.at(-1).topic === 2);
click($('topic-back'));
await until('topics again', () => $$('#msgs .row.topic').length === 3 && $('topic-back').hidden);
check('the back button returns to the topics', $$('#msgs .row.topic')[0].textContent.includes('Ядро'));
world.channels.get(400n).creator = true; T.app.st.peers.get('h400').admin = true;
await T.app.openChat('h400');
await until('new topic button', () => $('topic-new'));
click($('topic-new'));
await until('topic sheet', () => $('topic-title'));
$('topic-title').value = 'Релизы'; click($('modal').querySelector('[data-x="ok"]'));
await until('topic created', () => $('title').textContent === 'Релизы');
check('create a topic and open it', world.dialogs.get('h400').msgs.at(-1).service?.title === 'Релизы');
// managing topics from their right-click menu
const topicRow = (name) => $$('#msgs .row.topic').find((r) => r.querySelector('.name').textContent.startsWith(name));
const topicMenuOn = async (name) => { await T.app.openChat('h400'); await until('topics ' + name, () => topicRow(name)); topicRow(name).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 20, clientY: 20 })); await until('topic menu', () => !$('ctx').hidden); };
await topicMenuOn('Релизы');
check('the topic menu has rename, pin, close and delete', $$('#ctx [data-a]').map((b) => b.dataset.a).join() === 'rename,pin,close,delete');
click($('ctx').querySelector('[data-a="rename"]'));
await until('rename sheet', () => $('topic-title') && $('topic-title').value === 'Релизы');
$('topic-title').value = 'Выпуски'; click($('modal').querySelector('[data-x="ok"]'));
await until('renamed', () => topicRow('Выпуски'));
check('rename a topic, with a service line in it', world.topicState.get(world.dialogs.get('h400').msgs.find((m) => m.service?.title === 'Релизы').id).title === 'Выпуски' && world.dialogs.get('h400').msgs.at(-1).service?._ === 'messageActionTopicEdit');
await topicMenuOn('Дизайн');
click($('ctx').querySelector('[data-a="pin"]'));
await until('pinned topic', () => $$('#msgs .row.topic')[0]?.querySelector('.name').textContent.includes('Дизайн') && $$('#msgs .row.topic')[0].classList.contains('pinned'));
check('a pinned topic goes to the top', true);
await topicMenuOn('Ядро');
click($('ctx').querySelector('[data-a="close"]'));
await until('closed topic', () => topicRow('Ядро')?.textContent.includes('🔒'));
check('close a topic', world.topicState.get(2).closed === true);
T.app.st.peers.get('h400').admin = false;
await T.app.openChat('h400', { topic: 2 });
await until('closed topic open', () => $('title').textContent === 'Ядро');
check('a closed topic is read-only for members', $('composer').hidden && $('mute-btn').textContent === 'Тема закрыта' && $('mute-btn').disabled);
T.app.st.peers.get('h400').admin = true;
const relId = [...world.topicState.keys()].find((id) => world.topicState.get(id).title === 'Выпуски');
await topicMenuOn('Выпуски');
click($('ctx').querySelector('[data-a="delete"]'));
await until('delete topic sheet', () => !$('modal').hidden && $('modal').textContent.includes('Выпуски'));
click($('modal').querySelector('[data-x="ok"]'));
await until('topic deleted', () => !topicRow('Выпуски') && $$('#msgs .row.topic').length === 3);
check('delete a topic with its messages, in as many rounds as the server asks', world.topicDeletes === 2 && !world.dialogs.get('h400').msgs.some((m) => m.id === relId || m.topic === relId));
await topicMenuOn('General');
check('the General topic cannot be deleted', !$('ctx').querySelector('[data-a="delete"]'));
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

// Data and storage: with photo download off in private chats, photos wait for a tap
await T.app.showSettings('data');
const photoSw = $('settings').querySelector('[data-auto="u:photo"]');
check('Data and storage has download switches for each kind of chat', $$('#settings [data-auto]').length === 6 && photoSw.checked);
photoSw.checked = false; photoSw.dispatchEvent(new w.Event('change'));
check('the switch is saved', T.app.prefs.auto.u.photo === false && T.app.prefs.auto.g.photo === true);
$('settings').hidden = true;
for (const m of T.app.st.msgs.get('u43').byId.values()) if (m.media) delete m.media._url;
await T.app.openChat('u43');
await until('download buttons', () => $$('#msgs .photo .dl-btn').length >= 1);
check('photos in a private chat wait for a tap', !$('msgs').querySelector('.photo img'));
click($('msgs').querySelector('.photo .dl-btn'));
await until('photo loaded on tap', () => $('msgs').querySelector('.photo img'));
check('a tap downloads the photo', true);
T.app.prefs.auto.u.photo = true;
await T.app.showSettings('devices');
await until('devices page', () => $('sess') && $('sess').textContent.includes('blood-telegram'));
check('Devices lists the sessions', true);
$('settings').hidden = true;

// the @ button: an unread mention stays after the chat is read, until I go to it
await T.app.openChat('c9');
await until('team open with @', () => !$('jump-at').hidden);
check('a read chat keeps its unread mention, with an @ button', row('Team').querySelector('.badge.at') && !row('Team').querySelector('.badge:not(.at)'));
click($('jump-at'));
await until('mention seen', () => !world.findMsg('c9', 12).mention && $('jump-at').hidden);
check('the @ button goes to the mention and clears it', !row('Team').querySelector('.badge.at') && $('msgs').querySelector('[data-id="12"]'));

// t.me links open inside the app: a public channel I'm not in shows with a Join button
await T.app.openChat('u42');
await until('grace for link', () => T.app.st.open === 'u42');
world.dialogs.get('u42').msgs.push({ id: world.newId('u42'), from: 'u42', text: 'читай https://t.me/bloodweekly/2', entities: [{ _: 'messageEntityUrl', offset: 6, length: 26 }], date: world.now() });
T.app.st.msgs.get('u42').loaded = false; await T.app.openChat('u42');
await until('link bubble', () => $$('#msgs a[href^="https://t.me/bloodweekly"]').length === 1);
click($('msgs').querySelector('a[href^="https://t.me/bloodweekly"]'));
await until('weekly open', () => $('title').textContent === 'Blood Weekly' && bubbles().some((b) => b.textContent.includes('Выпуск 2')));
check('a t.me link opens the channel at the post, inside the app', $('composer').hidden && !$('readonly').hidden && $('mute-btn').textContent === 'Подписаться');
click($('mute-btn'));
await until('joined', () => !world.channels.get(500n).left && row('Blood Weekly'));
check('Join adds the channel to my chats', $('mute-btn').textContent !== 'Подписаться');

// formatting: select text in the composer, then a button or Ctrl+B wraps it; the message goes with entities
await T.app.openChat('u42');
await until('grace fmt', () => T.app.st.open === 'u42');
$('text').value = 'сделай важно и ссылку'; $('text').focus(); $('text').setSelectionRange(7, 12); $('text').dispatchEvent(new w.Event('select'));
await until('fmt bar', () => !$('fmt-bar').hidden);
click($('fmt-bar').querySelector('[data-fmt="bold"]'));
check('the bold button wraps the selection', $('text').value === 'сделай **важно** и ссылку');
$('text').setSelectionRange(19, 25);
$('text').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
await until('link sheet', () => $('link-url'));
$('link-url').value = 'blood.example'; click($('modal').querySelector('[data-x="ok"]'));
check('Ctrl+K makes the selection a link', $('text').value === 'сделай **важно** и [ссылку](https://blood.example)');
await typeAndSend($('text').value);
await until('formatted sent', () => world.dialogs.get('u42').msgs.at(-1).text === 'сделай важно и ссылку');
const fmtEnts = world.dialogs.get('u42').msgs.at(-1).entities || [];
check('the message goes with bold and link entities', fmtEnts.some((e) => e._ === 'messageEntityBold' && e.offset === 7 && e.length === 5) && fmtEnts.some((e) => e._ === 'messageEntityTextUrl' && e.url === 'https://blood.example'));

// the ❤ button: new reactions to my messages, as in Telegram
const myOut = world.dialogs.get('u42').msgs.filter((m) => m.out && !m.service).at(-1);
myOut.reactions = { '❤': 1 }; myOut.newReaction = true;
T.app.st.dialogs.get('u42').reactions_unread = 1;
await T.app.openChat('u42');
await until('react button', () => !$('jump-react').hidden && row('Grace').querySelector('.badge.react'));
check('a chat with new reactions shows a ❤ badge and button', true);
click($('jump-react'));
await until('reactions seen', () => !myOut.newReaction && $('jump-react').hidden && !row('Grace').querySelector('.badge.react'));
check('the ❤ button goes to the message and marks reactions seen', $('msgs').querySelector(`[data-id="${myOut.id}"]`));

// search in a group by member
await T.app.openChat('c9');
await until('team for search', () => T.app.st.open === 'c9' && bubbles().length > 0);
click($('chat-search-btn'));
check('a group\'s search offers to pick a member', !$('chat-search').hidden && !$('chat-search-from').hidden);
click($('chat-search-from'));
await until('member picker', () => $$('#modal .row').some((r) => r.textContent.includes('Linus')));
click($$('#modal .row').find((r) => r.textContent.includes('Linus')));
await until('from results', () => !$('chat-search-who').hidden && /\d+ \/ \d+/.test($('chat-search-n').textContent));
check('the search shows that member\'s messages', $('chat-search-who').textContent.includes('Linus'));
click($('chat-search').querySelector('.close'));
check('closing the search drops the member', !T.app.st.searchFrom && $('chat-search-who').hidden);

// reply privately: a group message answered in a private chat with its author
await T.app.openChat('c9');
await until('team for private reply', () => $('msgs').querySelector('[data-id="12"]'));
T.app.showCtx(12, 10, 10);
check('the menu of someone else\'s group message offers Reply privately', $('ctx').querySelector('[data-a="replyPrivately"]'));
click($('ctx').querySelector('[data-a="replyPrivately"]'));
await until('private chat with the reply bar', () => T.app.st.open === 'u42' && !$('bar').hidden && $('bar').textContent.includes('Team'));
await typeAndSend('лично отвечаю');
await until('private reply sent', () => world.dialogs.get('u42').msgs.at(-1).text === 'лично отвечаю');
check('the private reply quotes the group message', world.dialogs.get('u42').msgs.at(-1).reply === 12 && world.dialogs.get('u42').msgs.at(-1).replyPeer === 'c9');
await until('quote shows the group', () => bubbles().at(-1).querySelector('.quote')?.textContent.includes('Team'));
check('the bubble shows where the quoted message is', true);

// save a GIF from a message to my GIFs
world.savedGifIds = [];
await T.app.openChat('u43');
await until('linus gif', () => $('msgs').querySelector('[data-id="21"]'));
T.app.showCtx(21, 10, 10);
check('a GIF message offers Save GIF', $('ctx').querySelector('[data-a="saveGif"]'));
click($('ctx').querySelector('[data-a="saveGif"]'));
await until('gif saved', () => world.savedGifIds[0] === 4002n);
check('Save GIF adds it to my GIFs', true);

check('server errors read as plain words', T.app.friendly('FLOOD_WAIT_30') === 'Слишком много запросов, подождите 30 с' && T.app.friendly('FLOOD_WAIT_600') === 'Слишком много запросов, подождите 10 мин' && T.app.friendly('400: CHAT_WRITE_FORBIDDEN') === 'Вы не можете писать в этот чат');

// keyboard shortcuts
const key = (k, o = {}, target = w.document.body) => target.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
$('settings').hidden = true;
click(row('Grace'));
await until('grace for keys', () => T.app.st.open === 'u42');
const order = $$('#chats .row[data-k]').map((r) => r.dataset.k).filter((k) => k !== 'archive');
key('ArrowDown', { altKey: true });
await until('alt down', () => T.app.st.open === order[order.indexOf('u42') + 1]);
key('ArrowUp', { altKey: true });
await until('alt up', () => T.app.st.open === 'u42');
check('Alt+Up and Alt+Down move between chats', true);
key('ArrowUp', { ctrlKey: true });
await until('ctrl up', () => T.app.st.reply && !$('bar').hidden);
check('Ctrl+Up replies to the newest message', T.app.st.reply === Math.max(...[...T.app.st.msgs.get('u42').byId.values()].filter((m) => !m.service).map((m) => m.id)));
key('Escape');
check('Esc drops the reply first', !T.app.st.reply && T.app.st.open === 'u42');
key('Escape');
check('a second Esc closes the chat', !T.app.st.open);
key('f', { ctrlKey: true });
check('Ctrl+F goes to the search box', w.document.activeElement === $('search'));
click(row('Grace'));
await until('grace keys 2', () => T.app.st.open === 'u42');
$('text').blur(); key('п');
check('typing outside a field goes to the composer', w.document.activeElement === $('text'));
// notifications for all groups: Team has no setting of its own, so it follows the default
await T.app.showSettings('notifications');
const grpSw = $('settings').querySelector('[data-scope="1"]');
check('three kinds of chats in notification settings', $('settings').querySelectorAll('[data-scope]').length === 3 && grpSw.checked);
grpSw.checked = false; grpSw.dispatchEvent(new w.Event('change'));
await until('groups muted', () => world.scopes.inputNotifyChats?.mute_until === 2147483647 && T.app.st.dialogs.get('c9').muted);
check('turning off group notifications mutes groups without their own setting', !T.app.st.dialogs.get('u43').muted);
grpSw.checked = true; grpSw.dispatchEvent(new w.Event('change'));
await until('groups unmuted', () => world.scopes.inputNotifyChats?.mute_until === 0 && !T.app.st.dialogs.get('c9').muted);
const prevSw = $('settings').querySelector('[data-scope-prev="0"]');
prevSw.checked = false; prevSw.dispatchEvent(new w.Event('change'));
await until('private previews off', () => world.scopes.inputNotifyUsers?.show_previews === false && T.app.st.scopes[0].previews === false);
check('message previews for private chats can be turned off', T.app.st.scopes[0].previews === false);
T.usernameDelay = 0;
await T.app.showSettings('username');
$('un').value = 'grace_h'; $('un').dispatchEvent(new w.Event('input'));
await until('taken', () => $('un-s').textContent === 'Это имя уже занято');
$('un').value = 'ada_blood'; $('un').dispatchEvent(new w.Event('input'));
await until('free', () => $('un-s').textContent === '@ada_blood свободно');
check('username check while typing', true);
click($('un-save'));
await until('username saved', () => world.users.get(1000n).username === 'ada_blood' && $('settings').querySelector('[data-go="username"]')?.textContent.includes('@ada_blood'));
check('username changed', true);
$('settings').hidden = true;

// group admin from the info panel: rename, invite link, remove and add a member
click(row('Team'));
await until('team open', () => $('title').textContent === 'Team');
T.app.showInfo();
await until('admin tools', () => $('adm-edit') && $$('#info [data-kick]').length === 2);
check('admin tools and remove buttons in my group', !$$('#info [data-kick]').some((b) => b.dataset.kick === T.app.st.me));
click($('adm-edit'));
await until('edit sheet', () => $('ec-title'));
$('ec-title').value = 'Team Blood';
click($('modal').querySelector('[data-x="ok"]'));
await until('renamed', () => $('title').textContent === 'Team Blood' && row('Team Blood'));
check('rename the group', world.chats.get(9n).title === 'Team Blood');
await until('info again', () => $('adm-link'));
click($('adm-link'));
await until('link', () => $('adm-link-v')?.textContent === 'https://t.me/+fakec9');
check('invite link shown', true);
click($('info').querySelector('[data-kick="u43"]'));
await until('kick sheet', () => !$('modal').hidden && $('modal').textContent.includes('Linus'));
click($('modal').querySelector('[data-x="ok"]'));
await until('kicked', () => !world.chats.get(9n).users.includes(43n) && $('adm-add') && !$('info').querySelector('[data-kick="u43"]'));
check('remove a member', true);
for (const r of $$('#modal .row')) r.remove();
click($('adm-add'));
await until('pick to add', () => $$('#modal .row').length === 2);
click($$('#modal .row').find((r) => r.textContent.includes('Linus')));
click($('modal').querySelector('[data-x="ok"]'));
await until('added', () => world.chats.get(9n).users.includes(43n) && $('info').querySelector('[data-kick="u43"]'));
check('add a member', true);
$('info').hidden = true;

// make Grace an admin of Team, then take it back
T.app.showInfo();
await until('owner label', () => $('info').querySelector('[data-k="u1000"] .role')?.textContent.includes('владелец') && $('info').querySelector('[data-adm="u42"]'));
click($('info').querySelector('[data-adm="u42"]'));
await until('grace admin', () => world.chats.get(9n).admins?.has(42n) && $('info').querySelector('[data-k="u42"] .role')?.textContent.includes('админ'));
check('make a member an admin', true);
click($('info').querySelector('[data-adm="u42"]'));
await until('grace not admin', () => !world.chats.get(9n).admins.has(42n) && !$('info').querySelector('[data-k="u42"] .role')?.textContent.includes('админ') && $('info').querySelector('[data-adm="u42"]'));
check('dismiss an admin', true);
$('info').hidden = true;
// in a supergroup the owner picks each admin right and a title
world.channels.get(400n).creator = true;
await T.app.openChat('h400', { topic: 1 }); T.app.st.peers.get('h400').admin = true; T.app.showInfo();
await until('supergroup members', () => $('info').querySelector('[data-adm="u43"]'));
click($('info').querySelector('[data-adm="u43"]'));
await until('admin rights sheet', () => !$('modal').hidden && $$('#modal [data-right]').length);
const rightsShown = $$('#modal [data-right]').map((b) => b.dataset.right);
check('the rights sheet lists a supergroup\'s rights, adding admins and anonymity off for a new admin', rightsShown.join() === 'changeInfo,deleteMsgs,banUsers,inviteUsers,pinMsgs,manageTopics,manageCalls,anonymous,addAdmins'
  && !$('modal').querySelector('[data-right="addAdmins"]').checked && !$('modal').querySelector('[data-right="anonymous"]').checked && $('modal').querySelector('[data-right="banUsers"]').checked);
$('modal').querySelector('[data-right="pinMsgs"]').checked = false; $('adm-rank').value = 'Модератор';
click($('modal').querySelector('[data-x="ok"]'));
await until('rights saved', () => world.channels.get(400n).admins?.has(43n) && world.lastRank === 'Модератор');
check('the picked rights and title are sent', world.lastRights.manage_topics === true && world.lastRights.ban_users === true && !world.lastRights.pin_messages && !world.lastRights.add_admins && world.lastRights.delete_messages === true);
await until('linus admin again', () => $('info').querySelector('[data-k="u43"] .role')?.textContent.includes('Модератор') && $('info').querySelector('[data-adm="u43"]'));
click($('info').querySelector('[data-adm="u43"]'));
await until('rights sheet again', () => !$('modal').hidden && $('adm-rank'));
check('an admin\'s rights and title read back from the server', $('adm-rank').value === 'Модератор' && !$('modal').querySelector('[data-right="pinMsgs"]').checked && $('modal').querySelector('[data-right="banUsers"]').checked);
click($('modal').querySelector('[data-x="dismiss"]'));
await until('dismissed', () => !world.channels.get(400n).admins.has(43n));
check('dismiss from the rights sheet', true);
$('info').hidden = true;
// a group's permissions: what every member may do
await T.app.openChat('c9'); T.app.showInfo();
await until('permissions row', () => $('adm-perm'));
check('the admin section has Permissions with a count', $('adm-perm').textContent.includes('8/8'));
click($('adm-perm'));
await until('permissions sheet', () => !$('modal').hidden && $$('#modal [data-perm]').length === 8);
const permBox = (r) => $('modal').querySelector(`[data-perm="${r}"]`);
check('all permissions start on', $$('#modal [data-perm]').every((b) => b.checked));
permBox('text').checked = false; permBox('text').dispatchEvent(new w.Event('change'));
check('turning off messages turns off media, stickers, links and polls', !permBox('media').checked && !permBox('polls').checked && permBox('pin').checked);
permBox('pin').checked = false;
click($('modal').querySelector('[data-x="ok"]'));
await until('permissions saved', () => world.chats.get(9n).banned?.send_plain === true);
check('the permissions are sent', world.chats.get(9n).banned.send_media === true && world.chats.get(9n).banned.send_stickers === true && world.chats.get(9n).banned.pin_messages === true && !world.chats.get(9n).banned.invite_users);
await until('permissions count', () => $('adm-perm')?.textContent.includes('2/8'));
$('info').hidden = true;
T.app.st.peers.get('c9').admin = false;
await T.app.openChat('c9');
check('members can\'t write when messages are off', $('composer').hidden && $('mute-btn').textContent === 'Отправка сообщений ограничена' && $('mute-btn').disabled);
T.app.st.peers.get('c9').admin = true;
await T.app.openChat('c9'); T.app.showInfo();
await until('permissions row again', () => $('adm-perm'));
click($('adm-perm'));
await until('permissions sheet again', () => !$('modal').hidden && $$('#modal [data-perm]').length === 8);
for (const b of $$('#modal [data-perm]')) b.checked = true;
click($('modal').querySelector('[data-x="ok"]'));
await until('permissions back on', () => world.chats.get(9n).banned && !world.chats.get(9n).banned.send_plain && !world.chats.get(9n).banned.pin_messages);
check('turn the permissions back on', true);
$('info').hidden = true;
// restrict saving content: no forward, copy or saving in that chat
await T.app.openChat('c9'); T.app.showInfo();
await until('chat toggles', () => $('tg-nofwd') && !$('tg-history'));
$('tg-nofwd').checked = true; $('tg-nofwd').dispatchEvent(new w.Event('change'));
await until('saving restricted', () => world.chats.get(9n).noforwards === true && !$('tg-nofwd').disabled);
$('info').hidden = true;
await until('c9 bubbles', () => bubbles().some((b) => b.querySelector('.text')));
bubbles().find((b) => b.querySelector('.text')).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }));
const protActs = $$('#ctx [data-a]').map((b) => b.dataset.a);
check('a chat with saving restricted has no forward or copy', !protActs.includes('forward') && !protActs.includes('copy') && protActs.includes('reply'));
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
T.app.showInfo();
await until('chat toggles again', () => $('tg-nofwd')?.checked);
$('tg-nofwd').checked = false; $('tg-nofwd').dispatchEvent(new w.Event('change'));
await until('saving allowed', () => world.chats.get(9n).noforwards === false && !$('tg-nofwd').disabled);
check('turn saving back on', !T.app.st.peers.get('c9').noforwards);
$('info').hidden = true;
// which reactions a group allows, and the message menu following it
T.app.showInfo();
await until('reactions row', () => $('adm-react')?.textContent.includes('Все реакции'));
click($('adm-react'));
await until('reactions sheet', () => !$('modal').hidden && $$('#modal [data-re]').length > 3);
check('the reactions sheet starts on all, with the list hidden', $('modal').querySelector('[name="rmode"][value="0"]').checked && $('react-pick').hidden);
const some = $('modal').querySelector('[name="rmode"][value="1"]'); some.checked = true; some.dispatchEvent(new w.Event('change'));
for (const b of $$('#modal [data-re]')) b.checked = b.dataset.re === '👍' || b.dataset.re === '🔥';
click($('modal').querySelector('[data-x="ok"]'));
await until('reactions saved', () => world.chats.get(9n).reactions?._ === 'chatReactionsSome');
check('only some reactions are allowed', world.chats.get(9n).reactions.reactions.map((r) => r.emoticon).join() === '👍,🔥');
await until('reactions summary', () => $('adm-react')?.textContent.includes('2 реакций разрешено'));
$('info').hidden = true;
bubbles().find((b) => b.querySelector('.text')).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }));
check('the message menu offers only the allowed reactions', $$('#ctx .react [data-e]').map((b) => b.dataset.e).join() === '👍,🔥' && !$('ctx').querySelector('[data-more]'));
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
T.app.showInfo();
await until('reactions row 2', () => $('adm-react'));
click($('adm-react'));
await until('reactions sheet 2', () => !$('modal').hidden && $('modal').querySelector('[name="rmode"][value="1"]').checked);
const none = $('modal').querySelector('[name="rmode"][value="2"]'); none.checked = true; none.dispatchEvent(new w.Event('change'));
click($('modal').querySelector('[data-x="ok"]'));
await until('no reactions', () => world.chats.get(9n).reactions?._ === 'chatReactionsNone' && T.app.st.reactCfg.c9.mode === 2 && $('adm-react')?.textContent.includes('Без реакций'));
$('info').hidden = true;
bubbles().find((b) => b.querySelector('.text')).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }));
check('with reactions off the menu has none', !$('ctx').querySelector('.react') && !$('ctx').hidden);
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
world.chats.get(9n).reactions = { _: 'chatReactionsAll' }; T.app.st.reactCfg.c9 = { mode: 0, list: [] };
// a supergroup: history for new members; a channel: signed posts
await T.app.openChat('h400', { topic: 1 }); T.app.st.peers.get('h400').admin = true; T.app.showInfo();
await until('history switch', () => $('tg-history') && $('tg-history').checked && !$('tg-sign'));
$('tg-history').checked = false; $('tg-history').dispatchEvent(new w.Event('change'));
await until('history hidden', () => world.channels.get(400n).hiddenPrehistory === true && !$('tg-history').disabled);
check('hide the chat history from new members', true);
$('info').hidden = true;
// invite links: the main one, extra links with a name, a limit or approval, revoking and deleting
world.joinReqs = new Map([['h400', [{ user: 44n, date: Math.floor(Date.now() / 1000) - 600, about: 'Хочу помогать' }, { user: 42n, date: Math.floor(Date.now() / 1000) - 60 }]]]);
T.app.showInfo();
await until('links row', () => $('adm-links') && $('adm-reqs-n')?.textContent === '2');
check('the admin section has invite links and the number of join requests', true);
click($('adm-links'));
await until('links sheet', () => $('inv-new') && $('modal').querySelector('[data-link="https://t.me/+fakeh400"]'));
check('the main link shows how many joined through it', $('modal').querySelector('[data-link="https://t.me/+fakeh400"]').textContent.includes('3 вступили'));
click($('inv-new'));
await until('new link sheet', () => $('inv-title'));
$('inv-title').value = 'Для друзей'; $('inv-limit').value = '10';
click($('modal').querySelector('[data-x="ok"]'));
await until('link made', () => world.invites.get('h400').some((x) => x.title === 'Для друзей') && $$('#modal .inv').some((r) => r.textContent.includes('Для друзей')));
const friendsLink = world.invites.get('h400').find((x) => x.title === 'Для друзей');
check('a new link with a name and a limit, copied', friendsLink.usage_limit === 10 && T.app.st.lastCopied === friendsLink.link && $$('#modal .inv').find((r) => r.textContent.includes('Для друзей')).textContent.includes('осталось 10'));
click($('inv-new'));
await until('new link sheet 2', () => $('inv-approve'));
$('inv-approve').checked = true; $('inv-approve').dispatchEvent(new w.Event('change')); $('inv-exp').value = '86400';
check('a link with approval has no usage limit', $('inv-limit-l').hidden);
click($('modal').querySelector('[data-x="ok"]'));
await until('approval link made', () => world.invites.get('h400').some((x) => x.request_needed));
const apLink = world.invites.get('h400').find((x) => x.request_needed);
check('a link that needs approval and expires in a day', !apLink.usage_limit && Math.abs(apLink.expire_date - (Math.floor(Date.now() / 1000) + 86400)) < 5);
await until('links sheet again', () => $$('#modal .inv').some((r) => r.textContent.includes('с одобрением')));
click($$('#modal .inv').find((r) => r.textContent.includes('Для друзей')).querySelector('[data-revoke]'));
await until('revoked', () => friendsLink.revoked && $$('#modal [data-del]').length === 1);
check('a revoked link moves to Revoked links', true);
click($('modal').querySelector('[data-del]'));
await until('deleted link', () => !world.invites.get('h400').includes(friendsLink) && !$('modal').querySelector('[data-del]'));
check('delete a revoked link', true);
click($('modal').querySelector('[data-link="https://t.me/+fakeh400"] [data-revoke]'));
await until('main replaced', () => $('modal').querySelector('[data-link="https://t.me/+fakeh400r"] [data-copy]'));
check('revoking the main link gives a new one', world.invites.get('h400')[0].link === 'https://t.me/+fakeh400r');
click($('modal').querySelector('[data-x="ok"]'));
// join requests: add one person, turn the other down
click($('adm-reqs'));
await until('requests sheet', () => $$('#modal [data-req]').length === 2);
check('join requests list each person with their note', $('modal').querySelector('[data-req="u44"]').textContent.includes('Хочу помогать') && $('modal').querySelector('[data-req="u44"] [data-ok]').textContent === 'В группу');
click($('modal').querySelector('[data-req="u44"] [data-ok]'));
await until('approved', () => world.channels.get(400n).users?.includes(44n) && $$('#modal [data-req]').length === 1);
click($('modal').querySelector('[data-req="u42"] [data-no]'));
await until('dismissed request', () => !world.joinReqs.get('h400').length && $('modal').textContent.includes('Заявок пока нет'));
check('approve and dismiss join requests', !world.channels.get(400n).users.includes(42n));
click($('modal').querySelector('[data-x="ok"]'));
// recent actions of admins, newest first, with a search
await until('log row', () => $('adm-log'));
click($('adm-log'));
await until('admin log', () => $$('#log-body [data-log]').length >= 5);
const logLines = $$('#log-body [data-log]').map((r) => r.textContent);
check('recent actions list what admins did, newest first', logLines[0].includes('скрыл(а) историю от новых участников') && logLines.some((x) => x.includes('Linus') && x.includes('вступил(а)'))
  && logLines.some((x) => x.includes('назначил(а) администратором Linus')) && logLines.some((x) => x.includes('создал(а) тему «Релизы»')) && logLines.some((x) => x.includes('удалил(а) сообщение «спам»')));
$('log-q').value = 'спам'; $('log-q').dispatchEvent(new w.Event('input'));
await until('log search', () => $$('#log-body [data-log]').length === 1);
check('search the recent actions', $('log-body').textContent.includes('спам'));
click($('modal').querySelector('[data-x="ok"]'));
// restrict one member, ban them, then let them back from Removed users
$('info').hidden = true; T.app.showInfo();
await until('restrict button', () => $('info').querySelector('[data-restrict="u44"]'));
check('members of a supergroup can be restricted, admins and the owner cannot', !$('info').querySelector('[data-restrict="u1000"]'));
click($('info').querySelector('[data-restrict="u44"]'));
await until('restrict sheet', () => !$('modal').hidden && $$('#modal [data-perm]').length);
$('modal').querySelector('[data-perm="media"]').checked = false; $('modal').querySelector('[data-perm="polls"]').checked = false;
click($('modal').querySelector('[data-x="ok"]'));
await until('restricted', () => world.channels.get(400n).bans?.get(44n)?.send_media === true);
check('restrict a member: no media, no polls, still reads', world.channels.get(400n).bans.get(44n).send_polls === true && !world.channels.get(400n).bans.get(44n).view_messages && world.channels.get(400n).users.includes(44n));
await until('restrict button again', () => $('info').querySelector('[data-k="u44"] .role')?.textContent.includes('ограничен') && $('info').querySelector('[data-restrict="u44"]'));
click($('info').querySelector('[data-restrict="u44"]'));
await until('restrict sheet again', () => !$('modal').hidden && $('modal').querySelector('[data-perm="media"]'));
check('a member\'s restrictions read back from the server', !$('modal').querySelector('[data-perm="media"]').checked && $('modal').querySelector('[data-perm="text"]').checked);
click($('modal').querySelector('[data-x="ban"]'));
await until('banned', () => world.channels.get(400n).bans.get(44n)?.view_messages === true && !world.channels.get(400n).users.includes(44n));
check('ban a member', true);
await until('banned row', () => $('adm-banned'));
click($('adm-banned'));
await until('removed users', () => $('modal').querySelector('[data-banned="u44"]'));
click($('modal').querySelector('[data-banned="u44"] [data-unban]'));
await until('unbanned', () => !world.channels.get(400n).bans.has(44n) && $('modal').textContent.includes('Никто не удалён'));
check('let a removed user back', true);
click($('modal').querySelector('[data-x="ok"]'));
$('info').hidden = true;
// a user's info: add to contacts (sharing my number), rename, delete, block and unblock
await T.app.openChat('u44'); T.app.showInfo();
await until('add to contacts', () => $('ct-edit')?.textContent.includes('Добавить в контакты') && !$('ct-del'));
click($('ct-edit'));
await until('contact sheet', () => $('cs-first') && $('cs-first').value === 'Alan' && $('cs-last').value === 'Turing' && $('cs-share').checked);
$('cs-first').value = 'Алан';
click($('modal').querySelector('[data-x="ok"]'));
await until('contact added', () => world.contactIds.includes(44n) && $('ct-edit')?.textContent.includes('Изменить контакт'));
check('add a user to contacts with a new name, sharing my number', world.users.get(44n).first === 'Алан' && world.sharedPhone?.has(44n) && $('title').textContent === 'Алан Turing');
click($('ct-del'));
await until('contact deleted', () => !world.contactIds.includes(44n) && $('ct-edit')?.textContent.includes('Добавить в контакты'));
check('delete a contact from their info', true);
click($('ct-block'));
await until('blocked from info', () => world.blockedSet.has(44n) && $('ct-block-l').textContent === 'Разблокировать');
$('info').hidden = true; T.app.showInfo();
await until('blocked read back', () => $('ct-block-l')?.textContent === 'Разблокировать');
check('block a user from their info, read back from the server', true);
click($('ct-block'));
await until('unblocked from info', () => !world.blockedSet.has(44n) && $('ct-block-l').textContent === 'Заблокировать пользователя');
check('unblock from their info', true);
$('info').hidden = true;
$('info').hidden = true;
world.channels.get(100n).creator = true;
await T.app.openChat('h100'); T.app.st.peers.get('h100').admin = true; T.app.showInfo();
await until('sign switch', () => $('tg-sign') && !$('tg-history'));
$('tg-sign').checked = true; $('tg-sign').dispatchEvent(new w.Event('change'));
await until('signatures on', () => world.channels.get(100n).signatures === true && !$('tg-sign').disabled);
check('a channel can sign its posts', T.app.st.peers.get('h100').signatures === true);
$('tg-sign').checked = false; $('tg-sign').dispatchEvent(new w.Event('change'));
await until('signatures off', () => world.channels.get(100n).signatures === false && !$('tg-sign').disabled);
world.channels.get(100n).creator = false; T.app.st.peers.get('h100').admin = false;
$('info').hidden = true;

// folders: create one with Grace and contacts, open it, then delete it
await T.app.showSettings('folders');
click($('fl-new'));
await until('folder editor', () => $('fl-title'));
$('fl-title').value = 'Друзья'; $('fl-title').dispatchEvent(new w.Event('input'));
for (const r of $$('#modal .row')) r.remove();
click($('settings').querySelector('[data-addc="include"]'));
await until('chats to add', () => $$('#modal .row').length > 3);
click($$('#modal .row').find((r) => r.textContent.includes('Grace')));
click($('modal').querySelector('[data-x="ok"]'));
await until('grace included', () => $('settings').querySelector('[data-rmc="include:u42"]'));
click($('fl-save'));
await until('folder saved', () => world.filters.some((f) => f.title.text === 'Друзья') && $$('#folders button').length === 3);
check('create a folder with a chat', world.filters.find((f) => f.title.text === 'Друзья').include_peers[0].user_id === 42n);
click($$('#folders button').find((b) => b.textContent.includes('Друзья')));
await until('folder list', () => $$('#chats .row').length === 1 && row('Grace'));
check('the new folder shows its chat', true);
click($$('#folders button')[0]);
await T.app.showSettings('folders');
click($$('#settings [data-fid]').find((b) => b.textContent.includes('Друзья')));
await until('editor again', () => $('fl-del'));
click($('fl-del'));
await until('folder deleted', () => !world.filters.some((f) => f.title.text === 'Друзья') && $$('#folders button').length === 2);
check('delete a folder', true);
$('settings').hidden = true;

// contacts page from the menu: add by phone, open, delete
click($('menu').querySelector('[data-act="contacts"]'));
await until('contacts page', () => $$('#ct-list .row').length === 2);
check('contacts page lists my contacts', $('settings').textContent.includes('Grace') && $('settings').textContent.includes('Linus'));
click($('ct-add'));
await until('add contact sheet', () => $('ac-phone'));
$('ac-first').value = 'Алан'; $('ac-phone').value = '+1 555 0144';
click($('modal').querySelector('[data-x="ok"]'));
await until('contact added', () => $$('#ct-list .row').length === 3);
check('add a contact by phone number', world.contactIds.includes(44n) && $('ct-list').textContent.includes('Алан'));
click($('ct-list').querySelector('[data-delc="u44"]'));
await until('delete contact sheet', () => !$('modal').hidden && $('modal').textContent.includes('Алан'));
click($('modal').querySelector('[data-x="ok"]'));
await until('contact deleted', () => $$('#ct-list .row').length === 2);
check('delete a contact', !world.contactIds.includes(44n));
click($$('#ct-list .row').find((r) => r.textContent.includes('Linus')));
await until('chat from contacts', () => $('settings').hidden && $('title').textContent === 'Linus');
check('a contact opens its chat', true);

// shared media in the info panel
T.app.showInfo();
await until('shared media', () => $$('#info .sh-cell').length === 2);
await until('media thumbs', () => $$('#info .sh-cell').filter((c) => c.style.backgroundImage.includes('blob:')).length >= 2);
check('shared photos and videos with thumbnails', $$('#info .sh-cell .dur').length === 1);
click($('info').querySelector('[data-sh="voice"]'));
const voiceId = world.dialogs.get('u43').msgs.filter((m) => m.media?.voice).at(-1).id;
await until('shared voice', () => $('info').querySelector(`.sh-body [data-jump="${voiceId}"]`));
check('shared voice messages', $('info').querySelector('.sh-body').textContent.includes('🎤'));
click($('info').querySelector(`.sh-body [data-jump="${voiceId}"]`));
await until('jumped', () => $('info').hidden && $('msgs').querySelector(`[data-id="${voiceId}"]`));
check('a shared item jumps to its message', true);

// bot buttons: inline keyboard and reply keyboard
click(row('Blood Bot'));
await until('bot chat', () => $('title').textContent === 'Blood Bot' && $$('#msgs .kb button').length === 3);
check('inline keyboard under the bot message', $$('#msgs .kb-row').length === 2 && $('msgs').querySelector('[data-kb="url"]').textContent.includes('Сайт'));
click($('msgs').querySelector('[data-kb="callback"]'));
await until('callback answer', () => $('toast').textContent === 'Нажато: press:1');
check('a callback button shows the bot answer', world.lastCallback === 'press:1');
click($('msgs').querySelector('[data-kb="url"]'));
await until('open link sheet', () => !$('modal').hidden && $('modal').textContent.includes('https://blood.example/'));
click($('modal').querySelector('[data-x="ok"]'));
check('a link button asks before opening', T.app.st.lastOpened === 'https://blood.example/');
click($('msgs').querySelector('[data-kb="copy"]'));
await until('copied', () => T.app.st.lastCopied === 'BLOOD-42');
check('a copy button copies its text', true);
check('reply keyboard above the composer', !$('reply-kb').hidden && $$('#reply-kb button').map((b) => b.textContent).join() === 'Да,Нет');
click($$('#reply-kb button')[0]);
await until('keyboard reply sent', () => world.dialogs.get('u50').msgs.at(-1).text === 'Да');
check('a reply-keyboard button sends its text', true);
click($('kb-toggle'));
check('the keyboard can be hidden', $('reply-kb').hidden && !$('kb-toggle').hidden);

// network drop: banner, reconnect and the messages that came meanwhile
dc.dropAll();
await until('banner', () => !$('conn').hidden);
check('a dropped connection shows the connecting banner', true);
world.incoming('u42', { id: 950, from: 'u42', text: 'пока ты был офлайн', date: 1767500000 });
world.channelGap('h100', { id: world.newId('h100'), text: 'новость, пока ты был офлайн', date: 1767500001, views: 1 });
await until('reconnected', () => $('conn').hidden && row('Grace').querySelector('.sub').textContent.includes('пока ты был офлайн'), 30000);
check('after reconnecting the missed message shows', dc.log.includes('getDifference'));
await until('channel reloaded', () => row('News').querySelector('.sub').textContent.includes('новость, пока ты был офлайн'));
check('a channel that fell behind is reloaded after reconnecting', true);

// channel: read only, views, mute
click(row('News'));
await until('channel', () => bubbles().length === 3);
check('channel is read only with views', $('composer').hidden && !$('readonly').hidden && bubbles()[0].querySelector('.views')?.textContent.includes('120') && $('mute-btn').textContent === 'Включить уведомления');
await until('preview picture', () => bubbles()[1].querySelector('.wp.large .photo img'));
check('link preview under the post, with its picture', bubbles()[1].querySelector('.wp .site').textContent === 'Blood Blog' && bubbles()[1].querySelector('.wp').getAttribute('href') === 'https://blood.example/post' && bubbles()[1].querySelector('.wp').getAttribute('rel').includes('noopener'));
click($('mute-btn'));
await until('unmuted', () => !world.dialogs.get('h100').muted && $('mute-btn').textContent === 'Выключить уведомления');
check('unmute from the channel button', $('mute-btn').textContent === 'Выключить уведомления');
// comments under a channel post
check('a post shows how many comments it has', bubbles()[0].querySelector('.comments-btn')?.textContent.includes('2 комментария'));
click(bubbles()[0].querySelector('.comments-btn'));
await until('comments panel', () => !$('info').hidden && $$('#cm-list .comment').length === 2);
check('the comments panel lists them oldest first with their authors', $$('#cm-list .comment .name').map((x) => x.textContent).join() === 'Grace,Linus');
$('cm-text').value = 'Хороший пост'; $('cm-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until('comment sent', () => $$('#cm-list .comment').length === 3 && world.discuss.at(-1).text === 'Хороший пост');
await until('count updated', () => bubbles()[0].querySelector('.comments-btn')?.textContent.includes('3 комментария'));
check('leave a comment: the count under the post goes up', world.dialogs.get('h100').msgs[0].comments === 3);
$('info').hidden = true;

// channel post: copy link, forward without the author, paste a picture
T.app.showCtx(2, 10, 10);
check('channel posts have Copy link', !!$('ctx').querySelector('[data-a="link"]'));
click($('ctx').querySelector('[data-a="link"]'));
await until('link copied', () => T.app.st.lastLink === 'https://t.me/bloodnews/2');
check('copy link to a channel post', true);
T.app.showCtx(1, 10, 10); click($('ctx').querySelector('[data-a="forward"]'));
await until('forward sheet', () => $('fw-hide'));
$('fw-hide').checked = true;
click($$('#modal .row').find((r) => r.textContent.includes('Избранное')));
await until('forwarded copy', () => world.dialogs.get('u1000').msgs.at(-1).text === 'Новости дня');
check('forward without the author', !world.dialogs.get('u1000').msgs.at(-1).fwd);
let tgsDraws = 0;
w.HTMLCanvasElement.prototype.getContext = function () { return new Proxy({}, { get: (t, k) => k in t ? t[k] : k === 'clearRect' ? () => { tgsDraws++; } : (k === 'createLinearGradient' || k === 'createRadialGradient') ? () => ({ addColorStop() {} }) : () => {}, set: (t, k, v) => { t[k] = v; return true; } }); };
globalThis.requestAnimationFrame ||= (f) => setTimeout(f, 16);
click(row('Избранное'));
await until('saved open', () => $('title').textContent === 'Избранное');
await until('animated sticker', () => $('msgs').querySelector('.sticker-box canvas.tgs') && tgsDraws > 2, 5000);
check('animated sticker plays on a canvas', true);
const pasteEv = new w.Event('paste', { cancelable: true });
pasteEv.clipboardData = { files: [new w.File([new Uint8Array([0xff, 0xd8, 9, 9])], 'pasted.jpg', { type: 'image/jpeg' })] };
$('text').dispatchEvent(pasteEv);
await until('paste upload sheet', () => !$('modal').hidden && $('modal').textContent.includes('pasted.jpg'));
click($('modal').querySelector('[data-x="ok"]'));
await until('pasted sent', () => world.lastUpload && Buffer.from(world.lastUpload).equals(Buffer.from([0xff, 0xd8, 9, 9])));
check('a pasted picture goes through the upload sheet', pasteEv.defaultPrevented);
// a photo sent as a spoiler stays blurred until tapped
const pasteEv2 = new w.Event('paste', { cancelable: true });
pasteEv2.clipboardData = { files: [new w.File([new Uint8Array([0xff, 0xd8, 7, 7])], 'secret.jpg', { type: 'image/jpeg' })] };
$('text').dispatchEvent(pasteEv2);
await until('spoiler sheet', () => !$('modal').hidden && $('as-spoiler'));
$('as-spoiler').checked = true; click($('modal').querySelector('[data-x="ok"]'));
await until('spoiler sent', () => world.dialogs.get('u1000').msgs.at(-1).media?.spoiler && $('msgs').querySelector('.photo.spoiled img'));
check('a spoiler photo shows blurred', true);
click($('msgs').querySelector('.photo.spoiled img'));
check('a tap takes the blur off, without opening the viewer', !$('msgs').querySelector('.photo.spoiled') && !w.document.querySelector('.viewer'));

const spoilMsg = [...T.app.st.msgs.get('u1000').byId.values()].filter((m) => m.media?.type === 'photo').at(-1);
const oldRef = spoilMsg.media.file_reference; world.rotateRef(spoilMsg.media.id);
const freshMd = await T.app.refreshMedia(spoilMsg.media);
check('an expired picture reference is read again from its message', freshMd && freshMd.file_reference !== oldRef);
// search: people and messages
await T.app.runSearch('привет');
check('search finds messages across chats', $$('#results .row').filter((r) => r.dataset.m).length >= 2);
await T.app.runSearch('lin');
check('search finds people', $$('#results .row').some((r) => r.textContent.includes('Linus')));
check('search has tabs for chats, media, links, files, music and voice', $$('#results [data-stab]').map((b) => b.dataset.stab).join() === 'chats,media,links,files,music,voice');
$('search').value = 'blood';
click($('results').querySelector('[data-stab="links"]'));
await until('links tab', () => $('results').querySelector('[data-stab="links"].on') && $$('#results .row[data-m]').length >= 1);
check('the links tab finds messages with links', $$('#results .row[data-m]').every((r) => r.querySelector('.sub').textContent.includes('blood')));
$('search').value = '';
click($('results').querySelector('[data-stab="files"]'));
await until('files tab', () => $('results').querySelector('[data-stab="files"].on') && $$('#results .row[data-m]').some((r) => r.querySelector('.sub').textContent.startsWith('📄')));
check('the files tab lists files with their names', true);
await T.app.runSearch('', { close: true });
check('closing search goes back to the chat list', !$('chats').hidden && $('results').hidden);
await T.app.runSearch('', { close: true });

// settings: theme, language, profile, sessions
await T.app.showSettings('general');
click($('settings').querySelector('[data-bg="sky"]'));
check('chat background preset', w.document.documentElement.style.getPropertyValue('--chat-grad').includes('#cfe4f7') && JSON.parse(w.localStorage.getItem('blood-telegram:prefs')).bg === 'sky');
$('bg-color').value = '#223344'; $('bg-color').dispatchEvent(new w.Event('input'));
check('own chat background color', w.document.documentElement.style.getPropertyValue('--chat-bg') === '#223344' && !w.document.documentElement.style.getPropertyValue('--chat-grad'));
await T.app.showSettings('general');
click($('settings').querySelector('[data-bg=""]'));
check('default background again', !w.document.documentElement.style.getPropertyValue('--chat-bg'));
click($('emoji-btn'));
click($$('#emoji-grid button').find((b) => b.textContent === '🚀'));
T.app.renderEmoji();
check('recent emoji listed first after use', $$('#emoji-grid button')[0].textContent === '🚀' && $('text').value.endsWith('🚀'));
$('text').value = ''; $('emoji').hidden = true;
await T.app.showSettings('general');
click($$('#settings [name="theme"]').find((r) => r.value === 'dark')); $$('#settings [name="theme"]').find((r) => r.value === 'dark').dispatchEvent(new w.Event('change'));
check('dark theme applies and is kept', w.document.documentElement.dataset.theme === 'dark' && JSON.parse(w.localStorage.getItem('blood-telegram:prefs')).theme === 'dark');
const langUk = $('settings').querySelector('#p-lang'); langUk.value = 'uk'; langUk.dispatchEvent(new w.Event('change'));
check('language switch to Ukrainian', $('text').placeholder === 'Повідомлення' && $$('[data-t="archive"]')[0].textContent === 'Архів');
check('service messages in Ukrainian', (await import('../web/ui.mjs')).serviceText('created the group "Team"') === 'створив(ла) групу «Team»');
await T.app.showSettings('general');
const lang = $('settings').querySelector('#p-lang'); lang.value = 'en'; lang.dispatchEvent(new w.Event('change'));
check('language switch to English', $('text').placeholder === 'Message' && $$('[data-t="archive"]')[0].textContent === 'Archive');
await T.app.showSettings('editProfile');
$('pf-about').value = 'Poet of science'; click($('pf-save'));
await until('profile saved', () => world.users.get(1000n).about === 'Poet of science' && $('settings').querySelector('[data-go]'));
check('profile bio saved', true);
await T.app.showSettings('editProfile');
await until('birthday fields', () => $('pf-bd') && $('pf-bm').options.length === 13);
check('the month list names months', $('pf-bm').options[3].textContent === 'March');
$('pf-bd').value = '31'; $('pf-bm').value = '2'; click($('pf-save'));
check('a date that does not exist is not sent', !world.users.get(1000n).birthday);
$('pf-bd').value = '12'; $('pf-bm').value = '3'; $('pf-by').value = '1990'; click($('pf-save'));
await until('birthday saved', () => world.users.get(1000n).birthday?.year === 1990);
await until('back on main after birthday', () => $('settings').querySelector('[data-go="editProfile"]'));
check('set my birthday with the year', world.users.get(1000n).birthday.day === 12 && world.users.get(1000n).birthday.month === 3);
await T.app.showSettings('editProfile');
await until('birthday shown', () => $('pf-bd')?.value === '12' && $('pf-bm').value === '3' && $('pf-by').value === '1990');
$('pf-by').value = ''; click($('pf-save'));
await until('year hidden', () => world.users.get(1000n).birthday && !world.users.get(1000n).birthday.year);
check('the year can be left out', world.users.get(1000n).birthday.day === 12);
world.users.get(42n).birthday = { day: 5, month: 7 };
await T.app.openChat('u42'); await T.app.showInfo();
await until('birthday in info', () => $('info').textContent.includes('5 July'));
check('a contact\'s birthday shows in their info', $('info').textContent.includes('Birthday'));
$('info').hidden = true;
await T.app.showSettings('privacy');
await until('sessions', () => $$('#settings [data-h]').length === 1);
click($$('#settings [data-h]')[0]);
await until('terminated', () => world.sessions.length === 1);
check('terminate another session', true);
world.sessions.push({ hash: 78n, device: 'iPad', platform: 'iOS', system: 'iPadOS 19', app: 'Telegram iOS 12.0', ip: '10.0.0.3', country: 'Ukraine' },
  { hash: 79n, device: 'MacBook', platform: 'macOS', system: 'macOS 16', app: 'Telegram macOS 12.0', ip: '10.0.0.4', country: 'Ukraine' });
await T.app.showSettings('privacy');
await until('end others button', () => $('end-others') && $$('#settings [data-h]').length === 2);
click($('end-others'));
await until('end others ask', () => !$('modal').hidden && $('modal').querySelector('[data-x="ok"].danger'));
click($('modal').querySelector('[data-x="ok"]'));
await until('others ended', () => world.sessions.length === 1 && world.sessions[0].current);
check('terminate all other sessions after asking', true);
$('settings').hidden = true;

// reload: saved session and file keys, no new code
const before = dc.log.filter((x) => x === 'req_pq_multi').length, codes = dc.log.filter((x) => x === 'sendCode').length;
$('main').hidden = true;
await import('../web/app.mjs?reload');
await until('chat list after reload', () => !$('main').hidden && $$('#chats .row').length > 3);
check('reload reuses the saved key (no new handshake, no new code)', dc.log.filter((x) => x === 'req_pq_multi').length === before && dc.log.filter((x) => x === 'sendCode').length === codes);
check('English and dark theme kept after reload', $('search').placeholder === 'Search' && w.document.documentElement.dataset.theme === 'dark');

const saved = w.localStorage.getItem('blood-telegram:session');
click($('menu').querySelector('[data-act="logout"]'));
check('log out forgets the session and the file keys', w.localStorage.getItem('blood-telegram:session') === null && w.localStorage.getItem('blood-telegram:media-keys') === null && reloaded === 1);

$('main').hidden = true; $('login-log').textContent = '';
await import('../web/app.mjs?import');
await until('login screen again', () => !$('login').hidden && shown($('import')));
const pick = (text) => { Object.defineProperty($('import-file'), 'files', { configurable: true, value: [new w.File([text], 'session.json', { type: 'application/json' })] }); $('import-file').dispatchEvent(new w.Event('change')); };
pick('{"dc": 4, "apiId": 12345, "authKey": "abcd"}');
await until('import error', () => /import failed|не удалось загрузить/.test($('login-log').textContent));
check('a broken session.json is refused', w.localStorage.getItem('blood-telegram:session') === null && shown($('f-api')));
const hs = dc.log.filter((x) => x === 'req_pq_multi').length;
pick(saved);
await until('chats after import', () => shown($('main')) && $$('#chats .row').length > 3);
check('imported session opens the chats with no code and no new handshake', dc.log.filter((x) => x === 'req_pq_multi').length === hs);

// clear history: a private chat for both sides, a supergroup for everyone; the chats stay in the list
// The earlier page instances live on in this test (a reload is an import here), so open the menu through the newest one.
await until('the newest page has the chats', () => T.app.st.dialogs.has('u43') && T.app.st.dialogs.has('h400'));
T.app.chatCtx('u43', 5, 5);
check('the chat menu has Clear history', $('ctx').querySelector('[data-a="clearHistory"]'));
click($('ctx').querySelector('[data-a="clearHistory"]'));
await until('clear sheet', () => !$('modal').hidden && $('clear-both'));
$('clear-both').checked = true; click($('modal').querySelector('[data-x="ok"]'));
await until('cleared', () => world.cleared === 1 && !world.dialogs.get('u43').msgs.length && !T.app.st.msgs.get('u43')?.byId.size);
check('clear a private chat for both sides, and it stays in the list', world.lastRevoke === true && row('Linus'));
await T.app.openChat('u43');
check('the cleared chat opens empty', !bubbles().length);
T.app.chatCtx('h400', 5, 5);
click($('ctx').querySelector('[data-a="clearHistory"]'));
await until('clear sheet 2', () => !$('modal').hidden && $('clear-all'));
$('clear-all').checked = true; click($('modal').querySelector('[data-x="ok"]'));
await until('supergroup cleared', () => world.cleared === 2);
check('clear a supergroup for everyone, as its admin', world.lastRevoke === true && row('Blood Dev'));

// Add to folder from the chat list menu
const workHas = (id) => world.filters.find((f) => f.title.text === 'Work')?.include_peers.some((p) => p.user_id === id);
row('Linus').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
click($('ctx').querySelector('[data-a="addToFolder"]'));
await until('folder picker', () => !$('modal').hidden && $('modal').querySelector('[data-folder="2"]'));
check('the folder picker lists folders, Linus in none yet', !$('modal').querySelector('[data-folder="2"]').checked);
$('modal').querySelector('[data-folder="2"]').checked = true; click($('modal').querySelector('[data-x="ok"]'));
await until('added to folder', () => workHas(43n) && T.app.st.filters.find((f) => f.id === 2).include.includes('u43'));
check('add a chat to a folder from its menu', true);
row('Linus').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
click($('ctx').querySelector('[data-a="addToFolder"]'));
await until('folder picker 2', () => $('modal').querySelector('[data-folder="2"]')?.checked);
$('modal').querySelector('[data-folder="2"]').checked = false; click($('modal').querySelector('[data-x="ok"]'));
await until('out of folder', () => !workHas(43n) && !T.app.st.filters.find((f) => f.id === 2).include.includes('u43'));
check('take it out again', world.filters.find((f) => f.id === 2).include_peers.length >= 1);

// a channel's discussion group: shown in its info, changed and unlinked by its admin
world.channels.get(100n).creator = true;
await T.app.openChat('h100'); T.app.st.peers.get('h100').admin = true; T.app.showInfo();
await until('linked group', () => $('info-linked')?.textContent.includes('News chat') && $('adm-disc'));
check('a channel\'s info shows its discussion group', $('adm-disc').textContent.includes('News chat'));
click($('adm-disc'));
await until('discussion sheet', () => $('modal').querySelector('[data-group="h400"]'));
check('the sheet lists the groups, the linked one ticked', $('modal').querySelector('[data-group="h300"]').classList.contains('active'));
click($('modal').querySelector('[data-group="h400"]'));
await until('relinked', () => world.channels.get(100n).linked === 400n && $('adm-disc')?.textContent.includes('Blood Dev'));
check('link another group', world.channels.get(400n).linked === 100n && !world.channels.get(300n).linked);
click($('adm-disc'));
await until('discussion sheet 2', () => $('modal').querySelector('[data-x="unlink"]'));
click($('modal').querySelector('[data-x="unlink"]'));
await until('unlinked', () => !world.channels.get(100n).linked && $('adm-disc')?.textContent.includes('None'));
check('unlink the discussion group', !$('info-linked'));
world.channels.get(100n).creator = false; T.app.st.peers.get('h100').admin = false; $('info').hidden = true;

// Mark all as read from a folder tab's menu: only that folder's chats
for (const [k, n] of [['c9', 3], ['h400', 2], ['u42', 1]]) { T.app.st.dialogs.get(k).unread = n; world.dialogs.get(k).unread = n; }
const workTab = $$('#folders [data-f]').find((b) => b.dataset.f === '2');
workTab.dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }));
check('a folder tab has Mark all as read and Edit folder', $('ctx').querySelector('[data-a="readAll"]') && $('ctx').querySelector('[data-a="editFolder"]'));
click($('ctx').querySelector('[data-a="readAll"]'));
await until('folder read', () => !world.dialogs.get('c9').unread && !world.dialogs.get('h400').unread && !T.app.st.dialogs.get('c9').unread);
check('every chat in the folder is read, others stay unread', world.dialogs.get('u42').unread === 1 && T.app.st.dialogs.get('u42').unread === 1);

// a supergroup's public link: checked as it is typed, saved, then made private again
await T.app.openChat('h400', { topic: 1 }); T.app.st.peers.get('h400').admin = true; T.app.showInfo();
await until('edit chat', () => $('adm-edit'));
click($('adm-edit'));
await until('public link field', () => $('ec-user'));
$('ec-user').value = 'grace_h'; $('ec-user').dispatchEvent(new w.Event('input'));
await until('taken', () => $('ec-user-s').textContent === 'This username is taken');
click($('modal').querySelector('[data-x="ok"]'));
check('a taken link is not saved', !$('modal').hidden && !world.channels.get(400n).username);
$('ec-user').value = 'blood_dev'; $('ec-user').dispatchEvent(new w.Event('input'));
await until('free', () => $('ec-user-s').textContent === '@blood_dev is available');
click($('modal').querySelector('[data-x="ok"]'));
await until('public link saved', () => world.channels.get(400n).username === 'blood_dev' && T.app.st.peers.get('h400').username === 'blood_dev');
check('make a supergroup public with a link', true);
await until('edit chat 2', () => $('adm-edit'));
click($('adm-edit'));
await until('public link field 2', () => $('ec-user')?.value === 'blood_dev');
$('ec-user').value = ''; $('ec-user').dispatchEvent(new w.Event('input'));
check('an empty link says the chat will be private', $('ec-user-s').textContent.includes('private'));
click($('modal').querySelector('[data-x="ok"]'));
await until('private again', () => !world.channels.get(400n).username && !T.app.st.peers.get('h400').username);
check('make it private again', !T.app.st.peers.get('h400').username);
$('info').hidden = true;

// a bot: the start card in an empty chat, and its commands after "/"
await T.app.openUsername('weather_bot');
await until('bot start card', () => !$('bot-start').hidden && $('msgs').querySelector('.bot-start')?.textContent.includes('Погода в любом городе'));
check('an empty bot chat shows what the bot does and a Start button', $('composer').hidden && $('bot-start').textContent === 'Start');
click($('bot-start').querySelector('button'));
await until('start sent', () => world.dialogs.get('u51')?.msgs.at(-1)?.text === '/start' && $('bot-start').hidden && !$('composer').hidden);
check('Start sends /start', true);
$('text').value = '/'; $('text').dispatchEvent(new w.Event('input'));
await until('bot commands', () => !$('mention-pop').hidden && $$('#mention-pop [data-cmd]').length === 2);
check('"/" lists the bot\'s commands with their descriptions', $('mention-pop').textContent.includes('Погода сейчас'));
$('text').value = '/n'; $('text').dispatchEvent(new w.Event('input'));
await until('filtered commands', () => $$('#mention-pop [data-cmd]').length === 1);
click($('mention-pop').querySelector('[data-cmd="now"]'));
await until('command sent', () => world.dialogs.get('u51').msgs.at(-1).text === '/now' && $('mention-pop').hidden);
check('picking a command sends it', $('text').value === '');

// inline bots: "@gif котики" shows the bot's results above the field; a pick sends it via the bot
await T.app.openChat('u42');
$('text').value = '@gif котики'; $('text').dispatchEvent(new w.Event('input'));
await until('inline results', () => !$('inline-pop').hidden && $$('#inline-pop [data-r]').length === 3);
check('inline results: text ones with titles and a picture', $('inline-pop').textContent.includes('Котик') && $('inline-pop').querySelector('.inl.media'));
await until('inline picture', () => $('inline-pop').querySelector('.inl.media img'));
click($('inline-pop').querySelector('[data-r="a1"]'));
await until('inline sent', () => world.lastInline === 'a1' && bubbles().some((b) => b.textContent.includes('via @gif')));
check('a pick is sent through the bot and shows "via @gif"', $('text').value === '' && $('inline-pop').hidden);
const asks = world.inlineAsks;
$('text').value = '@grace_h привет'; $('text').dispatchEvent(new w.Event('input'));
await new Promise((ok) => setTimeout(ok, 500));
check('a mention of a person is not an inline query', $('inline-pop').hidden && world.inlineAsks === asks);
$('text').value = ''; $('text').dispatchEvent(new w.Event('input'));

// editing a message with a photo: attaching a file replaces the photo
await T.app.openChat('u1000');
const photoMsg = [...T.app.st.msgs.get('u1000').byId.values()].filter((m) => m.out && m.media?.type === 'photo').at(-1);
$('msgs').querySelector(`.msg[data-id="${photoMsg.id}"]`).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }));
click($('ctx').querySelector('[data-a="edit"]'));
check('editing a photo message', T.app.st.edit === photoMsg.id);
const oldMediaId = photoMsg.media.id;
T.app.attach([new w.File([new Uint8Array([0xff, 0xd8, 5, 5, 5])], 'new.jpg', { type: 'image/jpeg' })]);
await until('replace sheet', () => !$('modal').hidden && $('modal').textContent.includes('Replace') && $('cap'));
$('cap').value = 'новое фото'; click($('modal').querySelector('[data-x="ok"]'));
await until('media replaced', () => world.mediaEdits === 1 && T.app.st.msgs.get('u1000').byId.get(photoMsg.id).media.id !== oldMediaId);
check('the photo is replaced and the caption changed', Buffer.from(world.lastUpload).equals(Buffer.from([0xff, 0xd8, 5, 5, 5])) && world.dialogs.get('u1000').msgs.find((m) => m.id === photoMsg.id).text === 'новое фото' && !T.app.st.edit);

// topics in a basic group: it is upgraded to a supergroup first, then split into topics
await T.app.openChat('c9'); T.app.showInfo();
await until('topics switch', () => $('tg-forum') && !$('tg-forum').checked);
$('tg-forum').checked = true; $('tg-forum').dispatchEvent(new w.Event('change'));
await until('upgraded with topics', () => world.migrated && world.channels.get(world.migrated).forum === true && T.app.st.open === 'h' + world.migrated);
await until('new forum topics', () => $$('#msgs .row.topic').length === 1);
check('turning topics on upgrades the group and opens its topics', world.chats.get(9n).migratedTo === world.migrated && !T.app.st.dialogs.has('c9') && T.app.st.dialogs.has('h' + world.migrated));

// the owner deletes a supergroup for everyone, after ticking that it can't be undone
await T.app.openChat('h400', { topic: 1 }); T.app.showInfo();
await until('delete group button', () => $('adm-delete'));
click($('adm-delete'));
await until('delete sheet', () => !$('modal').hidden && $('del-sure'));
check('deleting needs a tick first', $('modal').querySelector('[data-x="ok"]').disabled);
$('del-sure').checked = true; $('del-sure').dispatchEvent(new w.Event('change'));
click($('modal').querySelector('[data-x="ok"]'));
await until('group deleted', () => world.deletedChats === 1 && !row('Blood Dev') && !T.app.st.dialogs.has('h400'));
check('delete a group I own for everyone', $('info').hidden && !$('empty').hidden);

// a chat with someone new: Report spam / Add to contacts bar; reporting also blocks; ✕ hides it for good
world.users.set(46n, { first: 'Crypto', last: 'Offer', hash: 4646n, status: 'offline' });
(world.peerSettings ||= new Map()).set('u46', { report_spam: true, add_contact: true, block_contact: true });
world.incoming('u46', { id: 960, from: 'u46', text: 'Выгодное предложение', date: 1767600000 });
dc.push(encode({ _: 'updates', updates: [{ _: 'updateNewMessage', message: world.msgTL('u46', world.dialogs.get('u46').msgs.at(-1)), pts: 1, pts_count: 1 }], users: [world.userTL(46n)], chats: [], date: 1, seq: 0 }));
await until('new chat in list', () => $$('#chats .row').some((r) => r.textContent.includes('Crypto Offer')));
await T.app.openChat('u46');
await until('peer bar', () => !$('peer-bar').hidden);
check('a chat with a stranger offers Report spam and Add to contacts', !$('pb-spam').hidden && !$('pb-add').hidden && $('pb-block').hidden);
click($('pb-spam'));
await until('report sheet', () => $('rs-block'));
check('reporting a user offers to block them too', $('rs-block').checked);
click($('modal').querySelector('[data-x="ok"]'));
await until('reported', () => (world.reported || []).includes('u46') && $('peer-bar').hidden);
check('report spam sends the report and blocks the user', world.blockedSet.has(46n));
(world.peerSettings ||= new Map()).set('u46', { add_contact: true, block_contact: true });
await T.app.openChat('u42'); await T.app.openChat('u46');
await until('peer bar again', () => !$('peer-bar').hidden && !$('pb-block').hidden);
click($('pb-close'));
await until('bar hidden', () => $('peer-bar').hidden && !world.peerSettings.has('u46'));
check('✕ hides the bar on the server too', true);
await T.app.openChat('u42');
await until('no bar for a contact', () => $('peer-bar').hidden);

// the Blood look is the default theme and can be picked again in Settings
await T.app.showSettings('general');
const bloodR = $$('#settings [name="theme"]').find((r) => r.value === 'blood');
check('Settings offer the Blood theme first', bloodR && $$('#settings [name="theme"]')[0] === bloodR);
const themeBefore = JSON.parse(w.localStorage.getItem('blood-telegram:prefs')).theme;
click(bloodR); bloodR.dispatchEvent(new w.Event('change'));
check('the Blood theme applies', w.document.documentElement.dataset.theme === 'blood' && w.getComputedStyle(w.document.documentElement).getPropertyValue('--bg').trim() === '#0a0a0b');
const back = $$('#settings [name="theme"]').find((r) => r.value === themeBefore); click(back); back.dispatchEvent(new w.Event('change'));
$('settings').hidden = true;

// privacy: Bio and Date of birth rows; Phone number has "Who can find me by my number"
await T.app.showSettings('privacy');
await until('privacy rows', () => $('settings').querySelector('[data-go="pv8"]') && $('settings').querySelector('[data-pv="8"]').textContent !== '…');
check('Privacy lists Bio and Date of birth in Telegram\'s order', $$('#settings [data-go^="pv"]').map((b) => b.dataset.go).join() === 'pv0,pv1,pv2,pv6,pv8,pv3,pv4,pv5');
click($('settings').querySelector('[data-go="pv8"]'));
await until('birthday privacy', () => $$('#settings [name="pv"]').length === 3);
click($$('#settings [name="pv"]')[1]); $$('#settings [name="pv"]')[1].dispatchEvent(new w.Event('change'));
await until('birthday contacts', () => (world.privacy.get('inputPrivacyKeyBirthday') || []).some((r) => r._ === 'privacyValueAllowContacts'));
await until('birthday page saved', () => T.app.st.privacy[8]?.value === 1 && $$('#settings [name="pv"]')[1]?.checked);
await sleep(100);
check('date of birth: my contacts', true);
await T.app.showSettings('pv0');
await until('find by phone', () => $$('#settings [name="pv9"]').some((r) => r.checked));
check('"Who can find me by my number" starts at everybody', $$('#settings [name="pv9"]')[0].checked);
click($$('#settings [name="pv9"]')[1]); $$('#settings [name="pv9"]')[1].dispatchEvent(new w.Event('change'));
await until('find by phone contacts', () => (world.privacy.get('inputPrivacyKeyAddedByPhone') || []).some((r) => r._ === 'privacyValueAllowContacts'));
check('only my contacts can find me by my number', true);
$('settings').hidden = true;

// Saved Messages by chat: the list groups by where each message came from; a chat shows only its messages; ← goes back
const selfK = 'u1000', savedD = world.ensureDialog(selfK);
savedD.msgs.push({ id: world.newId(selfK), fwd: 'u42', text: 'из чата с Grace', date: 1767610000 }, { id: world.newId(selfK), fwd: 'h100', text: 'пост из News', date: 1767610001 });
await T.app.openChat(selfK);
await until('saved chats button', () => !$('saved-chats-btn').hidden);
click($('saved-chats-btn'));
await until('saved chats list', () => $$('#sv-list [data-sp]').length >= 3);
check('Saved Messages lists the chats the messages came from, newest first', $$('#sv-list [data-sp]').map((li) => li.dataset.sp).slice(0, 2).join() === 'h100,u42' && /Мои заметки|My Notes/.test($('sv-list').textContent));
click($$('#sv-list [data-sp]').find((li) => li.dataset.sp === 'u42'));
await until('saved from Grace', () => !$('topic-back').hidden && $('title').textContent === 'Grace' && bubbles().length >= 1);
check('a saved chat shows only what was saved from it', bubbles().every((b) => !b.textContent.includes('пост из News')) && bubbles().some((b) => b.textContent.includes('из чата с Grace')) && $('composer').hidden);
click($('topic-back'));
await until('back to the list', () => !$('modal').hidden && $$('#sv-list [data-sp]').length >= 3);
click($$('#sv-list [data-sp]').find((li) => li.dataset.sp === selfK));
await until('my notes', () => !$('composer').hidden && bubbles().some((b) => b.textContent.includes('заметка себе')));
check('My notes keep the composer and leave out forwarded posts', bubbles().every((b) => !b.textContent.includes('из чата с Grace')));
await T.app.openChat('u42');
check('another chat hides the saved-chats button', $('saved-chats-btn').hidden && $('topic-back').hidden);

// power saving: switches for interface animations and background effects; a low battery turns them off by itself
await T.app.showSettings('main');
await until('power row', () => $('settings').querySelector('[data-go="power"]'));
check('Settings has one Data and storage row and a Power saving row', $$('#settings [data-go="data"]').length === 1);
click($('settings').querySelector('[data-go="power"]'));
await until('power page', () => $('pw-anim'));
const root = w.document.documentElement;
$('pw-anim').checked = false; $('pw-anim').dispatchEvent(new w.Event('change'));
check('interface animations off', root.hasAttribute('data-noanim'));
$('pw-fx').checked = false; $('pw-fx').dispatchEvent(new w.Event('change'));
check('background effects off', root.hasAttribute('data-nofx'));
$('pw-anim').checked = true; $('pw-anim').dispatchEvent(new w.Event('change'));
$('pw-fx').checked = true; $('pw-fx').dispatchEvent(new w.Event('change'));
check('and back on', !root.hasAttribute('data-noanim') && !root.hasAttribute('data-nofx'));
let charging = false;
for (const nav of new Set([w.navigator, globalThis.navigator])) Object.defineProperty(nav, 'getBattery', { configurable: true, value: async () => ({ level: 0.1, charging, addEventListener() {} }) });
T.app.watchBattery();
await until('low battery', () => root.hasAttribute('data-noanim'));
check('a low battery switches animations and effects off', root.hasAttribute('data-nofx'));
charging = true; T.app.watchBattery();
await until('charging', () => !root.hasAttribute('data-noanim'));
check('charging brings them back', !root.hasAttribute('data-nofx'));
await T.app.showSettings('data');
await until('cache row', () => $('settings').querySelector('[data-go="cache"]'));
click($('settings').querySelector('[data-go="cache"]'));
await until('cache page', () => $('clear'));
check('the file cache page opens from Data and storage', true);
$('settings').hidden = true;

// recommended folders: listed under the folders, Add makes one as Telegram suggests it, and it leaves the list
await T.app.showSettings('folders');
await until('recommended', () => !$('fl-sugg').hidden && $$('#fl-sugg [data-sugg]').length === 2);
check('Recommended folders with what each holds', $('fl-sugg').textContent.includes('Только личные сообщения'));
click($$('#fl-sugg [data-sugg]').find((b) => b.closest('.item').textContent.includes('Личные')));
await until('folder added', () => world.filters.some((f) => f.title.text === 'Личные') && $$('#fl-sugg [data-sugg]').length === 1);
check('Add makes the recommended folder (private chats only)', world.filters.find((f) => f.title.text === 'Личные').contacts && !world.filters.find((f) => f.title.text === 'Личные').groups && $$('#folders button').some((b) => b.textContent.includes('Личные')));
$('settings').hidden = true;

// members: search, All / Admins / Bots, and a server search for someone not among the loaded members
{
  const ch = world.channels.get(300n); ch.users = [43n, 1000n, 50n]; ch.creator = true; ch.more = [44n];
  await T.app.openChat('h300');
  click($('info-btn'));
  await until('member tools', () => $('mem-q') && $$('#info .row[data-k]').length === 3);
  click($('info').querySelector('[data-mf="bots"]'));
  check('Bots shows only the bot', $$('#info .row[data-k]').filter((r) => !r.hidden).map((r) => r.dataset.k).join() === 'u50');
  click($('info').querySelector('[data-mf="admins"]'));
  check('Admins shows the owner', $$('#info .row[data-k]').filter((r) => !r.hidden).map((r) => r.dataset.k).join() === 'u1000');
  click($('info').querySelector('[data-mf="all"]'));
  $('mem-q').value = 'lin'; $('mem-q').dispatchEvent(new w.Event('input'));
  check('a search filters the loaded members', $$('#info .row[data-k]').filter((r) => !r.hidden).map((r) => r.dataset.k).join() === 'u43');
  $('mem-q').value = 'turing'; $('mem-q').dispatchEvent(new w.Event('input'));
  await until('server search', () => $$('#mem-found [data-found]').length === 1);
  check('someone beyond the loaded members is found on the server', $('mem-found').textContent.includes('Turing'));
  $('info').hidden = true;
}

// who reacted: the message menu counts the reactions and opens the list, with a tab per reaction
{
  await T.app.openChat('c9');
  const mm = world.dialogs.get('c9').msgs.filter((x) => !x.service).at(-1), d0 = 1767620000;
  mm.reactions = { '👍': 2, '❤': 1 }; mm.reactors = [[42n, '👍', d0], [43n, '👍', d0 + 1], [1000n, '❤', d0 + 2]];
  const pm = T.app.st.msgs.get('c9').byId.get(mm.id); pm.reactions = [{ emoji: '👍', count: 2, chosen: false }, { emoji: '❤', count: 1, chosen: true }];
  T.app.showCtx(mm.id, 10, 10);
  await until('reactors line', () => $('ctx').querySelector('[data-r="reactors"]'));
  check('the menu says how many reacted', /3 (reactions|реакции)/.test($('ctx').querySelector('[data-r="reactors"]').textContent));
  click($('ctx').querySelector('[data-r="reactors"]'));
  await until('reactors list', () => $$('#rx-list [data-k]').length === 3);
  check('the list shows each person with their reaction, me as You', $('rx-list').textContent.includes('Grace') && /You|Вы/.test($('rx-list').textContent));
  click($$('#rx-tabs [data-rx]').find((b) => b.dataset.rx === '👍'));
  await until('thumbs tab', () => $$('#rx-list [data-k]').length === 2);
  check('a reaction tab shows only who chose it', $$('#rx-list [data-k]').every((li) => li.dataset.k !== 'u1000'));
  $('modal').hidden = true;
}

// contacts: sorted by last seen (online first) or by name
await T.app.showSettings('contacts');
await until('contacts list', () => $$('#ct-list .row').length >= 2);
const ctOrder = () => $$('#ct-list .row').map((r) => r.dataset.k).join();
check('contacts by last seen put the online one first', ctOrder().startsWith('u42'));
click($('settings').querySelector('[data-sort="name"]'));
await until('by name', () => $('settings').querySelector('[data-sort="name"].on') && $$('#ct-list .row').length >= 2);
const ctNames = $$('#ct-list .row .name').map((n) => n.textContent);
check('contacts by name are alphabetical', ctNames.join() === [...ctNames].sort((a, b) => a.localeCompare(b)).join() && T.app.prefs.contactSort === 'name');
click($('settings').querySelector('[data-sort="seen"]'));
$('settings').hidden = true;

// send as: in a group where I run a channel, the avatar next to the field picks who writes, and the message goes as that channel
await T.app.openChat('h200');
await until('send-as button', () => !$('send-as').hidden);
click($('send-as'));
await until('send-as list', () => $$('#send-as-pop [data-as]').length === 2);
click($('send-as-pop').querySelector('[data-as="h100"]'));
await until('saved send-as', () => world.defaultSendAs?.h200 === 'h100');
$('text').value = 'от имени канала'; submit($('composer'));
await until('sent as the channel', () => world.dialogs.get('h200').msgs.at(-1)?.text === 'от имени канала');
check('a message in the group goes as the chosen channel', world.dialogs.get('h200').msgs.at(-1).from === 'h100');
click($('send-as'));
await until('send-as list 2', () => $$('#send-as-pop [data-as]').length === 2);
click($('send-as-pop').querySelector('[data-as="u1000"]'));
await until('back to me', () => world.defaultSendAs.h200 === 'u1000');
check('and back to my own account', true);
await T.app.openChat('u42');
check('a private chat has no send-as button', $('send-as').hidden);

// cloud password: change with a wrong then right current password, turn off, set a new one with a hint
const twoStep = async () => { await T.app.showSettings('twostep'); await until('two-step page', () => $('tw-change') || $('tw-on')); };
await twoStep();
check('two-step shows the password as on', !!$('tw-change') && !!$('tw-off'));
click($('tw-change'));
await until('change sheet', () => $('tw-cur'));
$('tw-cur').value = 'wrong'; $('tw-a').value = 'newpass1'; $('tw-b').value = 'newpass1';
click($('modal').querySelector('[data-x="ok"]'));
await until('wrong current', () => $('tw-err').textContent === 'Wrong password', 60000);
check('a wrong current password is refused and nothing changes', dc.password === 'hunter2' && !$('modal').hidden);
$('tw-cur').value = 'hunter2'; click($('modal').querySelector('[data-x="ok"]'));
await until('changed', () => $('modal').hidden && dc.pwV != null, 60000);
check('change the cloud password (SRP verifier made in Blood)', dc.password === undefined && dc.pwSalt1.length === 40);
await until('page again', () => $('tw-off'));
click($('tw-off'));
await until('off sheet', () => $('tw-cur') && !$('tw-a'));
$('tw-cur').value = 'newpass1'; click($('modal').querySelector('[data-x="ok"]'));
await until('removed', () => $('modal').hidden && !dc.hasPassword(), 60000);
check('the new password proves itself and turns two-step off', !dc.hasPassword());
await until('on button', () => $('tw-on'));
click($('tw-on'));
await until('set sheet', () => $('tw-a') && !$('tw-cur'));
$('tw-a').value = 'hunter2'; $('tw-b').value = 'hunter2'; $('tw-hint').value = 'hunter2';
click($('modal').querySelector('[data-x="ok"]'));
check('a hint equal to the password is refused', $('tw-err').textContent.includes('hint'));
$('tw-hint').value = 'the usual'; click($('modal').querySelector('[data-x="ok"]'));
await until('set again', () => $('modal').hidden && dc.hasPassword(), 60000);
await until('hint shown', () => $('tw-change') && $('settings').textContent.includes('the usual'));
check('set a cloud password with a hint', dc.hint === 'the usual');
$('settings').hidden = true;

// passcode lock: set it, lock from the menu, a wrong code, auto-lock when idle, locked on open, then off
await T.app.showSettings('privacy');
await until('passcode row', () => $('settings').querySelector('[data-go="passcode"]'));
click($('settings').querySelector('[data-go="passcode"]'));
await until('passcode page', () => $('pc-on'));
click($('pc-on'));
await until('passcode sheet', () => $('pc-a'));
$('pc-a').value = '12'; $('pc-b').value = '12'; click($('modal').querySelector('[data-x="ok"]'));
check('a passcode under 4 characters is refused', !$('modal').hidden && $('pc-err').textContent.includes('4'));
$('pc-a').value = '2468'; $('pc-b').value = '2469'; click($('modal').querySelector('[data-x="ok"]'));
check('two different codes are refused', !$('modal').hidden && $('pc-err').textContent.includes("don't match"));
$('pc-b').value = '2468'; click($('modal').querySelector('[data-x="ok"]'));
await until('passcode set', () => w.localStorage.getItem('blood-telegram:passcode') && $('pc-off'));
check('the passcode is kept as a salted hash, not the code', !w.localStorage.getItem('blood-telegram:passcode').includes('2468') && !$('menu').querySelector('[data-act="lock"]').hidden);
$('settings').hidden = true;
click($('menu').querySelector('[data-act="lock"]'));
await until('locked', () => !$('lock').hidden);
$('lock-form').elements.code.value = '1111'; $('lock-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until('wrong code', () => $('lock-err').textContent === 'Wrong passcode');
check('a wrong code keeps it locked', !$('lock').hidden);
$('lock-form').elements.code.value = '2468'; $('lock-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until('unlocked', () => $('lock').hidden);
check('the right code unlocks', !T.app.st.locked);
await T.app.showSettings('passcode');
await until('auto-lock', () => $('pc-auto'));
$('pc-auto').value = '1'; $('pc-auto').dispatchEvent(new w.Event('change'));
$('settings').hidden = true;
T.app.st.lastActive = Date.now() - 2 * 60000; T.app.idleTick();
await until('auto-locked', () => !$('lock').hidden);
check('it locks itself after a minute without use', JSON.parse(w.localStorage.getItem('blood-telegram:passcode')).auto === 1);
$('lock-form').elements.code.value = '2468'; $('lock-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until('unlocked 2', () => $('lock').hidden);
$('main').hidden = true;
await import('../web/app.mjs?locked-open');
await until('locked on open', () => !$('lock').hidden);
check('opening the app asks for the passcode before the chats', $('main').hidden);
$('lock-form').elements.code.value = '2468'; $('lock-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until('chats after unlock', () => $('lock').hidden && !$('main').hidden && $$('#chats .row').length > 3);
await T.app.showSettings('passcode');
await until('passcode off button', () => $('pc-off'));
click($('pc-off'));
check('turn the passcode off', !w.localStorage.getItem('blood-telegram:passcode') && $('menu').querySelector('[data-act="lock"]').hidden);
$('settings').hidden = true;

// several accounts: Add account keeps this one signed in, Back returns to it, the menu switches, log out opens the next one
const LS = w.localStorage, accts = () => JSON.parse(LS.getItem('blood-telegram:accounts') || '[]');
const r0 = reloaded;
T.app.renderAccounts();
const menuOk = () => $$('#menu-accounts [data-acct]').map((b) => b.dataset.acct).join() === 'me,add' && $('menu-accounts').textContent.includes('Ada Lovelace');
await until('menu accounts', () => { if (!menuOk()) T.app.renderAccounts(); return menuOk(); }, 5000).catch(() => {});
check('the menu lists this account, ticked, and Add account', menuOk());
click($('menu-accounts').querySelector('[data-acct="add"]'));
check('Add account keeps this session among the others and opens sign-in', reloaded === r0 + 1 && LS.getItem('blood-telegram:session') === null && accts().length === 1 && accts()[0].session.name === 'Ada Lovelace');
$('main').hidden = true; $('login-log').textContent = '';
await import('../web/app.mjs?add-account');
await until('sign-in for a new account', () => !$('login').hidden && !$('login-back').hidden);
click($('login-back'));
check('Back returns to the account already signed in', reloaded === r0 + 2 && JSON.parse(LS.getItem('blood-telegram:session')).name === 'Ada Lovelace' && !accts().length);
$('main').hidden = true;
await import('../web/app.mjs?back-to-account');
await until('chats again after back', () => !$('main').hidden && $$('#chats .row').length > 3);
const cur = JSON.parse(LS.getItem('blood-telegram:session'));
LS.setItem('blood-telegram:accounts', JSON.stringify([{ session: { ...cur, name: 'Второй аккаунт', uid: 'u2000' }, media: {} }]));
T.app.renderAccounts();
check('another account shows in the menu with its name', $('menu-accounts').querySelector('[data-acct="0"]')?.textContent.includes('Второй аккаунт') && !$('menu-accounts').querySelector('[data-acct="add"]') === false);
click($('menu-accounts').querySelector('[data-acct="0"]'));
check('switching makes it active and keeps this one among the others', reloaded === r0 + 3 && JSON.parse(LS.getItem('blood-telegram:session')).name === 'Второй аккаунт' && accts()[0].session.name === 'Ada Lovelace');
$('main').hidden = true;
await import('../web/app.mjs?switched');
await until('chats after switching', () => !$('main').hidden && $$('#chats .row').length > 3);
await until('names settled', () => JSON.parse(LS.getItem('blood-telegram:session')).name === 'Ada Lovelace');
check('the same account signed in twice is kept once', !accts().length);
LS.setItem('blood-telegram:accounts', JSON.stringify([{ session: { ...cur, name: 'Запасной' }, media: {} }]));
click($('menu').querySelector('[data-act="logout"]'));
check('logging out opens the next signed-in account instead of the sign-in screen', reloaded === r0 + 4 && JSON.parse(LS.getItem('blood-telegram:session')).name === 'Запасной' && !accts().length);

console.log(fails.length ? 'APP FAIL' : 'APP OK');
process.exit(fails.length ? 1 : 0);
