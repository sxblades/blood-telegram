# Schema provenance

Fetched 2026-12-31 from telegramdesktop/tdesktop, branch `dev`:
- `Telegram/SourceFiles/mtproto/scheme/api.tl` (layer 239)
- `Telegram/SourceFiles/mtproto/scheme/mtproto.tl`

Regenerate the Blood code (from the repo root):

```sh
(cd tlgen && blood build -o /tmp/tlgen.exe)
/tmp/tlgen.exe tgproto/tl tgproto.tl tgproto.tl bin:schema/mtproto.tl schema/api.tl
```

`bin:` marks a schema whose `string` fields carry binary data (mapped to `Vec<u8>`).
tlgen checks every constructor id against the CRC32 of its normalized line; the three
known exceptions (ipPortSecret, accessPointRule, help.configSimple) come from mtproto.tl.
