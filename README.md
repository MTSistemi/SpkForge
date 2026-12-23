# SpkForge

English | [Italiano](README.it.md)

A package source for Synology DSM 7, with a web interface, written from scratch.
Its first package is ZeroTier, built from the latest upstream release.

Public instance: <https://spkforge.mtsistemi.it>. Files and checksums are also in the
[releases](https://github.com/MTSistemi/SpkForge/releases).

## Why

The community source *我不是矿神* (spk7.imnks.com) closed on 2026-11-01, and with it the only
native ZeroTier package for DSM 7. Packages signed with its key also stop starting once that key
expires. See [the design](docs/en/design.md) for the full reasoning, including what "signed" can
and cannot mean on DSM 7.

## Layout

| Path | What |
|---|---|
| `packages/spk` | Read and write SPK archives: INFO, icons, file list, checksums |
| `packages/server` | DSM Package Center endpoint, public and admin API |
| `packages/web` | Web interface, English and Italian |
| `recipes/zt-syno-net` | zt-syno-net: ZeroTier for every DSM 7 CPU ([docs](docs/en/zt-syno-net.md)) |
| `contrib/spksrc` | The same package as a SynoCommunity recipe ([details](contrib/spksrc/README.md)) |
| `tools/manual` | Demo instance, screenshots and PDF manuals |
| `docs/en`, `docs/it` | Documentation |

## Manuals

The user manual and the technical manual are on the **Guide** page of every instance, in English
and Italian, and there as PDF files too. Installation, upgrades, backup and the API are in the
technical manual. The text is in `packages/web/src/guide/guide.json`.

## Development

Requires Node.js 24 or later.

```bash
npm install
npm run check
```

## License

Copyright (C) 2026 MTSistemi.

SpkForge is free software, released under the [GNU Affero General Public License v3.0 or later](LICENSE).
