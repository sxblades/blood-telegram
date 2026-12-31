import zlib from 'node:zlib';
// The account behind FakeDC: users, chats, a channel, messages and files, kept in memory so that
// sending, editing, deleting, forwarding, reactions, read marks, uploads and downloads change it.
// Requests and answers go through tl_codec.mjs (schema/api.tl), not through the Blood code.
import crypto from 'node:crypto';
import { loadSchema, encoder, decoder } from './tl_codec.mjs';

const schema = loadSchema(new URL('../schema/api.tl', import.meta.url).pathname);
export const encode = encoder(schema), decode = decoder(schema);
const rnd = (n) => crypto.randomBytes(n);
const BASE = 1767150000;
export const SELF = 1000n;

const peerTL = (k) => k[0] === 'u' ? { _: 'peerUser', user_id: BigInt(k.slice(1)) } : k[0] === 'c' ? { _: 'peerChat', chat_id: BigInt(k.slice(1)) } : { _: 'peerChannel', channel_id: BigInt(k.slice(1)) };
const bold = (offset, length) => ({ _: 'messageEntityBold', offset, length });

export class FakeWorld {
  constructor(homeDc) {
    this.homeDc = homeDc;
    this.users = new Map([
      [SELF, { first: 'Ada', last: 'Lovelace', hash: 31337n, username: 'ada', phone: '15550100', self: true, about: 'Analytical engine' }],
      [50n, { first: 'Blood Bot', hash: 5050n, username: 'blood_bot', bot: true, botAbout: 'Бот проекта Blood', commands: [['start', 'Начать'], ['help', 'Помощь'], ['ping', 'Проверить связь']] }],
      [52n, { first: 'GIF', hash: 5252n, username: 'gif', bot: true, inline: 'Поиск GIF…' }],
      [51n, { first: 'Weather Bot', hash: 5151n, username: 'weather_bot', bot: true, botAbout: 'Погода в любом городе. Нажмите «Начать».', commands: [['start', 'Начать'], ['now', 'Погода сейчас']] }],
      [44n, { first: 'Alan', last: 'Turing', hash: 4444n, phone: '15550144', status: 'offline' }],
      [42n, { first: 'Grace', hash: 99n, photo: 3001n, status: 'online', about: 'Compilers', username: 'grace_h' }],
      [43n, { first: 'Linus', hash: 98n, status: 'offline' }],
      [777000n, { first: 'Telegram', hash: 5n, verified: true }],
    ]);
    this.chats = new Map([[9n, { title: 'Team', members: 3 }]]);
    this.channels = new Map([
      [100n, { title: 'News', hash: 1234n, broadcast: true, members: 5000, username: 'bloodnews', linked: 300n }],
      [200n, { title: 'Old group', hash: 4321n, megagroup: true, members: 12 }],
      [300n, { title: 'News chat', hash: 3434n, megagroup: true, members: 40, linked: 100n }],
      [400n, { title: 'Blood Dev', hash: 4545n, megagroup: true, forum: true, members: 25 }],
      [500n, { title: 'Blood Weekly', hash: 5656n, broadcast: true, members: 900, username: 'bloodweekly', left: true }],
    ]);
    this.files = new Map(); // id -> { bytes, ref, dc }
    const photo = this.addFile(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), rnd(600 * 1024)]), 2, 555n);
    this.addFile(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), rnd(10 * 1024)]), homeDc, 3001n);
    const pdf = this.addFile(Buffer.concat([Buffer.from('%PDF-1.7\n'), rnd(50 * 1024)]), homeDc, 777n);
    // Linus sends media of every kind: a sticker, a GIF, a video with a thumbnail, a voice message and an album.
    const webp = this.addFile(Buffer.concat([Buffer.from('RIFF'), rnd(2000)]), homeDc, 4001n);
    this.addFile(zlib.gzipSync(Buffer.from(JSON.stringify({ v: '5.5.2', fr: 60, ip: 0, op: 60, w: 512, h: 512, layers: [{ ty: 4, ind: 1, ip: 0, op: 60, st: 0,
      ks: { p: { k: [256, 256] }, r: { a: 1, k: [{ t: 0, s: [0], o: { x: [0.4], y: [0] }, i: { x: [0.6], y: [1] } }, { t: 60, s: [360] }] } },
      shapes: [{ ty: 'rc', p: { k: [0, 0] }, s: { k: [200, 200] }, r: { k: 30 } }, { ty: 'fl', c: { k: [0.9, 0.2, 0.3, 1] }, o: { k: 100 } }] }] }))), homeDc, 4010n);
    const gif = this.addFile(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), rnd(30000)]), homeDc, 4002n);
    const vid = this.addFile(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), rnd(90000)]), homeDc, 4003n); vid.thumb = Buffer.concat([Buffer.from([0xff, 0xd8]), rnd(3000)]);
    const ogg = this.addFile(Buffer.concat([Buffer.from('OggS'), rnd(8000)]), homeDc, 4004n);
    const a1 = this.addFile(Buffer.concat([Buffer.from([0xff, 0xd8]), rnd(5000)]), homeDc, 4005n), a2 = this.addFile(Buffer.concat([Buffer.from([0xff, 0xd8]), rnd(6000)]), homeDc, 4006n);
    this.mediaFiles = { webp, gif, vid, ogg, a1, a2 };
    this.photoBytes = photo.bytes; this.photoRef = photo.ref; this.pdfBytes = pdf.bytes;
    // peer key -> messages, oldest first. from: author key or null (the peer itself / outgoing).
    this.dialogs = new Map([
      ['u42', { msgs: [
        { id: 6, from: 'u1000', text: 'с другого устройства', date: BASE + 6 },
        { id: 7, from: 'u42', text: 'Привет из Blood', date: BASE + 7 },
        { id: 8, out: true, text: 'и тебе привет', date: BASE + 8 },
        { id: 9, from: 'u42', text: 'смотри', date: BASE + 9000, media: this.photoMedia(555n) },
      ], unread: 2, readOut: 8 }],
      ['c9', { msgs: [
        { id: 3, from: 'u43', service: { _: 'messageActionChatCreate', title: 'Team', users: [43n, 1000n] }, date: BASE + 3 },
        { id: 11, from: 'u43', text: 'привет команде', date: BASE + 11 * 60, entities: [bold(0, 6)] },
        { id: 12, from: 'u42', mention: true, text: 'Ada, смотри файл', entities: [{ _: 'messageEntityMentionName', offset: 0, length: 3, user_id: 1000n }], date: BASE + 12 * 60, media: this.docMedia(777n, 'report.pdf', 'application/pdf'), reply: 11 },
        { id: 13, from: 'u43', date: BASE + 13 * 60, poll: { question: 'Когда созвон?', answers: ['Утром', 'Вечером'], votes: [1, 0], chosen: null } },
      ], unread: 1, mentions: 1 }],
      ['h100', { msgs: [
        { id: 1, text: 'Новости дня', date: BASE + 100, views: 120, comments: 2 },
        { id: 2, text: 'Вторая новость https://blood.example/post', date: BASE + 7000, views: 80, reactions: { '👍': 3 }, media: { _: 'messageMediaWebPage', webpage: { _: 'webPage', has_large_media: true, id: 8001n, url: 'https://blood.example/post', display_url: 'blood.example/post', hash: 0, type: 'article', site_name: 'Blood Blog', title: 'Telegram на Blood', description: 'Как переписать клиент' } } },
      ], unread: 2, muted: true }],
      ['h400', { msgs: [
        { id: 2, from: 'u42', service: { _: 'messageActionTopicCreate', title: 'Ядро', icon_color: 0x6FB9F0 }, date: BASE + 2000 },
        { id: 3, from: 'u42', topic: 2, text: 'Собрал wasm', date: BASE + 2100 },
        { id: 4, from: 'u43', topic: 2, reply: 3, text: 'Ура', date: BASE + 2200 },
        { id: 5, from: 'u43', service: { _: 'messageActionTopicCreate', title: 'Дизайн', icon_color: 0xFFD67E }, date: BASE + 2300 },
        { id: 6, from: 'u42', topic: 5, text: 'Новые иконки', date: BASE + 2400 },
        { id: 7, from: 'u43', text: 'Всем привет', date: BASE + 2500 },
      ], unread: 0 }],
      ['u50', { msgs: [
        { id: 30, from: 'u50', text: 'Выберите действие', date: BASE + 50, markup: { _: 'replyInlineMarkup', rows: [
          { _: 'keyboardInlineButtonRow', buttons: [{ _: 'keyboardInlineButton', text: 'Сайт', type: { _: 'inlineButtonTypeUrl', url: 'https://blood.example/' } }, { _: 'keyboardInlineButton', text: 'Нажми', type: { _: 'inlineButtonTypeCallback', data: Buffer.from('press:1') } }] },
          { _: 'keyboardInlineButtonRow', buttons: [{ _: 'keyboardInlineButton', text: 'Код', type: { _: 'inlineButtonTypeCopy', copy_text: 'BLOOD-42' } }] }] } },
        { id: 31, from: 'u50', text: 'Или ответьте кнопкой', date: BASE + 51, markup: { _: 'replyKeyboardMarkup', resize: true, rows: [
          { _: 'keyboardButtonRow', buttons: [{ _: 'keyboardButton', text: 'Да', type: { _: 'buttonTypeDefault' } }, { _: 'keyboardButton', text: 'Нет', type: { _: 'buttonTypeDefault' } }] }] } },
      ], unread: 0 }],
      ['u1000', { msgs: [{ id: 5, date: BASE + 500, media: this.docX(4010n, 'application/x-tgsticker', [{ _: 'documentAttributeSticker', alt: '🎉', stickerset: { _: 'inputStickerSetEmpty' } }, { _: 'documentAttributeImageSize', w: 512, h: 512 }]) }, { id: 10, text: 'заметка себе', date: BASE + 600 }], unread: 0 }],
      ['u43', { msgs: [
        { id: 20, from: 'u43', date: BASE + 20, media: this.docX(4001n, 'image/webp', [{ _: 'documentAttributeSticker', alt: '😀', stickerset: { _: 'inputStickerSetID', id: 9101n, access_hash: 9102n } }, { _: 'documentAttributeImageSize', w: 512, h: 512 }]) },
        { id: 21, from: 'u43', date: BASE + 21, media: this.docX(4002n, 'video/mp4', [{ _: 'documentAttributeAnimated' }, { _: 'documentAttributeVideo', duration: 2, w: 320, h: 240 }]) },
        { id: 22, from: 'u43', date: BASE + 22, text: 'видео', media: this.docX(4003n, 'video/mp4', [{ _: 'documentAttributeVideo', duration: 12, w: 640, h: 360 }], [{ _: 'photoSize', type: 'm', w: 320, h: 180, size: 3002 }]) },
        { id: 23, from: 'u43', date: BASE + 23, media: { ...this.docX(4004n, 'audio/ogg', [{ _: 'documentAttributeAudio', voice: true, duration: 3, waveform: Buffer.from('a0fc28920f', 'hex') }]), voice: true } },
        { id: 24, from: 'u43', date: BASE + 24, grouped: 5555n, media: this.photoMedia(4005n) },
        { id: 25, from: 'u43', date: BASE + 24, grouped: 5555n, text: 'альбом', media: this.photoMedia(4006n) },
      ], unread: 0 }],
      ['u777000', { msgs: [{ id: 30, from: 'u777000', text: 'Login code: 54321. Do not give this code to anyone.', date: BASE + 30 }], unread: 0 }],
      ['h200', { msgs: [{ id: 1, from: 'u43', text: 'архивное сообщение', date: BASE + 50 }], unread: 0, folder: 1 }],
    ]);
    this.nextId = 100; this.channelNext = new Map([['h100', 3], ['h200', 2], ['h300', 4], ['h400', 8], ['h500', 3]]);
    // A public channel I'm not in: readable by its link, not in my chat list.
    this.outside = new Map([['h500', { msgs: [{ id: 1, text: 'Выпуск 1', date: BASE + 30, views: 300 }, { id: 2, text: 'Выпуск 2', date: BASE + 60, views: 250 }], unread: 0 }]]);
    // News's discussion group: the copy of post 1 and two comments under it.
    this.discuss = [{ id: 1, fwd: 'h100', post: 1, text: 'Новости дня', date: BASE + 101 },
      { id: 2, from: 'u42', reply: 1, text: 'Отличная новость', date: BASE + 200 }, { id: 3, from: 'u43', reply: 1, text: 'Согласен', date: BASE + 300 }];
    this.sessions = [
      { hash: 0n, current: true, device: 'Blood Web', platform: 'Web', system: 'Browser', app: 'blood-telegram 0.1', ip: '10.0.0.1', country: 'Ukraine' },
      { hash: 77n, device: 'Pixel 9', platform: 'Android', system: 'Android 16', app: 'Telegram Android 12.0', ip: '10.0.0.2', country: 'Ukraine' },
    ];
    this.contactIds = [42n, 43n];
    this.privacy = new Map(); this.scopes = {}; this.ttl = {};
    this.stickerPacks = [{ id: 9001n, hash: 9002n, title: 'Котики', short: 'cats', emoji: ['😺', '😸'], installed: true }, { id: 9101n, hash: 9102n, title: 'Собачки', short: 'dogs', emoji: ['🐶', '🐕'], installed: false }]; this.blockedSet = new Set();
    this.filters = [{ _: 'dialogFilter', id: 2, title: { _: 'textWithEntities', text: 'Work', entities: [] }, groups: true, pinned_peers: [], include_peers: [{ _: 'inputPeerChat', chat_id: 9n }], exclude_peers: [] }];
    this.dialogs.get('h100').msgs[1].media.webpage.photo = this.photoMedia(555n).photo;
    this.stickerDocs = [this.addFile(Buffer.concat([Buffer.from('RIFF'), rnd(1500)]), homeDc, 5001n), this.addFile(Buffer.concat([Buffer.from('RIFF'), rnd(1600)]), homeDc, 5002n)];
    this.uploads = new Map(); this.log = []; this.sent = []; this.pts = 1; this.ptsLog = [];
    this.dialogs.get('u42').msgs.find((m) => m.id === 7).pinned = true;
  }

  addFile(bytes, dc, id = BigInt('0x' + rnd(7).toString('hex'))) { const f = { bytes, ref: rnd(12), dc, id }; this.files.set(String(id), f); return f; }
  photoMedia(id) {
    const f = this.files.get(String(id));
    return { _: 'messageMediaPhoto', photo: { _: 'photo', id, access_hash: 777n, file_reference: f.ref, date: BASE, dc_id: f.dc,
      sizes: [{ _: 'photoStrippedSize', type: 'i', bytes: Buffer.from([1, 40, 30]) }, { _: 'photoSize', type: 'x', w: 800, h: 600, size: f.bytes.length }] } };
  }
  docMedia(id, name, mime) {
    const f = this.files.get(String(id));
    return { _: 'messageMediaDocument', document: { _: 'document', id, access_hash: 888n, file_reference: f.ref, date: BASE, mime_type: mime, size: BigInt(f.bytes.length), dc_id: f.dc,
      attributes: [{ _: 'documentAttributeFilename', file_name: name }] } };
  }

  pollTL(p) {
    const opt = (i) => Buffer.from([48 + i]);
    return { _: 'messageMediaPoll', poll: { _: 'poll', id: 77n, ...(p.closed ? { closed: true } : {}), ...(p.quiz ? { quiz: true } : {}), ...(p.multiple ? { multiple_choice: true } : {}), ...(p.public ? { public_voters: true } : {}), question: { _: 'textWithEntities', text: p.question, entities: [] },
      answers: p.answers.map((a, i) => ({ _: 'pollAnswer', text: { _: 'textWithEntities', text: a, entities: [] }, option: opt(i) })), hash: 0n },
      results: { _: 'pollResults', results: p.answers.map((a, i) => ({ _: 'pollAnswerVoters', chosen: p.chosen === i, option: opt(i), voters: p.votes[i], recent_voters: [] })), total_voters: p.votes.reduce((x, y) => x + y, 0) } };
  }
  docX(id, mime, attributes, thumbs) {
    const f = this.files.get(String(id));
    return { _: 'messageMediaDocument', document: { _: 'document', id, access_hash: 888n, file_reference: f.ref, date: BASE, mime_type: mime, size: BigInt(f.bytes.length), dc_id: f.dc,
      ...(thumbs ? { thumbs } : {}), attributes } };
  }
  userTL(id) {
    const u = this.users.get(id);
    return { _: 'user', id, access_hash: u.hash, first_name: u.first, ...(u.last ? { last_name: u.last } : {}), ...(u.username ? { username: u.username } : {}),
      ...(u.phone ? { phone: u.phone } : {}), ...(this.contactIds?.includes(id) ? { contact: true } : {}), ...(u.inline ? { bot_inline_placeholder: u.inline } : {}), self: !!u.self, verified: !!u.verified, ...(u.bot ? { bot: true, bot_info_version: 1 } : {}),
      ...(u.photo ? { photo: { _: 'userProfilePhoto', photo_id: u.photo, dc_id: this.homeDc, stripped_thumb: Buffer.from([1, 8, 8]) } } : {}),
      ...(u.status === 'online' ? { status: { _: 'userStatusOnline', expires: BASE + 99999 } } : u.status === 'offline' ? { status: { _: 'userStatusOffline', was_online: BASE - 3600 } } : {}) };
  }
  /// A file's reference changes (as Telegram's do after a while).
  rotateRef(id) { const f = this.files.get(String(id)); f.ref.set(crypto.randomBytes(f.ref.length)); }
  invitesOf(key) { const m = (this.invites ||= new Map()); if (!m.has(key)) m.set(key, [{ _: 'chatInviteExported', permanent: true, link: 'https://t.me/+fake' + key, admin_id: SELF, date: BASE, usage: 3 }]); return m.get(key); }
  /// The admin log ("Recent actions") of a channel: what admins did there, newest last.
  logOf(key) { const m = (this.adminLogs ||= new Map()); if (!m.has(key)) m.set(key, [
    { id: 1n, date: BASE + 100, user_id: 43n, action: { _: 'channelAdminLogEventActionParticipantJoin' } },
    { id: 2n, date: BASE + 200, user_id: SELF, action: { _: 'channelAdminLogEventActionDeleteMessage', message: { _: 'message', id: 3, peer_id: { _: 'peerChannel', channel_id: BigInt(key.slice(1)) }, date: BASE, message: 'спам' } } }]); return m.get(key); }
  logBefore(q) { const c = q.channel || q.peer; if (!c) return null; try { const key = this.keyOf(c); return key[0] === 'h' ? { key, title: this.channels.get(BigInt(key.slice(1)))?.title } : null; } catch { return null; } }
  logAdmin(q, before) {
    if (!before) return;
    const key = before.key, list = this.logOf(key), part = (u, admin) => admin ? { _: 'channelParticipantAdmin', user_id: u, promoted_by: SELF, date: this.now(), admin_rights: { _: 'chatAdminRights', other: true } } : { _: 'channelParticipant', user_id: u, date: BASE };
    const act = ({
      'channels.editTitle': () => ({ _: 'channelAdminLogEventActionChangeTitle', prev_value: before.title || '', new_value: q.title }),
      'messages.toggleNoForwards': () => ({ _: 'channelAdminLogEventActionToggleNoForwards', new_value: q.enabled }),
      'channels.toggleSignatures': () => ({ _: 'channelAdminLogEventActionToggleSignatures', new_value: !!q.signatures_enabled }),
      'channels.togglePreHistoryHidden': () => ({ _: 'channelAdminLogEventActionTogglePreHistoryHidden', new_value: q.enabled }),
      'channels.toggleSlowMode': () => ({ _: 'channelAdminLogEventActionToggleSlowMode', prev_value: 0, new_value: q.seconds }),
      'channels.editAdmin': () => { const on = Object.entries(q.admin_rights).some(([k, v]) => k !== '_' && v === true); return { _: 'channelAdminLogEventActionParticipantToggleAdmin', prev_participant: part(q.user_id.user_id, !on), new_participant: part(q.user_id.user_id, on) }; },
      'messages.setChatAvailableReactions': () => ({ _: 'channelAdminLogEventActionChangeAvailableReactions', prev_value: { _: 'chatReactionsAll' }, new_value: q.available_reactions }),
      'messages.editChatDefaultBannedRights': () => ({ _: 'channelAdminLogEventActionDefaultBannedRights', prev_banned_rights: { _: 'chatBannedRights', until_date: 0 }, new_banned_rights: q.banned_rights }),
      'messages.createForumTopic': () => ({ _: 'channelAdminLogEventActionCreateTopic', topic: { _: 'forumTopic', id: 0, date: this.now(), peer: peerTL(key), title: q.title, icon_color: 0x6FB9F0, top_message: 0, read_inbox_max_id: 0, read_outbox_max_id: 0, unread_count: 0, unread_mentions_count: 0, unread_reactions_count: 0, unread_poll_votes_count: 0, from_id: peerTL('u' + SELF), notify_settings: { _: 'peerNotifySettings' } } }),
    })[q._];
    if (!act) return;
    list.push({ id: BigInt(list.length + 1), date: this.now(), user_id: SELF, action: act() });
  }
  packTL(p) { return { _: 'stickerSet', id: p.id, access_hash: p.hash, title: p.title, short_name: p.short, count: 2, hash: 0, ...(p.installed ? { installed_date: BASE } : {}) }; }
  chatUpdates(key) { return { _: 'updates', updates: [], users: [], chats: [this.chatTL(key)], date: this.now(), seq: 0 }; }
  chatTL(key) {
    const id = BigInt(key.slice(1));
    if (key[0] === 'c') { const c = this.chats.get(id); return { _: 'chat', id, title: c.title, photo: { _: 'chatPhotoEmpty' }, participants_count: (c.users || [SELF, 42n, 43n]).length, date: BASE, version: 1, ...((c.users || [SELF])[0] === SELF ? { creator: true } : {}), ...(c.banned ? { default_banned_rights: c.banned } : {}), ...(c.noforwards ? { noforwards: true } : {}) }; }
    const c = this.channels.get(id);
    return { _: 'channel', id, access_hash: c.hash, title: c.title, photo: { _: 'chatPhotoEmpty' }, date: BASE, broadcast: !!c.broadcast, megagroup: !!c.megagroup, participants_count: c.users ? c.users.length : c.members, ...(c.creator ? { creator: true } : {}), ...(c.username ? { username: c.username } : {}), ...(c.forum ? { forum: true } : {}), ...(c.left ? { left: true } : {}), ...(c.banned ? { default_banned_rights: c.banned } : {}), ...(c.noforwards ? { noforwards: true } : {}), ...(c.signatures ? { signatures: true } : {}) };
  }
  msgTL(peer, m) {
    const base = { id: m.id, peer_id: peerTL(peer), date: m.date, ...(m.out ? { out: true } : {}), ...(m.mention ? { mentioned: true, media_unread: true } : {}), ...(m.pinned ? { pinned: true } : {}), ...(m.from ? { from_id: peerTL(m.from) } : {}) };
    if (m.service) return { _: 'messageService', ...base, action: m.service };
    const reactions = m.reactions && Object.keys(m.reactions).length ? { reactions: { _: 'messageReactions', results: Object.entries(m.reactions).map(([e, n]) =>
      ({ _: 'reactionCount', ...(m.chosen === e ? { chosen_order: 1 } : {}), reaction: { _: 'reactionEmoji', emoticon: e }, count: n })) } } : {};
    const media = m.poll ? { media: this.pollTL(m.poll) } : m.media ? { media: m.media } : {};
    return { _: 'message', ...base, message: m.text || '', ...media, ...(m.viaBot ? { via_bot_id: m.viaBot } : {}), ...(m.markup ? { reply_markup: m.markup } : {}), ...(m.entities ? { entities: m.entities } : {}),
      ...(m.topic ? { reply_to: { _: 'messageReplyHeader', forum_topic: true, reply_to_msg_id: m.reply || m.topic, ...(m.reply && m.reply !== m.topic ? { reply_to_top_id: m.topic } : {}) } } : m.reply ? { reply_to: { _: 'messageReplyHeader', reply_to_msg_id: m.reply, ...(m.replyPeer ? { reply_to_peer_id: peerTL(m.replyPeer) } : {}), ...(m.quote ? { quote: true, quote_text: m.quote, quote_offset: m.quoteOffset || 0 } : {}) } } : {}), ...(m.edit ? { edit_date: m.edit } : {}),
      ...(m.views ? { views: m.views, forwards: 0 } : {}), ...(m.comments !== undefined ? { replies: { _: 'messageReplies', comments: true, replies: m.comments, replies_pts: 1, channel_id: 300n } } : {}), ...(m.grouped ? { grouped_id: m.grouped } : {}), ...(m.fwd ? { fwd_from: { _: 'messageFwdHeader', from_id: peerTL(m.fwd), date: m.date } } : {}), ...(peer === 'u' + SELF ? { saved_peer_id: peerTL(m.fwd || peer) } : {}), ...reactions };
  }
  related(peers, msgs) {
    const users = new Set(), chats = new Set();
    const add = (k) => { if (!k) return; if (k[0] === 'u') users.add(BigInt(k.slice(1))); else chats.add(k); };
    for (const p of peers) add(p);
    for (const [, m] of msgs) { add(m.from); add(m.fwd); }
    users.add(SELF);
    return { users: [...users].filter((u) => this.users.has(u)).map((u) => this.userTL(u)), chats: [...chats].map((c) => this.chatTL(c)) };
  }
  keyOf(p) {
    switch (p._) {
      case 'inputPeerSelf': return 'u' + SELF;
      case 'inputPeerUser': { const u = this.users.get(p.user_id); if (!u || u.hash !== p.access_hash) throw { error: [400, 'PEER_ID_INVALID'] }; return 'u' + p.user_id; }
      case 'inputPeerChat': return 'c' + p.chat_id;
      case 'inputPeerChannel': { const c = this.channels.get(p.channel_id); if (!c || c.hash !== p.access_hash) throw { error: [400, 'CHANNEL_INVALID'] }; return 'h' + p.channel_id; }
      case 'inputChannel': return this.keyOf({ ...p, _: 'inputPeerChannel' });
    }
    throw { error: [400, 'PEER_ID_INVALID'] };
  }
  newId(peer) { if (peer[0] === 'h') { const n = this.channelNext.get(peer); this.channelNext.set(peer, n + 1); return n; } return this.nextId++; }
  now() { return BASE + 100000 + this.nextId; }
  messagesTL(pairs, count) {
    const rel = this.related(pairs.map(([p]) => p), pairs);
    const msgs = pairs.map(([p, m]) => this.msgTL(p, m));
    return count === undefined ? { _: 'messages.messages', messages: msgs, topics: [], ...rel } : { _: 'messages.messagesSlice', count, messages: msgs, topics: [], ...rel };
  }
  newMessageUpdates(peer, m, randomId) {
    const upd = { _: peer[0] === 'h' ? 'updateNewChannelMessage' : 'updateNewMessage', message: this.msgTL(peer, m), pts: 1, pts_count: 1 };
    const rel = this.related([peer], [[peer, m]]);
    return { _: 'updates', updates: [...(randomId !== undefined ? [{ _: 'updateMessageID', id: m.id, random_id: randomId }] : []), upd], ...rel, date: m.date, seq: 0 };
  }
  /// A message that arrives from someone else (tests use this; it is also what getDifference replays).
  incoming(peer, m) { this.ensureDialog(peer).msgs.push(m); this.ensureDialog(peer).unread++; this.logPts(peer, m); return m; }
  /// A channel post the server reports only as "channel too long" in getDifference.
  channelGap(peer, m) { this.ensureDialog(peer).msgs.push(m); this.ensureDialog(peer).unread++; (this.tooLong ||= new Set()).add(peer); this.pts++; return m; }
  logPts(peer, m) { this.pts++; this.ptsLog.push({ pts: this.pts, peer, m }); }
  findMsg(peer, id) { const d = this.dialogs.get(peer); return d && d.msgs.find((m) => m.id === id); }
  ensureDialog(peer) { if (!this.dialogs.has(peer)) this.dialogs.set(peer, { msgs: [], unread: 0 }); return this.dialogs.get(peer); }

  // Returns { result: Buffer } or { error: [code, text] }. ctx: { keyDc, imported }.
  call(q, ctx) {
    if (this.floodNext && this.floodNext.method === q._) { const f = this.floodNext; if (--f.times <= 0) this.floodNext = null; this.floods = (this.floods || 0) + 1; return { error: [420, 'FLOOD_WAIT_' + f.sec] }; }
    try { const before = this.logBefore(q); const r = this.handle(q, ctx); if (!r.error) this.logAdmin(q, before); return r.error ? r : { result: encode(r) }; }
    catch (e) { if (e && e.error) return e; throw e; }
  }

  handle(q, ctx) {
    this.log.push(q._);
    const ok = { _: 'boolTrue' }, affected = { _: 'messages.affectedMessages', pts: 1, pts_count: 1 };
    switch (q._) {
      case 'messages.getDialogs': {
        const folder = q.folder_id || 0;
        const list = [...this.dialogs.entries()].filter(([, d]) => (d.folder || 0) === folder && d.msgs.length)
          .sort((a, b) => (!!b[1].pinned - !!a[1].pinned) || b[1].msgs.at(-1).date - a[1].msgs.at(-1).date);
        const limited = list.slice(0, q.limit);
        const dialogs = limited.map(([k, d]) => ({ _: 'dialog', peer: peerTL(k), top_message: d.msgs.at(-1).id, read_inbox_max_id: d.msgs.at(-1).id - d.unread, read_outbox_max_id: d.readOut || 0,
          ...(d.draft ? { draft: { _: 'draftMessage', message: d.draft, date: this.now() } } : {}), unread_count: d.unread, unread_mentions_count: d.mentions || 0, unread_reactions_count: d.msgs.filter((m) => m.newReaction).length, unread_poll_votes_count: 0, pinned: !!d.pinned,
          notify_settings: { _: 'peerNotifySettings', ...(d.muted ? { mute_until: 2147483647 } : d.unmuted ? { mute_until: 0 } : {}) }, ...(folder ? { folder_id: folder } : {}) }));
        const tops = limited.map(([k, d]) => [k, d.msgs.at(-1)]);
        const rel = this.related(limited.map(([k]) => k), tops);
        return { _: 'messages.dialogs', dialogs, messages: tops.map(([k, m]) => this.msgTL(k, m)), ...rel };
      }
      case 'messages.getHistory': {
        const peer = this.keyOf(q.peer), d = this.dialogs.get(peer) || this.outside.get(peer);
        if (!d) return this.messagesTL([]);
        if (q.offset_date && (q.add_offset | 0) < 0) { // reading forward from a moment: the first messages at or after it, newest first
          const after = d.msgs.filter((m) => m.date >= q.offset_date).sort((x, y) => x.id - y.id).slice(0, q.limit).reverse();
          return this.messagesTL(after.map((m) => [peer, m]), d.msgs.length);
        }
        const older = d.msgs.filter((m) => !q.offset_id || m.id < q.offset_id).reverse().slice(0, q.limit);
        return this.messagesTL(older.map((m) => [peer, m]), d.msgs.length);
      }
      case 'messages.search': case 'messages.searchGlobal': {
        const scope = q._ === 'messages.search' ? [[this.keyOf(q.peer), this.dialogs.get(this.keyOf(q.peer))]] : [...this.dialogs.entries()];
        const hits = [];
        const pinnedOnly = q.filter?._ === 'inputMessagesFilterPinned';
        const want = { inputMessagesFilterPhotoVideo: 'photo', inputMessagesFilterDocument: 'file', inputMessagesFilterUrl: 'url', inputMessagesFilterRoundVoice: 'voice', inputMessagesFilterMusic: 'music', inputMessagesFilterGif: 'gif' }[q.filter?._];
        const kindOf = (m) => {
          const md = m.media; if (/https?:\/\//.test(m.text || '') || md?._ === 'messageMediaWebPage') return 'url';
          if (md?._ === 'messageMediaPhoto') return 'photo';
          if (md?._ !== 'messageMediaDocument') return '';
          const at = md.document.attributes || [], has = (t) => at.find((x) => x._ === t);
          if (has('documentAttributeSticker')) return 'sticker';
          if (has('documentAttributeAnimated')) return 'gif';
          if (has('documentAttributeAudio')) return has('documentAttributeAudio').voice || md.voice ? 'voice' : 'music';
          if (has('documentAttributeVideo')) return has('documentAttributeVideo').round_message || md.round ? 'voice' : 'photo';
          return 'file';
        };
        const fromKey = q.from_id ? this.keyOf(q.from_id) : null;
        for (const [k, d] of scope) for (const m of d?.msgs || []) if (fromKey ? ((m.from || (m.out ? 'u' + SELF : k)) === fromKey && !m.service && (!q.q || (m.text || '').toLowerCase().includes(q.q.toLowerCase()))) : want ? kindOf(m) === want && (!q.q || (m.text || m.media?.document?.attributes?.find((x) => x.file_name)?.file_name || '').toLowerCase().includes(q.q.toLowerCase())) : pinnedOnly ? m.pinned : m.text && m.text.toLowerCase().includes(q.q.toLowerCase())) hits.push([k, m]);
        hits.sort((a, b) => b[1].date - a[1].date);
        return this.messagesTL(hits.slice(0, q.limit));
      }
      case 'messages.getDiscussionMessage': {
        const root = this.discuss.find((m) => m.post === q.msg_id && this.keyOf(q.peer) === 'h100');
        if (!root) return { error: [400, 'MSG_ID_INVALID'] };
        const pairs = [['h300', root]], rel = this.related(['h300', 'h100'], pairs);
        return { _: 'messages.discussionMessage', messages: [this.msgTL('h300', root)], max_id: Math.max(...this.discuss.map((m) => m.id)), unread_count: 0, ...rel };
      }
      case 'messages.getForumTopics': {
        const key = this.keyOf(q.peer), d = this.dialogs.get(key);
        if (!this.channels.get(BigInt(key.slice(1)))?.forum) return { error: [400, 'CHANNEL_FORUM_MISSING'] };
        const topicOf = (m) => m.service?._ === 'messageActionTopicCreate' ? m.id : m.topic || 1;
        const ts = (this.topicState ||= new Map()), stOf = (id) => ts.get(id) || {};
        const roots = [{ id: 1, title: 'General', icon_color: 0x6FB9F0, date: BASE, from: 'u42' }, ...d.msgs.filter((m) => m.service?._ === 'messageActionTopicCreate').map((m) => ({ id: m.id, title: m.service.title, icon_color: m.service.icon_color, date: m.date, from: m.from }))].map((r) => ({ ...r, title: stOf(r.id).title || r.title, closed: !!stOf(r.id).closed, pinned: !!stOf(r.id).pinned }));
        const topics = roots.map((r) => { const top = d.msgs.filter((m) => topicOf(m) === r.id).at(-1); return { r, top }; }).sort((a, b) => (b.r.pinned - a.r.pinned) || (b.top?.date || 0) - (a.top?.date || 0));
        const tops = topics.filter((x) => x.top).map((x) => [key, x.top]);
        return { _: 'messages.forumTopics', count: topics.length, pts: 1, topics: topics.map(({ r, top }) => ({ _: 'forumTopic', id: r.id, date: r.date, peer: peerTL(key), title: r.title, icon_color: r.icon_color, closed: r.closed || undefined, pinned: r.pinned || undefined, top_message: top?.id || r.id,
          read_inbox_max_id: 0, read_outbox_max_id: 0, unread_count: 0, unread_mentions_count: 0, unread_reactions_count: 0, unread_poll_votes_count: 0, from_id: peerTL(r.from), notify_settings: { _: 'peerNotifySettings' } })),
          messages: tops.map(([k, m]) => this.msgTL(k, m)), ...this.related([key], tops) };
      }
      case 'messages.editForumTopic': case 'messages.updatePinnedForumTopic': {
        const key = this.keyOf(q.peer), ts = (this.topicState ||= new Map()), cur = ts.get(q.topic_id) || {};
        if (q._ === 'messages.updatePinnedForumTopic') cur.pinned = q.pinned;
        else { if (q.title) cur.title = q.title; if (q.closed !== undefined) cur.closed = q.closed; }
        ts.set(q.topic_id, cur);
        if (q._ === 'messages.editForumTopic') {
          const m = { id: this.newId(key), from: 'u' + SELF, out: true, topic: q.topic_id, service: { _: 'messageActionTopicEdit', title: q.title || undefined, closed: q.closed }, date: this.now() };
          this.dialogs.get(key).msgs.push(m);
          return this.newMessageUpdates(key, m);
        }
        return { _: 'updates', updates: [], users: [], chats: [], date: this.now(), seq: 0 };
      }
      case 'messages.deleteTopicHistory': {
        const key = this.keyOf(q.peer), d = this.dialogs.get(key), topicOf = (m) => m.service?._ === 'messageActionTopicCreate' ? m.id : m.topic || 1;
        if (q.top_msg_id === 1) return { error: [400, 'TOPIC_ID_INVALID'] };
        // two rounds, like a long topic: the first answer says there is more
        const mine = d.msgs.filter((m) => topicOf(m) === q.top_msg_id);
        const now = mine.length > 1 && !this.topicHalf ? mine.slice(0, Math.ceil(mine.length / 2)) : mine;
        this.topicHalf = now !== mine;
        d.msgs = d.msgs.filter((m) => !now.includes(m));
        this.topicDeletes = (this.topicDeletes || 0) + 1;
        return { _: 'messages.affectedHistory', pts: 1, pts_count: now.length, offset: this.topicHalf ? 1 : 0 };
      }
      case 'messages.createForumTopic': {
        const key = this.keyOf(q.peer), m = { id: this.newId(key), from: 'u' + SELF, out: true, service: { _: 'messageActionTopicCreate', title: q.title, icon_color: q.icon_color ?? 0x6FB9F0 }, date: this.now() };
        this.dialogs.get(key).msgs.push(m);
        return this.newMessageUpdates(key, m, q.random_id);
      }
      case 'messages.getReplies': {
        if (this.keyOf(q.peer) === 'h400') {
          const d = this.dialogs.get('h400'), topicOf = (m) => m.service?._ === 'messageActionTopicCreate' ? m.id : m.topic || 1;
          const list = d.msgs.filter((m) => topicOf(m) === q.msg_id && (!q.offset_id || m.id < q.offset_id)).sort((a, b) => b.id - a.id).slice(0, q.limit);
          return { _: 'messages.channelMessages', pts: 1, count: list.length, messages: list.map((m) => this.msgTL('h400', m)), topics: [], ...this.related(['h400'], list.map((m) => ['h400', m])) };
        }
        const key = this.keyOf(q.peer), root = key === 'h100' ? this.discuss.find((m) => m.post === q.msg_id) : null;
        const list = root ? this.discuss.filter((m) => m.reply === root.id && (!q.offset_id || m.id < q.offset_id)).sort((a, b) => b.id - a.id).slice(0, q.limit) : [];
        return { _: 'messages.channelMessages', pts: 1, count: list.length, messages: list.map((m) => this.msgTL('h300', m)), topics: [], ...this.related(['h300'], list.map((m) => ['h300', m])) };
      }
      case 'messages.sendMessage': {
        if (this.keyOf(q.peer) === 'h300') {
          const m = { id: this.newId('h300'), from: 'u' + SELF, out: true, text: q.message, date: this.now(), reply: q.reply_to?.reply_to_msg_id };
          this.discuss.push(m);
          const root = this.discuss.find((x) => x.id === m.reply), post = root && this.dialogs.get('h100').msgs.find((x) => x.id === root.post);
          if (post) post.comments = (post.comments || 0) + 1;
          return { _: 'updates', updates: [{ _: 'updateMessageID', id: m.id, random_id: q.random_id }, { _: 'updateNewChannelMessage', message: this.msgTL('h300', m), pts: 1, pts_count: 1 }], ...this.related(['h300'], [['h300', m]]), date: m.date, seq: 0 };
        }
        const peer = this.keyOf(q.peer), d = this.ensureDialog(peer);
        if (q.schedule_date) {
          const m = { id: (this.schedNext = (this.schedNext || 0) + 1), out: true, from: 'u' + SELF, text: q.message, date: q.schedule_date, ...(q.entities ? { entities: q.entities } : {}) };
          (d.sched ||= []).push(m);
          return { _: 'updates', updates: [{ _: 'updateNewScheduledMessage', message: this.msgTL(peer, m) }], users: [], chats: [], date: this.now(), seq: 0 };
        }
        const m = { id: this.newId(peer), out: true, text: q.message, date: this.now(), ...(q.send_as ? { from: this.keyOf(q.send_as) } : {}), ...(q.entities ? { entities: q.entities.map((e) => e._ === 'inputMessageEntityMentionName' ? { _: 'messageEntityMentionName', offset: e.offset, length: e.length, user_id: e.user_id.user_id } : e) } : {}), ...(q.reply_to ? { reply: q.reply_to.reply_to_msg_id, ...(q.reply_to.reply_to_peer_id ? { replyPeer: this.keyOf(q.reply_to.reply_to_peer_id) } : {}), ...(q.reply_to.quote_text ? { quote: q.reply_to.quote_text, quoteOffset: q.reply_to.quote_offset } : {}) } : {}) };
        if (peer === 'h400' && m.reply) {
          // In a forum a reply lands in the replied message's topic; replying to a topic's first message starts there.
          const to = d.msgs.find((x) => x.id === m.reply), root = to?.service?._ === 'messageActionTopicCreate';
          m.topic = root ? to.id : to?.topic; if (root) delete m.reply; if (!m.topic) delete m.topic;
        }
        if (q.silent) m.silent = true; if (q.no_webpage) m.noWebpage = true;
        d.msgs.push(m); this.logPts(peer, m); this.sent.push([q.peer._, q.message, q.peer.user_id ?? q.peer.chat_id ?? q.peer.channel_id ?? 0n]);
        if (peer[0] === 'u') return { _: 'updateShortSentMessage', out: true, id: m.id, pts: 1, pts_count: 1, date: m.date };
        return this.newMessageUpdates(peer, m, q.random_id);
      }
      case 'messages.sendMedia': {
        if (q.media._ === 'inputMediaDocument') {
          const peer = this.keyOf(q.peer), d = this.ensureDialog(peer), f = this.files.get(String(q.media.id.id));
          if (!f || !Buffer.from(q.media.id.file_reference).equals(f.ref)) return { error: [400, 'FILE_REFERENCE_EXPIRED'] };
          const m = { id: this.newId(peer), out: true, date: this.now(), media: this.docX(f.id, 'image/webp', [{ _: 'documentAttributeSticker', alt: '😺', stickerset: { _: 'inputStickerSetEmpty' } }]) };
          d.msgs.push(m); this.logPts(peer, m);
          if (this.stickerDocs.some((x) => x.id === f.id)) this.recentIds = [f.id, ...(this.recentIds ||= [5002n]).filter((x) => x !== f.id)];
          return this.newMessageUpdates(peer, m, q.random_id);
        }
        if (q.media._ === 'inputMediaPoll') {
          const peer = this.keyOf(q.peer), d = this.ensureDialog(peer), pl = q.media.poll;
          if (pl.answers.length < 2) return { error: [400, 'POLL_ANSWERS_INVALID'] };
          if (pl.quiz && !q.media.correct_answers?.length) return { error: [400, 'QUIZ_CORRECT_ANSWERS_EMPTY'] };
          const m = { id: this.newId(peer), out: true, date: this.now(), poll: { question: pl.question.text, answers: pl.answers.map((a) => a.text.text), votes: pl.answers.map(() => 0), chosen: null,
            quiz: !!pl.quiz, multiple: !!pl.multiple_choice, public: !!pl.public_voters, correct: q.media.correct_answers?.[0] } };
          d.msgs.push(m); this.logPts(peer, m);
          return this.newMessageUpdates(peer, m, q.random_id);
        }
        if (q.media._ === 'inputMediaGeoPoint' || q.media._ === 'inputMediaContact') {
          const peer = this.keyOf(q.peer), d = this.ensureDialog(peer);
          const media = q.media._ === 'inputMediaGeoPoint'
            ? { _: 'messageMediaGeo', geo: { _: 'geoPoint', lat: q.media.geo_point.lat, long: q.media.geo_point.long, access_hash: 1n } }
            : { _: 'messageMediaContact', phone_number: q.media.phone_number, first_name: q.media.first_name, last_name: q.media.last_name, vcard: '', user_id: [...this.users].find(([, u]) => u.phone === q.media.phone_number.replace(/\D/g, ''))?.[0] || 0n };
          const m = { id: this.newId(peer), out: true, date: this.now(), media };
          d.msgs.push(m); this.logPts(peer, m);
          return this.newMessageUpdates(peer, m, q.random_id);
        }
        const peer = this.keyOf(q.peer), d = this.ensureDialog(peer), up = this.uploads.get(String(q.media.file.id));
        if (!up || up.parts.size !== q.media.file.parts) return { error: [400, 'FILE_PARTS_INVALID'] };
        const bytes = Buffer.concat([...up.parts.keys()].sort((a, b) => a - b).map((i) => up.parts.get(i)));
        const f = this.addFile(bytes, this.homeDc);
        const media0 = q.media._ === 'inputMediaUploadedPhoto' ? this.photoMedia(f.id) : q.media.attributes.some((a) => a._ === 'documentAttributeAudio') ? { ...this.docX(f.id, q.media.mime_type, q.media.attributes), voice: true } : this.docMedia(f.id, q.media.attributes.find((a) => a.file_name)?.file_name || 'file', q.media.mime_type);
        const media = q.media.spoiler ? { ...media0, spoiler: true } : media0;
        const m = { id: this.newId(peer), out: true, text: q.message, date: this.now(), media, ...(q.reply_to ? { reply: q.reply_to.reply_to_msg_id } : {}) };
        d.msgs.push(m); this.logPts(peer, m); this.lastUpload = bytes;
        return this.newMessageUpdates(peer, m, q.random_id);
      }
      case 'upload.saveFilePart': case 'upload.saveBigFilePart': {
        const key = String(q.file_id); if (!this.uploads.has(key)) this.uploads.set(key, { parts: new Map() });
        this.uploads.get(key).parts.set(q.file_part, q.bytes); return ok;
      }
      case 'messages.editMessage': {
        const peer = this.keyOf(q.peer), m = this.findMsg(peer, q.id);
        if (!m) return { error: [400, 'MESSAGE_ID_INVALID'] };
        if (!m.out && m.from !== 'u' + SELF) return { error: [403, 'MESSAGE_AUTHOR_REQUIRED'] };
        if (q.media?._ === 'inputMediaPoll') { if (!m.poll) return { error: [400, 'MEDIA_INVALID'] }; if (q.media.poll.closed) m.poll.closed = true; }
        else if (q.media?._ === 'inputMediaUploadedPhoto' || q.media?._ === 'inputMediaUploadedDocument') {
          if (!m.media || m.poll) return { error: [400, 'MEDIA_PREV_INVALID'] };
          const up = this.uploads.get(String(q.media.file.id)); if (!up || up.parts.size !== q.media.file.parts) return { error: [400, 'FILE_PARTS_INVALID'] };
          const bytes = Buffer.concat([...up.parts.keys()].sort((a, b) => a - b).map((i) => up.parts.get(i))), f = this.addFile(bytes, this.homeDc);
          m.media = q.media._ === 'inputMediaUploadedPhoto' ? this.photoMedia(f.id) : this.docMedia(f.id, q.media.attributes.find((a) => a.file_name)?.file_name || 'file', q.media.mime_type);
          m.text = q.message; this.lastUpload = bytes; this.mediaEdits = (this.mediaEdits || 0) + 1;
        }
        else { m.text = q.message; m.entities = q.entities; }
        m.edit = this.now();
        return { _: 'updates', updates: [{ _: peer[0] === 'h' ? 'updateEditChannelMessage' : 'updateEditMessage', message: this.msgTL(peer, m), pts: 1, pts_count: 1 }], ...this.related([peer], [[peer, m]]), date: m.edit, seq: 0 };
      }
      case 'messages.deleteMessages': {
        for (const [k, d] of this.dialogs) if (k[0] !== 'h') d.msgs = d.msgs.filter((m) => !q.id.includes(m.id));
        this.lastRevoke = q.revoke; return affected;
      }
      case 'channels.deleteMessages': { const d = this.dialogs.get(this.keyOf(q.channel)); d.msgs = d.msgs.filter((m) => !q.id.includes(m.id)); return affected; }
      case 'messages.readHistory': { const d = this.dialogs.get(this.keyOf(q.peer)); if (d) d.unread = 0; return affected; }
      case 'messages.getMessages': case 'channels.getMessages': {
        const want = q.id.map((x) => x.id), pairs = [];
        const scope = q._ === 'channels.getMessages' ? [[this.keyOf(q.channel), this.dialogs.get(this.keyOf(q.channel))]] : [...this.dialogs].filter(([k]) => k[0] !== 'h');
        for (const [k, d] of scope) for (const m of d?.msgs || []) if (want.includes(m.id)) pairs.push([k, m]);
        return this.messagesTL(pairs);
      }
      case 'messages.getUnreadReactions': {
        const key = this.keyOf(q.peer), list = (this.dialogs.get(key)?.msgs || []).filter((m) => m.newReaction).sort((a, b) => a.id - b.id).slice(0, q.limit);
        return this.messagesTL(list.map((m) => [key, m]));
      }
      case 'messages.readReactions': { const d = this.dialogs.get(this.keyOf(q.peer)); for (const m of d?.msgs || []) m.newReaction = false; return affected; }
      case 'messages.getUnreadMentions': {
        const key = this.keyOf(q.peer), list = (this.dialogs.get(key)?.msgs || []).filter((m) => m.mention).sort((a, b) => a.id - b.id).slice(0, q.limit);
        return this.messagesTL(list.map((m) => [key, m]));
      }
      case 'messages.readMessageContents': case 'channels.readMessageContents': {
        const only = q._ === 'channels.readMessageContents' ? this.keyOf(q.channel) : null;
        for (const [k, d] of this.dialogs) {
          if (only ? k !== only : k[0] === 'h') continue;
          for (const m of d.msgs) if (q.id.includes(m.id)) m.mention = false;
          d.mentions = d.msgs.filter((m) => m.mention).length;
        }
        return only ? ok : affected;
      }
      case 'channels.readHistory': { const d = this.dialogs.get(this.keyOf(q.channel)); if (d) d.unread = 0; return ok; }
      case 'messages.forwardMessages': {
        const from = this.keyOf(q.from_peer), to = this.keyOf(q.to_peer), d = this.ensureDialog(to), ups = [];
        q.id.forEach((id, i) => {
          const src = this.findMsg(from, id); if (!src) return;
          const m = { id: this.newId(to), out: true, text: src.text, media: src.media, entities: src.entities, date: this.now(), ...(q.drop_author ? {} : { fwd: src.from || from }) };
          d.msgs.push(m); ups.push({ _: 'updateMessageID', id: m.id, random_id: q.random_id[i] }, { _: to[0] === 'h' ? 'updateNewChannelMessage' : 'updateNewMessage', message: this.msgTL(to, m), pts: 1, pts_count: 1 });
        });
        return { _: 'updates', updates: ups, ...this.related([to, from], d.msgs.map((m) => [to, m])), date: this.now(), seq: 0 };
      }
      case 'channels.getSendAs': {
        const k = this.keyOf(q.peer), list = k === 'h200' ? ['u' + SELF, 'h100'] : ['u' + SELF];
        return { _: 'channels.sendAsPeers', peers: list.map((x) => ({ _: 'sendAsPeer', peer: peerTL(x) })), chats: list.filter((x) => x[0] === 'h').map((x) => this.chatTL(x)), users: [this.userTL(SELF)] };
      }
      case 'messages.saveDefaultSendAs': { (this.defaultSendAs ||= {})[this.keyOf(q.peer)] = this.keyOf(q.send_as); return ok; }
      case 'messages.getMessageReactionsList': {
        const k = this.keyOf(q.peer), m = this.findMsg(k, q.id), want = q.reaction?.emoticon;
        const list = (m?.reactors || []).filter(([, e]) => !want || e === want).slice(0, q.limit);
        return { _: 'messages.messageReactionsList', count: list.length, reactions: list.map(([u, e, d]) => ({ _: 'messagePeerReaction', ...(u === SELF ? { my: true } : {}), peer_id: peerTL('u' + u), date: d, reaction: { _: 'reactionEmoji', emoticon: e } })), chats: [], users: list.map(([u]) => this.userTL(u)) };
      }
      case 'messages.sendReaction': {
        const peer = this.keyOf(q.peer), m = this.findMsg(peer, q.msg_id); m.reactions ||= {};
        if (m.chosen) { m.reactions[m.chosen]--; if (!m.reactions[m.chosen]) delete m.reactions[m.chosen]; m.chosen = null; }
        const e = q.reaction?.[0]?.emoticon; if (e) { m.reactions[e] = (m.reactions[e] || 0) + 1; m.chosen = e; }
        return { _: 'updates', updates: [], users: [], chats: [], date: this.now(), seq: 0 };
      }
      case 'messages.setTyping': (this.actions ||= []).push(q.action._); return ok;
      case 'messages.saveDraft': { const d = this.ensureDialog(this.keyOf(q.peer)); d.draft = q.message || ''; return ok; }
      case 'messages.unpinAllMessages': {
        const k = this.keyOf(q.peer), d = this.dialogs.get(k); let n = 0;
        for (const m of d?.msgs || []) if (m.pinned) { m.pinned = false; n++; }
        this.unpinnedAll = (this.unpinnedAll || 0) + 1;
        return { _: 'messages.affectedHistory', pts: 1, pts_count: n, offset: 0 };
      }
      case 'messages.getPeerSettings': {
        const k = this.keyOf(q.peer), ps = (this.peerSettings ||= new Map()).get(k) || {};
        return { _: 'messages.peerSettings', settings: { _: 'peerSettings', ...ps }, chats: [], users: k[0] === 'u' ? [this.userTL(BigInt(k.slice(1)))] : [] };
      }
      case 'messages.hidePeerSettingsBar': { (this.peerSettings ||= new Map()).delete(this.keyOf(q.peer)); return ok; }
      case 'messages.reportSpam': { const k = this.keyOf(q.peer); (this.reported ||= []).push(k); (this.peerSettings ||= new Map()).delete(k); return ok; }
      case 'messages.updatePinnedMessage': {
        const k = this.keyOf(q.peer), m = this.findMsg(k, q.id); if (!m) return { error: [400, 'MESSAGE_ID_INVALID'] };
        m.pinned = !q.unpin; this.lastPin = { silent: !!q.silent, oneSide: !!q.pm_oneside };
        const upd = k[0] === 'h' ? { _: 'updatePinnedChannelMessages', pinned: !q.unpin, channel_id: BigInt(k.slice(1)), messages: [q.id], pts: 1, pts_count: 1 }
          : { _: 'updatePinnedMessages', pinned: !q.unpin, peer: peerTL(k), messages: [q.id], pts: 1, pts_count: 1 };
        return { _: 'updates', updates: [upd], users: [], chats: [], date: this.now(), seq: 0 };
      }
      case 'messages.getBotCallbackAnswer': { this.lastCallback = Buffer.from(q.data).toString(); return { _: 'messages.botCallbackAnswer', message: 'Нажато: ' + this.lastCallback, cache_time: 0 }; }
      case 'messages.getAvailableReactions': {
        const de = (id) => ({ _: 'documentEmpty', id: BigInt(id) });
        const list = [['👍', 'Thumbs Up'], ['❤', 'Red Heart'], ['🔥', 'Fire'], ['🥰', 'Smiling Face with Hearts'], ['👏', 'Clapping Hands'], ['😁', 'Beaming Face'], ['🤔', 'Thinking Face'], ['🤯', 'Exploding Head'], ['😱', 'Screaming Face'], ['🎉', 'Party Popper'], ['🤩', 'Star-Struck'], ['🙏', 'Folded Hands'], ['🐳', 'Spouting Whale', 'premium'], ['💩', 'Pile of Poo', 'inactive']];
        return { _: 'messages.availableReactions', hash: 0, reactions: list.map(([r, title, flag], i) => ({ _: 'availableReaction', reaction: r, title, ...(flag ? { [flag]: true } : {}), static_icon: de(i), appear_animation: de(i), select_animation: de(i), activate_animation: de(i), effect_animation: de(i) })) };
      }
      case 'messages.getMessageReadParticipants': {
        const k = this.keyOf(q.peer), m = this.findMsg(k, q.msg_id), readers = (m?.readBy || []);
        const head = Buffer.alloc(8); head.writeUInt32LE(0x1cb5c415, 0); head.writeUInt32LE(readers.length, 4);
        return { _raw: Buffer.concat([head, ...readers.map(([u, d]) => encode({ _: 'readParticipantDate', user_id: u, date: d }))]) };
      }
      case 'messages.editChatAdmin': { const c = this.chats.get(q.chat_id); c.admins ||= new Set(); q.is_admin ? c.admins.add(q.user_id.user_id) : c.admins.delete(q.user_id.user_id); return ok; }
      case 'channels.getAdminLog': {
        const key = this.keyOf(q.channel), low = (q.q || '').toLowerCase();
        const list = this.logOf(key).filter((e) => !q.max_id || e.id < q.max_id).filter((e) => !low || JSON.stringify(e.action, (k, v) => typeof v === 'bigint' ? String(v) : v).toLowerCase().includes(low)).slice().reverse().slice(0, q.limit);
        const users = [...new Set(list.flatMap((e) => [e.user_id, e.action.new_participant?.user_id].filter(Boolean)))];
        return { _: 'channels.adminLogResults', events: list.map((e) => ({ _: 'channelAdminLogEvent', ...e })), chats: [this.chatTL(key)], users: users.map((u) => this.userTL(u)) };
      }
      case 'channels.toggleForum': { const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1))); if (!c.megagroup) return { error: [400, 'CHAT_NOT_MEGAGROUP'] }; c.forum = !!q.enabled; return this.chatUpdates(key); }
      case 'messages.migrateChat': {
        const old = this.chats.get(q.chat_id); if (!old) return { error: [400, 'CHAT_ID_INVALID'] };
        const id = 600n + BigInt(this.channels.size), d = this.dialogs.get('c' + q.chat_id);
        this.channels.set(id, { title: old.title, hash: 6060n, megagroup: true, creator: true, users: (old.users || [SELF, 42n, 43n]).slice(), members: (old.users || [SELF, 42n, 43n]).length });
        this.dialogs.set('h' + id, { msgs: [], unread: 0, ...(d ? { folder: d.folder } : {}) }); this.channelNext.set('h' + id, 1);
        if (d) d.msgs.push({ id: this.newId('c' + q.chat_id), from: 'u' + SELF, out: true, service: { _: 'messageActionChatMigrateTo', channel_id: id }, date: this.now() });
        old.migratedTo = id; this.migrated = id;
        return { _: 'updates', updates: [], users: [], chats: [this.chatTL('c' + q.chat_id), this.chatTL('h' + id)], date: this.now(), seq: 0 };
      }
      case 'channels.deleteChannel': { const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1))); if (!c.creator) return { error: [403, 'CHAT_ADMIN_REQUIRED'] }; this.dialogs.delete(key); this.channels.delete(BigInt(key.slice(1))); this.deletedChats = (this.deletedChats || 0) + 1; return { _: 'updates', updates: [], users: [], chats: [], date: this.now(), seq: 0 }; }
      case 'messages.deleteChat': { this.dialogs.delete('c' + q.chat_id); this.chats.delete(q.chat_id); this.deletedChats = (this.deletedChats || 0) + 1; return { _: 'boolTrue' }; }
      case 'channels.getGroupsForDiscussion': return { _: 'messages.chats', chats: [...this.channels].filter(([, c]) => c.megagroup && !c.left).map(([id]) => this.chatTL('h' + id)) };
      case 'channels.setDiscussionGroup': {
        const key = this.keyOf(q.broadcast), c = this.channels.get(BigInt(key.slice(1)));
        if (c.linked) { const old = this.channels.get(c.linked); if (old) delete old.linked; }
        if (q.group._ === 'inputChannelEmpty') delete c.linked; else { const g = BigInt(this.keyOf(q.group).slice(1)); c.linked = g; this.channels.get(g).linked = BigInt(key.slice(1)); }
        return { _: 'boolTrue' };
      }
      case 'messages.setChatAvailableReactions': { const key = this.keyOf(q.peer), c = key[0] === 'c' ? this.chats.get(BigInt(key.slice(1))) : this.channels.get(BigInt(key.slice(1))); c.reactions = q.available_reactions; return this.chatUpdates(key); }
      case 'messages.toggleNoForwards': { const key = this.keyOf(q.peer), c = key[0] === 'c' ? this.chats.get(BigInt(key.slice(1))) : this.channels.get(BigInt(key.slice(1))); c.noforwards = q.enabled; return this.chatUpdates(key); }
      case 'channels.toggleSignatures': { const key = this.keyOf(q.channel); this.channels.get(BigInt(key.slice(1))).signatures = !!q.signatures_enabled; return this.chatUpdates(key); }
      case 'channels.togglePreHistoryHidden': { const key = this.keyOf(q.channel); this.channels.get(BigInt(key.slice(1))).hiddenPrehistory = q.enabled; return this.chatUpdates(key); }
      case 'messages.editChatDefaultBannedRights': {
        const key = this.keyOf(q.peer), c = key[0] === 'c' ? this.chats.get(BigInt(key.slice(1))) : this.channels.get(BigInt(key.slice(1)));
        c.banned = q.banned_rights; return this.chatUpdates(key);
      }
      case 'channels.editAdmin': { const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1))); c.admins ||= new Set(); c.rights ||= new Map(); const on = Object.entries(q.admin_rights).some(([k, v]) => k !== '_' && v === true); const u = q.user_id.user_id; if (on) { c.admins.add(u); c.rights.set(u, { rights: q.admin_rights, rank: q.rank }); } else { c.admins.delete(u); c.rights.delete(u); } this.lastRights = q.admin_rights; this.lastRank = q.rank; return this.chatUpdates(key); }
      case 'channels.exportMessageLink': { const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1))); return { _: 'exportedMessageLink', link: c.username ? `https://t.me/${c.username}/${q.id}` : `https://t.me/c/${key.slice(1)}/${q.id}`, html: '' }; }
      case 'contacts.importContacts': {
        const imported = [], users = [];
        for (const c of q.contacts) {
          const digits = c.phone.replace(/\D/g, '');
          const hit = [...this.users].find(([, u]) => !u.self && u.phone === digits);
          if (!hit) continue;
          const [id, u] = hit; u.first = c.first_name || u.first; u.last = c.last_name || u.last;
          if (!this.contactIds.includes(id)) this.contactIds.push(id);
          imported.push({ _: 'importedContact', user_id: id, client_id: c.client_id }); users.push(this.userTL(id));
        }
        return { _: 'contacts.importedContacts', imported, popular_invites: [], retry_contacts: [], users };
      }
      case 'contacts.addContact': {
        const id = q.id.user_id, u = this.users.get(id); if (!u) return { error: [400, 'CONTACT_ID_INVALID'] };
        u.first = q.first_name; u.last = q.last_name || undefined; if (q.add_phone_privacy_exception) (this.sharedPhone ||= new Set()).add(id);
        if (!this.contactIds.includes(id)) this.contactIds.push(id);
        return { _: 'updates', updates: [], users: [this.userTL(id)], chats: [], date: this.now(), seq: 0 };
      }
      case 'contacts.deleteContacts': { const ids = q.id.map((u) => u.user_id); this.contactIds = this.contactIds.filter((x) => !ids.includes(x)); return { _: 'updates', updates: [], users: [], chats: [], date: this.now(), seq: 0 }; }
      case 'messages.getScheduledHistory': { const k = this.keyOf(q.peer); return this.messagesTL((this.dialogs.get(k)?.sched || []).map((m) => [k, m])); }
      case 'messages.sendScheduledMessages': case 'messages.deleteScheduledMessages': {
        const k = this.keyOf(q.peer), d = this.dialogs.get(k), moved = (d.sched || []).filter((m) => q.id.includes(m.id));
        d.sched = (d.sched || []).filter((m) => !q.id.includes(m.id));
        if (q._ === 'messages.deleteScheduledMessages') return { _: 'updates', updates: [{ _: 'updateDeleteScheduledMessages', peer: peerTL(k), messages: q.id }], users: [], chats: [], date: this.now(), seq: 0 };
        const ups = moved.map((m) => { const n = { ...m, id: this.newId(k), date: this.now() }; d.msgs.push(n); this.logPts(k, n); return this.newMessageUpdates(k, n); });
        return { _: 'updates', updates: ups.flatMap((u) => u.updates), users: ups.flatMap((u) => u.users), chats: ups.flatMap((u) => u.chats), date: this.now(), seq: 0 };
      }
      case 'messages.editChatTitle': case 'channels.editTitle': {
        const key = q.chat_id !== undefined ? 'c' + q.chat_id : this.keyOf(q.channel), id = BigInt(key.slice(1));
        (key[0] === 'c' ? this.chats : this.channels).get(id).title = q.title;
        this.ensureDialog(key).msgs.push({ id: this.newId(key), from: 'u' + SELF, out: true, service: { _: 'messageActionChatEditTitle', title: q.title }, date: this.now() });
        return this.chatUpdates(key);
      }
      case 'messages.editChatAbout': { const key = this.keyOf(q.peer); (key[0] === 'c' ? this.chats : this.channels).get(BigInt(key.slice(1))).about = q.about; return ok; }
      case 'messages.exportChatInvite': {
        const key = this.keyOf(q.peer), list = this.invitesOf(key);
        if (!q.title && !q.expire_date && !q.usage_limit && !q.request_needed) return list[0];
        const inv = { _: 'chatInviteExported', link: `https://t.me/+fake${key}_${list.length}`, admin_id: SELF, date: this.now(), usage: 0, ...(q.title ? { title: q.title } : {}), ...(q.expire_date ? { expire_date: q.expire_date } : {}), ...(q.usage_limit ? { usage_limit: q.usage_limit } : {}), ...(q.request_needed ? { request_needed: true, requested: 0 } : {}) };
        list.push(inv); return inv;
      }
      case 'messages.getExportedChatInvites': { const list = this.invitesOf(this.keyOf(q.peer)).filter((x) => !!x.revoked === !!q.revoked); return { _: 'messages.exportedChatInvites', count: list.length, invites: list, users: [this.userTL(SELF)] }; }
      case 'messages.editExportedChatInvite': {
        const list = this.invitesOf(this.keyOf(q.peer)), inv = list.find((x) => x.link === q.link); if (!inv) return { error: [400, 'INVITE_HASH_EXPIRED'] };
        if (q.revoked) inv.revoked = true;
        if (inv.permanent && q.revoked) { inv.permanent = undefined; const fresh = { _: 'chatInviteExported', permanent: true, link: inv.link + 'r', admin_id: SELF, date: this.now(), usage: 0 }; list.unshift(fresh); return { _: 'messages.exportedChatInviteReplaced', invite: inv, new_invite: fresh, users: [] }; }
        return { _: 'messages.exportedChatInvite', invite: inv, users: [] };
      }
      case 'messages.deleteExportedChatInvite': { const key = this.keyOf(q.peer), list = this.invitesOf(key), i = list.findIndex((x) => x.link === q.link && x.revoked); if (i < 0) return { error: [400, 'INVITE_REVOKED_MISSING'] }; list.splice(i, 1); return { _: 'boolTrue' }; }
      case 'messages.getChatInviteImporters': {
        const key = this.keyOf(q.peer), reqs = (this.joinReqs ||= new Map()).get(key) || [];
        return { _: 'messages.chatInviteImporters', count: reqs.length, importers: reqs.map((r) => ({ _: 'chatInviteImporter', requested: true, user_id: r.user, date: r.date, ...(r.about ? { about: r.about } : {}) })), users: reqs.map((r) => this.userTL(r.user)) };
      }
      case 'messages.hideChatJoinRequest': {
        const key = this.keyOf(q.peer), reqs = (this.joinReqs ||= new Map()).get(key) || [], u = q.user_id.user_id;
        this.joinReqs.set(key, reqs.filter((r) => r.user !== u));
        if (q.approved) { const c = this.channels.get(BigInt(key.slice(1))); c.users ||= [43n, SELF]; if (!c.users.includes(u)) c.users.push(u); }
        return this.chatUpdates(key);
      }
      case 'messages.addChatUser': { const c = this.chats.get(q.chat_id); (c.users ||= [SELF, 42n, 43n]).push(q.user_id.user_id); return { _: 'messages.invitedUsers', updates: this.chatUpdates('c' + q.chat_id), missing_invitees: [] }; }
      case 'channels.inviteToChannel': { const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1))); c.users ||= [43n, SELF]; for (const u of q.users) if (!c.users.includes(u.user_id)) c.users.push(u.user_id); return { _: 'messages.invitedUsers', updates: this.chatUpdates(key), missing_invitees: [] }; }
      case 'channels.editBanned': {
        const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1))), u = q.participant.user_id, r = q.banned_rights;
        c.bans ||= new Map();
        const any = Object.entries(r).some(([k, v]) => k !== '_' && k !== 'until_date' && v === true);
        if (r.view_messages) { c.users = (c.users || [43n, SELF]).filter((x) => x !== u); c.bans.set(u, r); }
        else if (any) c.bans.set(u, r); else c.bans.delete(u);
        return this.chatUpdates(key);
      }
      case 'account.getGlobalPrivacySettings': return { _: 'globalPrivacySettings', ...(this.globalPrivacy ||= { noncontact_peers_paid_stars: 0n, display_gifts_button: true }) };
      case 'account.setGlobalPrivacySettings': { const { _, ...rest } = q.settings; this.globalPrivacy = rest; return { _: 'globalPrivacySettings', ...rest }; }
      case 'account.getPrivacy': case 'account.setPrivacy': {
        const key = q.key._;
        if (q._ === 'account.setPrivacy') this.privacy.set(key, q.rules.map((r) => r._ === 'inputPrivacyValueAllowUsers' ? { _: 'privacyValueAllowUsers', users: r.users.map((u) => u.user_id) }
          : r._ === 'inputPrivacyValueDisallowUsers' ? { _: 'privacyValueDisallowUsers', users: r.users.map((u) => u.user_id) } : { _: r._.replace('inputPrivacyValue', 'privacyValue') }));
        const rules = this.privacy.get(key) || [{ _: key === 'inputPrivacyKeyPhoneNumber' ? 'privacyValueAllowContacts' : 'privacyValueAllowAll' }];
        const ids = rules.flatMap((r) => r.users || []);
        return { _: 'account.privacyRules', rules, chats: [], users: ids.map((id) => this.userTL(id)) };
      }
      case 'contacts.getBlocked': return { _: 'contacts.blocked', blocked: [...this.blockedSet].map((id) => ({ _: 'peerBlocked', peer_id: { _: 'peerUser', user_id: id }, date: this.now() })), chats: [], users: [...this.blockedSet].map((id) => this.userTL(id)) };
      case 'contacts.block': this.blockedSet.add(q.id.user_id); return ok;
      case 'contacts.unblock': this.blockedSet.delete(q.id.user_id); return ok;
      case 'account.checkUsername': {
        if (!/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(q.username)) throw { error: [400, 'USERNAME_INVALID'] };
        return [...this.users.values()].some((u) => !u.self && u.username?.toLowerCase() === q.username.toLowerCase()) ? { _: 'boolFalse' } : ok;
      }
      case 'channels.checkUsername': case 'channels.updateUsername': {
        const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1))), low = q.username.toLowerCase();
        if (q.username && !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(q.username)) return { error: [400, 'USERNAME_INVALID'] };
        const taken = [...this.users.values()].some((u) => u.username?.toLowerCase() === low) || [...this.channels].some(([id, x]) => id !== c && x !== c && x.username?.toLowerCase() === low);
        if (q._ === 'channels.checkUsername') return taken ? { _: 'boolFalse' } : ok;
        if (taken && q.username) return { error: [400, 'USERNAME_OCCUPIED'] };
        c.username = q.username || undefined; return ok;
      }
      case 'account.updateUsername': {
        if ([...this.users.values()].some((u) => !u.self && u.username?.toLowerCase() === q.username.toLowerCase())) throw { error: [400, 'USERNAME_OCCUPIED'] };
        this.users.get(SELF).username = q.username || undefined; return this.userTL(SELF);
      }
      case 'messages.toggleDialogPin': { const d = this.dialogs.get(this.keyOf(q.peer.peer)); d.pinned = !!q.pinned; return ok; }
      case 'folders.editPeerFolders': {
        for (const fp of q.folder_peers) { const d = this.dialogs.get(this.keyOf(fp.peer)); d.folder = fp.folder_id; }
        return { _: 'updates', updates: [], users: [], chats: [], date: this.now(), seq: 0 };
      }
      case 'messages.markDialogUnread': { const d = this.dialogs.get(this.keyOf(q.peer.peer)); d.unread = q.unread ? Math.max(1, d.unread) : 0; d.unreadMark = !!q.unread; return ok; }
      case 'messages.deleteHistory': {
        const k = this.keyOf(q.peer); this.lastRevoke = q.revoke;
        if (q.just_clear) { const d = this.dialogs.get(k); if (d) { d.msgs = []; d.unread = 0; } this.cleared = (this.cleared || 0) + 1; return { _: 'messages.affectedHistory', pts: 1, pts_count: 1, offset: 0 }; }
        this.dialogs.delete(k); return { _: 'messages.affectedHistory', pts: 1, pts_count: 1, offset: 0 };
      }
      case 'channels.deleteHistory': { const k = this.keyOf(q.channel), d = this.dialogs.get(k); if (d) d.msgs = d.msgs.filter((m) => m.id > q.max_id); this.lastRevoke = !!q.for_everyone; this.cleared = (this.cleared || 0) + 1; return { _: 'updates', updates: [], users: [], chats: [], date: this.now(), seq: 0 }; }
      case 'channels.leaveChannel': { this.dialogs.delete(this.keyOf(q.channel)); return { _: 'updates', updates: [], users: [], chats: [], date: this.now(), seq: 0 }; }
      case 'messages.deleteChatUser': if (q.user_id._ === 'inputUser') { const c = this.chats.get(q.chat_id); c.users = (c.users || [SELF, 42n, 43n]).filter((u) => u !== q.user_id.user_id); return this.chatUpdates('c' + q.chat_id); } { this.dialogs.delete('c' + q.chat_id); return { _: 'updates', updates: [], users: [], chats: [], date: this.now(), seq: 0 }; }
      case 'messages.getSavedGifs': return { _: 'messages.savedGifs', hash: 0n, gifs: (this.savedGifIds ||= [4002n]).map((id) => this.docX(id, 'video/mp4', [{ _: 'documentAttributeAnimated' }, { _: 'documentAttributeVideo', duration: 2, w: 320, h: 240 }]).document) };
      case 'messages.saveGif': {
        const ids = (this.savedGifIds ||= [4002n]), id = q.id.id;
        if (!this.files.has(String(id))) return { error: [400, 'DOCUMENT_INVALID'] };
        this.savedGifIds = q.unsave ? ids.filter((x) => x !== id) : [id, ...ids.filter((x) => x !== id)];
        return { _: 'boolTrue' };
      }
      case 'messages.getPollVotes': {
        const peer = this.keyOf(q.peer), m = this.findMsg(peer, q.id), p = m?.poll;
        if (!p?.public) return { error: [400, 'POLL_VOTE_REQUIRED'] };
        const list = p.voters || [];
        return { _: 'messages.votesList', count: list.length, votes: list.map((v) => ({ _: 'messagePeerVote', peer: peerTL('u' + v.user), option: Buffer.from([48 + v.option]), date: v.date })), chats: [], users: list.map((v) => this.userTL(v.user)) };
      }
      case 'messages.sendVote': {
        const peer = this.keyOf(q.peer), m = this.findMsg(peer, q.msg_id); const p = m.poll;
        if (p.chosen !== null) p.votes[p.chosen]--;
        p.chosen = q.options.length ? q.options[0][0] - 48 : null; if (p.chosen !== null) p.votes[p.chosen]++;
        if (p.public) { p.voters = (p.voters || []).filter((v) => v.user !== SELF); if (p.chosen !== null) p.voters.push({ user: SELF, option: p.chosen, date: this.now() }); }
        return { _: 'updates', updates: [{ _: 'updateEditMessage', message: this.msgTL(peer, m), pts: 1, pts_count: 1 }], ...this.related([peer], [[peer, m]]), date: this.now(), seq: 0 };
      }
      case 'contacts.getContacts': return { _: 'contacts.contacts', contacts: this.contactIds.map((id) => ({ _: 'contact', user_id: id, mutual: true })), saved_count: 0, users: this.contactIds.map((id) => this.userTL(id)) };
      case 'messages.createChat': {
        const id = BigInt(10 + this.chats.size), users = q.users.map((u) => u.user_id);
        this.chats.set(id, { title: q.title, members: users.length + 1, users: [SELF, ...users] });
        const d = this.ensureDialog('c' + id); d.msgs.push({ id: this.newId('c' + id), from: 'u' + SELF, service: { _: 'messageActionChatCreate', title: q.title, users }, date: this.now() });
        return { _: 'messages.invitedUsers', updates: { _: 'updates', updates: [], users: users.map((u) => this.userTL(u)), chats: [this.chatTL('c' + id)], date: this.now(), seq: 0 }, missing_invitees: [] };
      }
      case 'channels.createChannel': {
        const id = BigInt(300 + this.channels.size);
        this.channels.set(id, { title: q.title, hash: 5555n + id, broadcast: !!q.broadcast, megagroup: !!q.megagroup, members: 1, about: q.about, creator: true, users: [SELF] });
        this.channelNext.set('h' + id, 2); const d = this.ensureDialog('h' + id);
        d.msgs.push({ id: 1, service: { _: 'messageActionChannelCreate', title: q.title }, date: this.now() });
        return { _: 'updates', updates: [], users: [], chats: [this.chatTL('h' + id)], date: this.now(), seq: 0 };
      }
      case 'messages.getFullChat': {
        const c = this.chats.get(q.chat_id), users = (c.users ||= [SELF, 42n, 43n]);
        return { _: 'messages.chatFull', full_chat: { _: 'chatFull', id: q.chat_id, about: c.about || 'Рабочий чат', notify_settings: { _: 'peerNotifySettings' }, ...(this.ttl['c' + q.chat_id] ? { ttl_period: this.ttl['c' + q.chat_id] } : {}), ...(c.reactions ? { available_reactions: c.reactions } : {}),
          participants: { _: 'chatParticipants', chat_id: q.chat_id, version: 1, participants: users.map((u, i) => i === 0 ? { _: 'chatParticipantCreator', user_id: u } : c.admins?.has(u) ? { _: 'chatParticipantAdmin', user_id: u, inviter_id: users[0], date: BASE } : { _: 'chatParticipant', user_id: u, inviter_id: users[0], date: BASE }) } },
          chats: [this.chatTL('c' + q.chat_id)], users: users.map((u) => this.userTL(u)) };
      }
      case 'channels.getFullChannel': {
        const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1)));
        return { _: 'messages.chatFull', full_chat: { _: 'channelFull', id: BigInt(key.slice(1)), about: c.about || 'Канал новостей', read_inbox_max_id: 0, read_outbox_max_id: 0, unread_count: 0,
          chat_photo: { _: 'photoEmpty', id: 0n }, notify_settings: { _: 'peerNotifySettings' }, bot_info: [], pts: 1, participants_count: c.members, ...(this.ttl[key] ? { ttl_period: this.ttl[key] } : {}), ...(c.slowmode ? { slowmode_seconds: c.slowmode } : {}), ...(c.hiddenPrehistory ? { hidden_prehistory: true } : {}), ...(c.reactions ? { available_reactions: c.reactions } : {}), ...(c.linked ? { linked_chat_id: c.linked } : {}) }, chats: [this.chatTL(key), ...(c.linked ? [this.chatTL('h' + c.linked)] : [])], users: [] };
      }
      case 'channels.getParticipants': {
        const ch = this.channels.get(BigInt(this.keyOf(q.channel).slice(1))), ids = ch.users || [43n, SELF];
        const banP = (u) => ({ _: 'channelParticipantBanned', peer: peerTL('u' + u), kicked_by: SELF, date: BASE, banned_rights: ch.bans.get(u) });
        if (q.filter._ === 'channelParticipantsKicked') { const out = [...(ch.bans || new Map())].filter(([, r]) => r.view_messages).map(([u]) => u); return { _: 'channels.channelParticipants', count: out.length, participants: out.map(banP), chats: [], users: out.map((u) => this.userTL(u)) }; }
        if (q.filter._ === 'channelParticipantsSearch') {
          const qq = q.filter.q.toLowerCase(), hit = [...ids, ...(ch.more || [])].filter((u) => { const x = this.users.get(u); return x && `${x.first} ${x.last || ''} ${x.username || ''}`.toLowerCase().includes(qq); });
          return { _: 'channels.channelParticipants', count: hit.length, participants: hit.map((u) => ({ _: 'channelParticipant', user_id: u, date: BASE })), chats: [], users: hit.map((u) => this.userTL(u)) };
        }
        return { _: 'channels.channelParticipants', count: ids.length + (ch.more?.length || 0), participants: ids.map((u) => ch.bans?.has(u) ? banP(u) : ch.creator && u === SELF ? { _: 'channelParticipantCreator', user_id: u, admin_rights: { _: 'chatAdminRights', add_admins: true } } : ch.admins?.has(u) ? { _: 'channelParticipantAdmin', user_id: u, promoted_by: SELF, date: BASE, admin_rights: ch.rights?.get(u)?.rights || { _: 'chatAdminRights', delete_messages: true }, ...(ch.rights?.get(u)?.rank ? { rank: ch.rights.get(u).rank } : {}) } : { _: 'channelParticipant', user_id: u, date: BASE }), chats: [], users: ids.map((u) => this.userTL(u)) };
      }
      case 'messages.getAllStickers': return { _: 'messages.allStickers', hash: 0n, sets: this.stickerPacks.filter((p) => p.installed).map((p) => this.packTL(p)) };
      case 'messages.getRecentStickers': case 'messages.getFavedStickers': {
        const fav = q._ === 'messages.getFavedStickers', ids = fav ? (this.favedIds ||= []) : (this.recentIds ||= [5002n]);
        const docs = ids.map((id) => { const i = this.stickerDocs.findIndex((f) => f.id === id); const p = this.stickerPacks[0]; return this.docX(id, 'image/webp', [{ _: 'documentAttributeSticker', alt: p.emoji[i] || '😺', stickerset: { _: 'inputStickerSetID', id: p.id, access_hash: p.hash } }, { _: 'documentAttributeImageSize', w: 512, h: 512 }]).document; });
        return fav ? { _: 'messages.favedStickers', hash: 0n, packs: [], stickers: docs } : { _: 'messages.recentStickers', hash: 0n, packs: [], stickers: docs, dates: docs.map(() => this.now()) };
      }
      case 'messages.faveSticker': case 'messages.saveRecentSticker': {
        const id = q.id.id; if (!this.files.has(String(id))) return { error: [400, 'STICKER_ID_INVALID'] };
        const key = q._ === 'messages.faveSticker' ? 'favedIds' : 'recentIds', off = q._ === 'messages.faveSticker' ? q.unfave : q.unsave;
        const ids = (this[key] ||= key === 'recentIds' ? [5002n] : []);
        this[key] = off ? ids.filter((x) => x !== id) : [id, ...ids.filter((x) => x !== id)];
        return { _: 'boolTrue' };
      }
      case 'messages.getSavedDialogs': case 'messages.getSavedHistory': {
        const self = 'u' + SELF, all = this.dialogs.get(self)?.msgs || [], group = (m) => m.fwd || self;
        if (q._ === 'messages.getSavedHistory') { const k = this.keyOf(q.peer); return this.messagesTL(all.filter((m) => group(m) === k).sort((a, b) => b.id - a.id).slice(0, q.limit).map((m) => [self, m])); }
        const tops = new Map(); for (const m of all) { const g = group(m); if (!tops.has(g) || tops.get(g).id < m.id) tops.set(g, m); }
        const list = [...tops.entries()].sort((a, b) => b[1].id - a[1].id).slice(0, q.limit);
        return { _: 'messages.savedDialogs', dialogs: list.map(([g, m]) => ({ _: 'savedDialog', peer: peerTL(g), top_message: m.id })), messages: list.map(([, m]) => this.msgTL(self, m)), ...this.related(list.map(([g]) => g), list.map(([, m]) => [self, m])) };
      }
      case 'messages.getStickers': {
        this.stickerAsks = (this.stickerAsks || 0) + 1;
        const docs = [];
        for (const p of this.stickerPacks) p.emoji.forEach((e, i) => { if (e === q.emoticon) docs.push(this.docX(this.stickerDocs[i].id, 'image/webp', [{ _: 'documentAttributeSticker', alt: e, stickerset: { _: 'inputStickerSetID', id: p.id, access_hash: p.hash } }, { _: 'documentAttributeImageSize', w: 512, h: 512 }]).document); });
        return { _: 'messages.stickers', hash: 0n, stickers: docs };
      }
      case 'messages.getStickerSet': {
        const want = q.stickerset, p = this.stickerPacks.find((x) => want._ === 'inputStickerSetShortName' ? x.short === want.short_name : x.id === want.id);
        if (!p) return { error: [400, 'STICKERSET_INVALID'] };
        return { _: 'messages.stickerSet', set: this.packTL(p), packs: [], keywords: [],
          documents: this.stickerDocs.map((f, i) => this.docX(f.id, 'image/webp', [{ _: 'documentAttributeSticker', alt: p.emoji[i], stickerset: { _: 'inputStickerSetID', id: p.id, access_hash: p.hash } }, { _: 'documentAttributeImageSize', w: 512, h: 512 }]).document) };
      }
      case 'messages.installStickerSet': case 'messages.uninstallStickerSet': {
        const p = this.stickerPacks.find((x) => x.id === q.stickerset.id); if (!p) return { error: [400, 'STICKERSET_INVALID'] };
        p.installed = q._ === 'messages.installStickerSet';
        return p.installed ? { _: 'messages.stickerSetInstallResultSuccess' } : ok;
      }
      case 'messages.searchStickerSets': {
        const low = q.q.toLowerCase();
        return { _: 'messages.foundStickerSets', hash: 0n, sets: this.stickerPacks.filter((p) => p.title.toLowerCase().includes(low) || p.short.includes(low)).map((p) => ({ _: 'stickerSetNoCovered', set: this.packTL(p) })) };
      }
      case 'photos.uploadProfilePhoto': {
        const up = this.uploads.get(String(q.file.id)); const bytes = Buffer.concat([...up.parts.keys()].sort((a, b) => a - b).map((i) => up.parts.get(i)));
        const f = this.addFile(bytes, this.homeDc); this.users.get(SELF).photo = f.id; this.profileUpload = bytes;
        return { _: 'photos.photo', photo: { _: 'photoEmpty', id: f.id }, users: [this.userTL(SELF)] };
      }
      case 'updates.getState': return { _: 'updates.state', pts: this.pts, qts: 0, date: this.now(), seq: 0, unread_count: 0 };
      case 'updates.getDifference': {
        const missed = this.ptsLog.filter((x) => x.pts > q.pts), gaps = [...(this.tooLong || [])]; this.tooLong = new Set();
        if (!missed.length && !gaps.length) return { _: 'updates.differenceEmpty', date: this.now(), seq: 0 };
        const pairs = missed.map((x) => [x.peer, x.m]);
        return { _: 'updates.difference', new_messages: pairs.map(([p, m]) => this.msgTL(p, m)), new_encrypted_messages: [], other_updates: gaps.map((k) => ({ _: 'updateChannelTooLong', channel_id: BigInt(k.slice(1)) })),
          ...this.related([...pairs.map(([p]) => p), ...gaps], pairs), state: { _: 'updates.state', pts: this.pts, qts: 0, date: this.now(), seq: 0, unread_count: 0 } };
      }
      case 'messages.getInlineBotResults': {
        const bot = this.users.get(q.bot.user_id); if (!bot?.inline) return { error: [400, 'BOT_INLINE_DISABLED'] };
        this.inlineAsks = (this.inlineAsks || 0) + 1;
        const qq = q.query.trim(), text = (id, title) => ({ _: 'botInlineResult', id, type: 'article', title, description: `«${qq}»`, send_message: { _: 'botInlineMessageText', message: `${title}: ${qq}` } });
        const results = qq ? [text('a1', 'Котик'), text('a2', 'Пёсик'), { _: 'botInlineMediaResult', id: 'p1', type: 'photo', photo: this.photoMedia(555n).photo, send_message: { _: 'botInlineMessageMediaAuto', message: qq } }] : [];
        return { _: 'messages.botResults', query_id: 4242n, results, cache_time: 60, users: [] };
      }
      case 'messages.sendInlineBotResult': {
        const peer = this.keyOf(q.peer), d = this.ensureDialog(peer), rid = q.id;
        if (q.query_id !== 4242n) return { error: [400, 'QUERY_ID_INVALID'] };
        const m = { id: this.newId(peer), out: true, from: 'u' + SELF, date: this.now(), text: rid === 'p1' ? '' : (rid === 'a1' ? 'Котик' : 'Пёсик') + ': inline', ...(rid === 'p1' ? { media: this.photoMedia(555n) } : {}), viaBot: 52n };
        d.msgs.push(m); this.logPts(peer, m); this.lastInline = rid;
        return this.newMessageUpdates(peer, m, q.random_id);
      }
      case 'contacts.resolveUsername': {
        const name = q.username.toLowerCase();
        for (const [id, u] of this.users) if (u.username?.toLowerCase() === name) return { _: 'contacts.resolvedPeer', peer: peerTL('u' + id), chats: [], users: [this.userTL(id)] };
        for (const [id, c] of this.channels) if (c.username?.toLowerCase() === name) return { _: 'contacts.resolvedPeer', peer: peerTL('h' + id), chats: [this.chatTL('h' + id)], users: [] };
        return { error: [400, 'USERNAME_NOT_OCCUPIED'] };
      }
      case 'channels.joinChannel': {
        const key = this.keyOf(q.channel), c = this.channels.get(BigInt(key.slice(1)));
        if (!c.left) return { error: [400, 'USER_ALREADY_PARTICIPANT'] };
        c.left = false;
        if (this.outside.has(key)) { this.dialogs.set(key, this.outside.get(key)); this.outside.delete(key); }
        return this.chatUpdates(key);
      }
      case 'contacts.search': {
        const s = q.q.toLowerCase(), found = [];
        for (const [id, u] of this.users) if (!u.self && (u.first + ' ' + (u.last || '') + ' ' + (u.username || '')).toLowerCase().includes(s)) found.push('u' + id);
        for (const [id, c] of this.chats) if (c.title.toLowerCase().includes(s)) found.push('c' + id);
        for (const [id, c] of this.channels) if (c.title.toLowerCase().includes(s)) found.push('h' + id);
        const rel = this.related(found, []);
        return { _: 'contacts.found', my_results: found.map(peerTL), results: [], ...rel };
      }
      case 'messages.getSuggestedDialogFilters': {
        const sugg = (id, title, emo, desc, f) => ({ _: 'dialogFilterSuggested', filter: { _: 'dialogFilter', id, title: { _: 'textWithEntities', text: title, entities: [] }, emoticon: emo, ...f, pinned_peers: [], include_peers: [], exclude_peers: [] }, description: desc });
        const list = [sugg(0, 'Непрочитанные', '✅', 'Новые сообщения из всех чатов', { contacts: true, non_contacts: true, groups: true, broadcasts: true, bots: true, exclude_read: true }),
          sugg(0, 'Личные', '👤', 'Только личные сообщения', { contacts: true, non_contacts: true })];
        const head = Buffer.alloc(8); head.writeUInt32LE(0x1cb5c415, 0); head.writeUInt32LE(list.length, 4);
        return { _raw: Buffer.concat([head, ...list.map((x) => encode(x))]) };
      }
      case 'messages.getDialogFilters': return { _: 'messages.dialogFilters', filters: [{ _: 'dialogFilterDefault' }, ...this.filters] };
      case 'messages.updateDialogFilter': {
        this.filters = this.filters.filter((f) => f.id !== q.id);
        if (q.filter) this.filters.push(q.filter);
        this.filters.sort((a, b) => a.id - b.id);
        return ok;
      }
      case 'users.getFullUser': {
        const id = q.id._ === 'inputUserSelf' ? SELF : q.id.user_id, u = this.users.get(id);
        return { _: 'users.userFull', full_user: { _: 'userFull', id, about: u.about || '', settings: { _: 'peerSettings' }, notify_settings: { _: 'peerNotifySettings' }, common_chats_count: 1, ...(this.blockedSet.has(id) ? { blocked: true } : {}), ...(this.ttl['u' + id] ? { ttl_period: this.ttl['u' + id] } : {}), ...(u.birthday ? { birthday: { _: 'birthday', ...u.birthday } } : {}), ...(u.bot ? { bot_info: { _: 'botInfo', user_id: id, description: u.botAbout || '', commands: (u.commands || []).map(([command, description]) => ({ _: 'botCommand', command, description })) } } : {}) }, chats: [], users: [this.userTL(id)] };
      }
      case 'account.updateBirthday': { const u = this.users.get(SELF); u.birthday = q.birthday ? { day: q.birthday.day, month: q.birthday.month, ...(q.birthday.year ? { year: q.birthday.year } : {}) } : null; return { _: 'boolTrue' }; }
      case 'account.updateProfile': { const u = this.users.get(SELF); u.first = q.first_name; u.last = q.last_name; u.about = q.about; return this.userTL(SELF); }
      case 'account.getAuthorizations': return { _: 'account.authorizations', authorization_ttl_days: 180, authorizations: this.sessions.map((s) => ({ _: 'authorization', current: !!s.current, hash: s.hash,
        device_model: s.device, platform: s.platform, system_version: s.system, api_id: 1, app_name: s.app.split(' ').slice(0, -1).join(' '), app_version: s.app.split(' ').at(-1),
        date_created: BASE, date_active: BASE + 1000, ip: s.ip, country: s.country, region: '' })) };
      case 'auth.resetAuthorizations': { this.sessions = this.sessions.filter((s) => s.current); return ok; }
      case 'messages.setHistoryTTL': {
        const key = this.keyOf(q.peer); this.ttl[key] = q.period;
        const sm = { id: this.newId(key), from: 'u' + SELF, out: true, service: { _: 'messageActionSetMessagesTTL', period: q.period }, date: this.now() };
        this.ensureDialog(key).msgs.push(sm);
        return { _: 'updates', updates: [{ _: key[0] === 'h' ? 'updateNewChannelMessage' : 'updateNewMessage', message: this.msgTL(key, sm), pts: 1, pts_count: 1 }], users: [this.userTL(SELF), ...(key[0] === 'u' ? [this.userTL(BigInt(key.slice(1)))] : [])], chats: key[0] === 'u' ? [] : [this.chatTL(key)], date: this.now(), seq: 0 };
      }
      case 'channels.toggleSlowMode': { const key = this.keyOf(q.channel); this.channels.get(BigInt(key.slice(1))).slowmode = q.seconds; return { _: 'updates', updates: [], users: [], chats: [this.chatTL(key)], date: this.now(), seq: 0 }; }
      case 'account.resetAuthorization': { this.sessions = this.sessions.filter((s) => s.hash !== q.hash); return ok; }
      case 'account.getNotifySettings': { const sc = this.scopes[q.peer._] || {}; return { _: 'peerNotifySettings', ...(sc.mute_until ? { mute_until: sc.mute_until } : {}), show_previews: sc.show_previews !== false }; }
      case 'account.updateNotifySettings': if (q.peer._ !== 'inputNotifyPeer') { this.scopes[q.peer._] = { mute_until: q.settings.mute_until || 0, show_previews: q.settings.show_previews !== false }; return ok; } { const d = this.dialogs.get(this.keyOf(q.peer.peer)); if (d) { d.muted = (q.settings.mute_until || 0) > 0; d.unmuted = !d.muted; } this.lastMuteUntil = q.settings.mute_until || 0; return ok; }
      case 'auth.exportAuthorization': {
        if (q.dc_id === ctx.keyDc) return { error: [400, 'DC_ID_INVALID'] };
        const id = BigInt(ctx.fake.exported.size + 1), token = rnd(32); ctx.fake.exported.set(id, token);
        return { _: 'auth.exportedAuthorization', id, bytes: token };
      }
      case 'auth.importAuthorization': {
        if (!ctx.fake.exported.get(q.id)?.equals(q.bytes)) return { error: [400, 'AUTH_BYTES_INVALID'] };
        ctx.fake.exported.delete(q.id); ctx.fake.imported.add(ctx.keyHex);
        return { _: 'auth.authorization', user: this.userTL(SELF) };
      }
      case 'upload.getFile': {
        const loc = q.location; let f;
        if (loc._ === 'inputPhotoFileLocation' || loc._ === 'inputDocumentFileLocation') {
          f = this.files.get(String(loc.id));
          if (!f) return { error: [400, 'LOCATION_INVALID'] };
          if (!Buffer.from(loc.file_reference).equals(f.ref)) return { error: [400, 'FILE_REFERENCE_EXPIRED'] };
        } else if (loc._ === 'inputPeerPhotoFileLocation') { this.keyOf(loc.peer); f = this.files.get(String(loc.photo_id)); if (!f) return { error: [400, 'LOCATION_INVALID'] }; }
        else return { error: [400, 'LOCATION_INVALID'] };
        if (ctx.keyDc !== f.dc) return { error: [303, 'FILE_MIGRATE_' + f.dc] };
        if (f.dc !== this.homeDc && !ctx.fake.imported.has(ctx.keyHex)) return { error: [401, 'AUTH_KEY_UNREGISTERED'] };
        if (q.offset % 4096n || (1 << 20) % q.limit) return { error: [400, 'LIMIT_INVALID'] };
        ctx.fake.fileChunks++;
        const o = Number(q.offset);
        const src = loc.thumb_size && f.thumb ? f.thumb : f.bytes;
        return { _: 'upload.file', type: { _: 'storage.fileUnknown' }, mtime: BASE, bytes: src.subarray(o, o + q.limit) };
      }
    }
    throw new Error('fake world: unexpected request ' + q._);
  }
}
