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
- `tlgen/` — TL schema parser + Blood code generator, written in Blood (checks every id against CRC32)
- `schema/` — api.tl (layer 239) and mtproto.tl from tdesktop, see PROVENANCE.md
- `tgproto.wasm` — `blood build --target wasm32-unknown-unknown --emit cdylib` output (~555 KB, zero imports; includes the full messages.Dialogs decoder)
- `js/check_crypto.mjs` — cross-check of the WASM core against Node's OpenSSL
- `js/tgclient.mjs` — the thin host: WebSocket, randomness, clock; everything else calls into the WASM
- `js/fake_dc.mjs` + `js/check_client.mjs` — offline end-to-end test of tgclient.mjs against a fake DC
- `js/tgflow.mjs` — sign-in sequence (DC migration, code, 2FA), dialogs, send text
- `js/tg.mjs` — CLI for your own machine: `TG_API_ID=… TG_API_HASH=… node js/tg.mjs login`, then `dialogs`, `send-saved "text"`, `code` (newest login code from Telegram's service chat, shown only in your terminal)
- `js/check_login.mjs` — offline test of the whole sign-in flow against the fake DC; `js/check_srp.mjs` — 2FA proof vs an independent implementation
- `js/live_ping.mjs` — live run against Telegram (no account): `node js/live_ping.mjs 2`
- `web/index.html` — the same in a browser (serve the repo root, open /web/)
- `web/app.html` + `app.mjs` + `app.css` — the web client: sign-in (your own api_id/api_hash, phone, code, 2FA) or session import, chat list, history (own messages on the right, photos from any DC, other media as a type/size label), sending, incoming messages live; the session stays in this browser's localStorage
- `js/check_app.mjs` — offline test of the web client in jsdom against the fake DC (sign-in, chats, history, send, pushed message, reload, log out)
- `bench/` — benchmarks against Web A (telegram-tt): chat-list decode about 30× faster, pq factoring 5.5× faster, AES-IGE within ±20%, DH about 1.1× slower, RSA 3.8× slower; core 280 KB gzip vs Web A's MTProto worker 275 KB gzip at the time of the benchmark; with photo and document decoding it is now 1.19 MB (371 KB gzip) (see bench/README.md)
- `js/mock_dc.mjs` — fake data center (server side in Node/OpenSSL/BigInt) that runs the full handshake against the WASM client

## Build and check
```sh
cd tgproto && blood test
blood build --target wasm32-unknown-unknown --emit cdylib -o "$PWD/../tgproto.wasm"   # -o must be absolute
cd .. && node js/check_crypto.mjs tgproto.wasm && node js/mock_dc.mjs tgproto.wasm && node js/check_client.mjs tgproto.wasm \
  && node js/check_srp.mjs tgproto.wasm && node js/check_login.mjs tgproto.wasm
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
1. Older history on scroll, document downloads, read marks, reconnect after network loss
2. Bring the core size back down (photo/document decoding added about 90 KB gzip)
3. Move the remaining JS glue (session loop, tgflow) into Blood where it pays off

The session file gives full access to the account, and none of this crypto has been audited: use a test account first.

License note: this code is original. If code from Web A (telegram-tt) or Web K (tweb) is copied, the result must be GPL-3.0.
