# blood-telegram

Prototype of a Telegram web client whose protocol core is written in Blood and compiled to WebAssembly.

Status (2026-12-31): crypto core verified against OpenSSL; full TL layer 239 generated; auth key handshake passes against a mock DC; full client flow (WebSocket + obfuscated2 + handshake + session with salt fix, acks, ping, gzipped rpc_result) passes against an offline fake DC; live ping works against all five production DCs (Dec 31 from the cloud: handshake 1.1–2.1 s, ping 41–231 ms); live sign-in (with DC migration) and the chat list worked on the user's machine; 2FA and sending pass against the fake DC.

## Layout
- `tgproto/` — Blood package (Blood 0.0.28)
  - `aes.blood` — AES-256 encrypt/decrypt + IGE (not constant-time)
  - `mtproto.blood` — MTProto 2.0 msg_key, aes_key/aes_iv derivation, auth_key_id, message encryption
  - `tl.blood` — TL primitives (int, long, bytes/string with padding, reader)
  - `bignum.blood` — Montgomery modpow (32-bit limbs) for RSA and DH
  - `handshake.blood` — req_pq_multi, pq factoring, RSA_PAD, DH, dh_gen_ok check (stateless steps)
  - `keys.blood` — Telegram's RSA keys and DH prime from tdesktop
  - `transport.blood` — obfuscated2 (AES-256-CTR) and intermediate framing for WebSockets, server message decryption
  - `session.blood` — encrypted session: msg_id/seq_no, salts, acks, msg_container, rpc_result, gzip_packed, bad_server_salt/bad_msg resends, new_session_created, pong; kept in a std.hot box behind a handle
  - `api.blood` — initConnection, sendCode/signIn, 2FA (SRP-2048 with PBKDF2-SHA512), dialogs list, sendMessage
  - `main.blood` — `@export` ABI for the host (crypto, handshake, transport, session encrypt/decrypt)
  - `tl/runtime.blood` — TL reader/writer; `tl/gen_*.blood` — generated from `schema/` by `tlgen` (1868 constructors, 736 types, 936 functions)
- `tlgen/` — TL schema parser + Blood code generator, written in Blood (checks every id against CRC32). Types listed in `tlgen/lazy.txt` (made by `tools/lazy_types.py`: types no hand-written code names) are kept as raw bytes and skipped, not read, which keeps the core smaller. Regenerate with `cd tlgen && blood run --release -- ../tgproto/tl tgproto.tl tgproto.tl "lazy:$(cat lazy.txt)" bin:../schema/mtproto.tl ../schema/api.tl`
- `tools/wasm_sizes.mjs` — the biggest functions of a core built with `--symbols`, and code size by group
- `js/check_fuzz.mjs` — random but valid messages of every media and action kind, every update, user and chat, wrapped in real answers: all must decode in place (checks the skipping)
- `schema/` — api.tl (layer 239) and mtproto.tl from tdesktop, see PROVENANCE.md
- `tgproto.wasm` — the core, built with `--release --opt z` (1.32 MB, 415 KB gzip, zero imports); the default optimization is 1.55 MB / 457 KB gzip with AES-IGE about 1.8x faster (17.6 vs 31.9 ms per MB) and the same handshake and JSON speed
- `js/check_crypto.mjs` — cross-check of the WASM core against Node's OpenSSL
- `js/tgclient.mjs` — the thin host: WebSocket, randomness, clock; everything else calls into the WASM
- `js/fake_dc.mjs` + `js/check_client.mjs` — offline end-to-end test of tgclient.mjs against a fake DC
- `js/tgflow.mjs` — sign-in sequence (DC migration, code, 2FA), dialogs, send text
- `js/tg.mjs` — CLI for your own machine: `TG_API_ID=… TG_API_HASH=… node js/tg.mjs login`, then `dialogs`, `send-saved "text"`, `code` (newest login code from Telegram's service chat, shown only in your terminal)
- `js/check_login.mjs` — offline test of the whole sign-in flow against the fake DC; `js/check_srp.mjs` — 2FA proof vs an independent implementation
- `js/live_ping.mjs` — live run against Telegram (no account): `node js/live_ping.mjs 2`
- `web/index.html` — the same in a browser (serve the repo root, open /web/)
- `web/app.html` + `app.mjs` + `app.css` + `ui.mjs` — the web client, laid out like Telegram in the Blood look by default (near-black and crimson, JetBrains Mono, scanlines, square corners and corner brackets; Telegram light and dark themes in Settings): chat list with folders, archive and unread badges, avatars, history with dates, own messages on the right, replies, forwards, formatting (bold, italic, code, links, spoilers), photos from any DC, documents with download, reactions, read checks, typing, live updates, reconnect after a network drop with catch-up (updates.getDifference), pinned message bar, drafts, stickers and GIFs inline, videos with thumbnails, voice and music playback, albums, polls with voting (who voted in public polls, stopping my polls), sticker picker (WebP, WebM, animated .tgs played by web/lottie.mjs), new message / new group / new channel from contacts, group and channel info with members, admin tools (rename, description, a public t.me link with an availability check or private, invite link, add and remove members, deleting a group or channel I own for everyone after a confirmation), profile photo change, link previews, @ mentions with a member picker, voice recording, GIF panel; chat list menu (pin, archive, mark read/unread, mute for 1 h / 8 h / 2 days / forever, clear history (for both sides, or for all members as an admin), add to folder, mark all as read from a folder tab or the archive, delete or leave); selecting several messages to forward or delete; scheduled messages; contacts page with add by phone; adding a user to contacts from their info (with their name and sharing my number), renaming, deleting and blocking from there; forwarding without the author; links to channel posts; pasting pictures; who read a message in small groups; making and dismissing admins, with each right and a custom title in channels and supergroups; group permissions (what every member may send and do), restricting or banning one member and Removed users with unban, with the composer locked for members when messages are off; restrict saving content (no forward, copy or saving there), signed channel posts and chat history for new members; invite links (main, extra with a name, usage limit, expiry or admin approval, revoke and delete) and join requests (approve or dismiss); which reactions a group or channel allows (all, some, none), followed by the message menu; Recent actions (the admin log) with a search; Send without sound and a link preview bar with ✕ to send without the preview; chat folder editor; shared media, files, links and voice in chat info; a photo viewer with arrows, captions and download; all reactions; replies with a quote; bots: a start card with the bot's description and Start in an empty chat, its commands after "/"; inline bots ("@gif cats": results above the field, sent "via @bot"); bot buttons (inline keyboards with links, callbacks and copy, reply keyboards); jump to a date; pinning and unpinning messages, several pinned shown as #n with a tap going to the next older one, a list of all pinned and Unpin all; a Report spam / Add to contacts bar over chats with someone new (reporting can also block, ✕ hides it); drafts kept on the server and shared with other devices; notification defaults for private chats, groups and channels, with exceptions; keyboard shortcuts (Esc, Alt+Up/Down, Ctrl+Up, Ctrl+F, type to write); auto-delete timers, slow mode, terminating all other sessions; service messages in Russian; an attach menu with new polls and quizzes, sharing a location or a contact, and cards for locations, places, contacts and dice; voice messages with a waveform (drawn, recorded and sent), play/pause and seeking; search tabs for chats, media, links, files, music and voice across all chats; chat actions both ways (recording a voice message, sending a photo or file, choosing a sticker); sticker sets: open a set from a sticker or a t.me/addstickers link, add, remove and find sets in Settings; stickers suggested above the field for an emoji typed alone (messages.getStickers), with switches for that and for looping animated stickers; comments under channel posts (count, panel, leaving a comment); a channel's discussion group shown in its info (and a group's linked channel), linked, changed or unlinked by its admin; forum supergroups with a topics list (topics switched on by an admin, a basic group upgraded to a supergroup first), topic views, sending into a topic, creating, renaming, pinning, closing (read-only for members) and deleting topics; Data and storage (automatic download of photos and videos per kind of chat, GIF autoplay) and a Devices page; an "Unread messages" line where unread messages start; unread mentions that stay until seen, with an @ button that goes to each; t.me links and @usernames that open inside the app (chats, posts, sticker sets), public channels and groups readable before joining, with a Join button; a formatting bar for selected text (bold, italic, strike, code, spoiler, link) and Ctrl+B/I/K and Telegram's other format keys; photo spoilers, sent and shown blurred until tapped; new reactions to my messages with a ❤ badge and button; Russian, Ukrainian and English; search in a group by member; Reply privately to a group message; saving a GIF from a message and removing saved GIFs; "last seen" as Telegram says it (just now, minutes ago, today or yesterday at a time) and Russian and Ukrainian plurals; expired file references renewed from the message (messages.getMessages / channels.getMessages) and the download resumed; FLOOD_WAIT handled (short waits waited out and the request sent again, long ones reported with the time) and common server errors in plain words; chat backgrounds; recent emoji; message menu (reply, edit, copy, forward, delete, react); replacing the photo or file of my message while editing it; search for chats, people and messages, search inside a chat; file and photo upload; chat info with mute; settings (profile with name, bio and birthday (shown in contacts' info too), theme light/dark/system, accent color, text size, language ru/en, Enter to send, notifications, privacy (phone number, last seen, profile photo, forwards, calls, group invites, with always/never exceptions), blocked users, username with an availability check, cloud password: set with a hint, change and turn off (the new SRP verifier is made in Blood, the current password proved by SRP), hide read time, archive settings (keep unmuted and folder chats archived, archive and mute new chats from unknown users), active sessions, folders, cache). Sign-in with your own api_id/api_hash or session.json import; a local passcode lock (salted PBKDF2 hash, Lock in the menu, auto-lock after 1 min to 5 h idle, asked before the chats on open; it hides the app but does not encrypt browser storage); up to three accounts (Add account in the menu, switching between them, logging out of one opens the next); everything stays in this browser's localStorage
- `js/check_app.mjs` — offline test of the whole page in jsdom against the fake account (331 checks); `js/check_ui.mjs` — formatting and markdown unit checks
- `web/lottie.mjs` + `js/check_lottie.mjs` — an original small Lottie player for animated (.tgs) stickers on a canvas: shape, null and precomp layers, parents, animated transforms, paths, ellipses, rectangles, fills, strokes, gradients, masks, trim paths and track mattes
- `js/check_features.mjs` — every chat feature of the core end to end against the fake account
- `js/tl_codec.mjs` + `js/fake_world.mjs` — an independent schema-driven TL codec and the in-memory account behind the fake DC
- `bench/` — benchmarks against Web A (telegram-tt): chat-list decode about 30× faster, pq factoring 5.5× faster, AES-IGE within ±20%, DH about 1.1× slower, RSA 3.8× slower; core 280 KB gzip vs Web A's MTProto worker 275 KB gzip at the time of the benchmark; with photo and document decoding it is now 1.16 MB (376 KB gzip) after skipping unused types (see bench/README.md)
- `js/mock_dc.mjs` — fake data center (server side in Node/OpenSSL/BigInt) that runs the full handshake against the WASM client

## Build and check
```sh
cd tgproto && blood test
blood build --target wasm32-unknown-unknown --emit cdylib --release --opt z -o "$PWD/../tgproto.wasm"   # -o must be absolute
cd .. && node js/check_crypto.mjs tgproto.wasm && node js/mock_dc.mjs tgproto.wasm && node js/check_client.mjs tgproto.wasm \
  && node js/check_srp.mjs tgproto.wasm && node js/check_login.mjs tgproto.wasm
node js/check_features.mjs tgproto.wasm && node js/check_ui.mjs
node js/check_app.mjs tgproto.wasm /path/to/node_modules   # any node_modules with jsdom
node js/live_ping.mjs 2        # needs network access to *.web.telegram.org
# behind an HTTPS proxy (HTTPS_PROXY set): NODE_USE_ENV_PROXY=1 node js/live_ping.mjs 2
```

## Run the web client
```sh
python3 -m http.server 8080      # in the repo root
# open http://localhost:8080/web/app.html
```
The page asks for your own api_id and api_hash (my.telegram.org → API development tools), then phone, code and 2FA password. All of it stays in the browser.

Already signed in with `node js/tg.mjs login`? Pick `~/.config/blood-telegram/session.json` under "Import session.json" on the sign-in screen: no code needed. The browser then uses the same auth key as the CLI. "log out" on the page only forgets it in that browser; the session stays active on Telegram's side.

## Next
1. Bring the core size down further: the remaining TL readers and the JSON glue are most of it
2. Fine-grained admin rights, secret chats, calls
3. Per-channel sync with updates.getChannelDifference (today a channel that falls behind reloads its newest 30 messages)

The session file gives full access to the account, and none of this crypto has been audited: use a test account first.

License note: this code is original. If code from Web A (telegram-tt) or Web K (tweb) is copied, the result must be GPL-3.0.
