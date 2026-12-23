# zerotier-one for SynoCommunity (spksrc)

English | [Italiano](README.it.md)

This folder is the recipe we contribute to [SynoCommunity/spksrc](https://github.com/SynoCommunity/spksrc),
so ZeroTier reaches every Synology owner through the community package source, not only through
SpkForge. It mirrors the spksrc tree:

| Path | What |
|---|---|
| `cross/zerotier/` | builds ZeroTierOne (client only, MPL-2.0) with Synology's toolchains |
| `spk/zerotier-one/` | the package: service definition, supervisor, CLI wrapper, firewall rule, wizards, DSM app, icon |
| `mk/spksrc.spk/scheduled-task/texts/ita.json` | Italian texts for spksrc's scheduled-task wizard |
| `generate.ts` | regenerates the icon, the EN/IT wizards, the guard launcher and the DSM app from the SpkForge sources |

The recipe is licensed like spksrc (BSD-3-Clause) once merged there.

## Package name

In SynoCommunity the package is **`zerotier-one`**, the name of the upstream program. It is
deliberately different from the two other ZeroTier packages found on Synology NASes:

- `zerotier`: the old community package (spk7.imnks.com, closed in November 2026), whose
  `/var/packages/zerotier` many NASes still have;
- `zt-syno-net`: the SpkForge build of this same code.

With the same name Package Center would offer one as an upgrade of the other, with different
package users. Each of the three hands its node identity over: the guard takes over the identity
and networks of the other two, so a NAS keeps its node ID when it moves between them.

## Why it can be accepted now

SynoCommunity has an open request for ZeroTier since 2016 (issue 2490). A 2018 attempt (PR 3458)
stalled because ZeroTier "must run as root". This package runs nothing as root from the package:

- the service runs as `sc-zerotier-one` (`SERVICE_USER = auto`) with `zerotier-one -U`, under a
  supervisor that restarts it when it exits or stops answering;
- it needs `/dev/net/tun` and `CAP_NET_ADMIN`/`CAP_NET_RAW` on its own binary. DSM 7 gives
  third-party packages no way to get them, so the package uses spksrc's scheduled-task framework
  (`SCHEDULED_TASK_BOOTUP`): its wizard creates, with the admin's password, one boot-up task owned
  by root, `zerotier-one-bootup`. The task runs a small guard, which never writes in the package's
  directories. The guard loads `tun`, grants the capability again after
  every install or upgrade, takes over the identity of a previous ZeroTier package and starts the
  package when DSM wants it running. After an uninstall from the command line, which skips the
  wizard, the guard deletes the task when the package has been gone for 30 minutes;
- no dependency on any other package, no privilege broker, no signature that can expire.

## Build it like SynoCommunity does

The `spksrc recipe` workflow of this repository copies the recipe into a fresh spksrc checkout and
builds it in the official `ghcr.io/synocommunity/spksrc` image for x64, aarch64, armv7 and
evansport (DSM 7.1) and x64 (DSM 7.2). On comcerto2k (DSM 7.1) it checks that the recipe is
refused, because that toolchain's compiler is too old for ZeroTier. By hand, in an spksrc checkout:

```
cp -r contrib/spksrc/cross/zerotier spksrc/cross/
cp -r contrib/spksrc/spk/zerotier-one spksrc/spk/
cp -r contrib/spksrc/mk/. spksrc/mk/
cd spksrc && make setup
make -C cross/zerotier digests
make -C spk/zerotier-one arch-x64-7.2
```

## Tested

On 24/12/2026 the recipe on the scheduled-task framework was tried through Package Center on DSM
7.2.2-72806 (virtual DS723+), with the spksrc x64-7.2 build `zerotier-one_x64-7.2_1.16.2-1.spk`. The
SpkForge build `zt-syno-net` had been uninstalled just before, keeping its data:

- new installation: task `zerotier-one-bootup` created by the wizard, service running 2 seconds after
  the installation as `sc-zerotier-one`; the guard took over the node identity by itself, and the
  network came up with the same address and MAC;
- the DSM app opens and shows the node and its network; the NAS answers to ping over ZeroTier;
- after `kill -9` of the daemon the supervisor starts it again;
- the wizard's password field is not saved in the package's files or in the package logs;
- upgrade (the same SPK installed again): ZeroTier stopped for 9 seconds, same identity, capability
  granted again to the new binary;
- uninstall, keeping the data: package and task removed, identity and networks kept.

Not tried yet: an upgrade to a higher version, a reboot of the NAS, the 32-bit and ARM builds and DSM
7.1 on a real NAS.

The first version of the recipe, which had its own wizard, passed the same three steps on 16/11/2026
on the same system.

## Submitting

Submitted to SynoCommunity, under review: [SynoCommunity/spksrc#7794](https://github.com/SynoCommunity/spksrc/pull/7794).
This folder is where the recipe is developed. When it changes, the pull request branch is updated
from here.
