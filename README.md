# blood-telegram

Prototype of a Telegram web client whose protocol core is written in Blood and compiled to WebAssembly.

Status (2026-12-31): crypto core verified against OpenSSL; full TL layer 239 generated and compiling; no network yet.

## Layout
- `tgproto/` — Blood package (Blood 0.0.28)
  - `aes.blood` — AES-256 encrypt/decrypt + IGE (not constant-time)
  - `mtproto.blood` — MTProto 2.0 msg_key, aes_key/aes_iv derivation, auth_key_id, message encryption
  - `tl.blood` — TL primitives (int, long, bytes/string with padding, reader)
  - `main.blood` — `@export` ABI for the browser (`tg_ige`, `tg_msg_key`, `tg_kdf`, `tg_encrypt_message`, `tg_sha1`)
  - `tl/runtime.blood` — TL reader/writer; `tl/gen_*.blood` — generated from `schema/` by `tlgen` (1868 constructors, 736 types, 936 functions)
- `tlgen/` — TL schema parser + Blood code generator, written in Blood (checks every id against CRC32)
- `schema/` — api.tl (layer 239) and mtproto.tl from tdesktop, see PROVENANCE.md
- `tgproto.wasm` — `blood build --target wasm32-unknown-unknown --emit cdylib` output (~490 KB, ~140 KB gzipped, zero imports; includes the full messages.Dialogs decoder)
- `js/check_crypto.mjs` — cross-check of the WASM core against Node's OpenSSL

## Build and check
```sh
cd tgproto && blood test
blood build --target wasm32-unknown-unknown --emit cdylib -o ../tgproto.wasm
cd .. && node js/check_crypto.mjs tgproto.wasm
```

## Next
1. Auth key handshake: req_pq_multi, pq factorization, RSA_PAD, DH (needs modpow over std.bigint)
2. Transport: obfuscated2 + intermediate framing over WebSocket (AES-CTR in Blood, socket in JS)
3. Login (phone + code from the user), dialogs, send text; UI shell
4. Benchmarks against Telegram Web A

License note: this code is original. If code from Web A (telegram-tt) or Web K (tweb) is copied, the result must be GPL-3.0.
