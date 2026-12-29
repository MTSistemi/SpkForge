# zt-syno-net — ZeroTier for Synology DSM 7

English | [Italiano](../it/zt-syno-net.md)

zt-syno-net is ZeroTier One, built unmodified from the upstream source, packaged for every
Synology NAS that runs DSM 7: Intel and AMD (x86_64), ARM 64-bit (armv8), ARM 32-bit (armv7) and
Intel Atom 32-bit (i686).

It runs **without root**, depends on **no other package** and **keeps itself running**: no
SimplePermissionManager, no privilege broker, nothing that can stop working on a date.

## Which file

| File | For |
|---|---|
| `zt-syno-net_universal_<version>.spk` | any DSM 7 model; picks the right build at start. Use this if unsure. |
| `zt-syno-net_x86_64_<version>.spk` | Intel and AMD models |
| `zt-syno-net_armv8_<version>.spk` | ARM 64-bit models (Realtek RTD1296/RTD1619B, Marvell Armada 37xx) |
| `zt-syno-net_armv7_<version>.spk` | ARM 32-bit models (Armada 370, 375, 38x and XP, Alpine, Comcerto 2000, Monaco) |
| `zt-syno-net_i686_<version>.spk` | Intel Atom 32-bit models (evansport) |

DSM accepts a file by the platform of the NAS, not by what `uname -m` prints. The home page of
https://spkforge.mtsistemi.it finds the right file from the model. Up to 1.16.2-18 the armv7 file did
not name Armada 370, 375, XP and Comcerto 2000, so DSM refused it on a DS213j, for example.

## Install

1. Coming from the old `zerotier` package (spk7.imnks.com) or from SynoCommunity's `zerotier-one`?
   **Uninstall it first.** Its identity and networks stay on disk and are moved over automatically,
   so the node ID does not change. Running ZeroTier's Docker image (`zerotier/zerotier-synology`)?
   **Stop the container first**: the identity is taken over from `/volume1/docker/zerotier-one`,
   `/volume1/docker/zerotier` or `/var/lib/zerotier-one`. Remove the container afterwards.
2. Package Center > Manual Install > the `.spk`.
3. The wizard asks for a network ID (optional) and, on the **Automatic start and guard** step,
   for your DSM password. DSM needs it to create the one task that runs as root, "zt-syno-net",
   in Task Scheduler. That is all: the task is created and started at once.
4. Authorise the node in your ZeroTier controller.

## Why a root task, and what it does

DSM 7 gives a third-party package neither root execution nor network capabilities: we checked,
DSM rejects the package ("ctrl-script ... should not exist", "tool capabilities should not
exist"). ZeroTier needs `/dev/net/tun` and `CAP_NET_ADMIN`. The "zt-syno-net" task starts a small
guard that:

- every 5 seconds loads the `tun` module and grants `CAP_NET_ADMIN` to the ZeroTier binary, also
  **after every upgrade** (so an upgrade interrupts ZeroTier for a few seconds only);
- moves the identity and networks of an older ZeroTier package, once, as soon as that ZeroTier is
  no longer running. Until then the package does not start: a ZeroTier without the old identity
  would create a new one, and the node would come up under an address its networks do not know.
  If the old ZeroTier is still running, starting the package fails with a message saying so;
- every 30 seconds starts the package when DSM wants it running and it is not;
- deletes its own task and exits when the package has been gone for 30 minutes, because
  `synopkg uninstall` skips the uninstall wizard that would remove it.

When it starts, the guard moves itself to the root cgroup: started from the install wizard it would
otherwise belong to DSM's web server, and stop when that restarts.

The guard's text lives **inside the task**, which DSM keeps root-owned: root never runs a file the
package can modify. Root does not write in the package's directories either: it reads through a
private copy that does not follow links, and the package user does the writing. The one change root
makes to a package file is `setcap`, which refuses symbolic links. Inside the package, an unprivileged supervisor restarts ZeroTier when it stops
or stops answering (it checks both the node status and the network list).

### Leaving a network

The app leaves a network by stopping ZeroTier, forgetting that network and starting ZeroTier again:
the other networks pause for a few seconds. The direct way (`zerotier-cli leave`, or the local API)
is avoided on purpose: with ZeroTier 1.16 on DSM's 4.4 kernel it wedges the daemon until a
restart, so do not use it over SSH either.

### Upgrades

Upgrade from Package Center: the wizard renews the task when the guard changed, and asks for the DSM
password. DSM's automatic updates do not install this package, because it does not declare
`silent_upgrade`. An upgrade from the command line (`synopkg install`) skips the wizard, so the task
keeps the previous guard: install the same version again with Manual Install to renew it.

### Uninstalling

The uninstall wizard removes the task. Identity and networks stay in `/var/packages/zt-syno-net/var`, so a
reinstall keeps the same node ID.

## Use

Over SSH, as an administrator (`sudo`):

```
sudo zerotier-cli info
sudo zerotier-cli join <network-id>
sudo zerotier-cli listnetworks
```

## When it does not start

- `/var/packages/zt-syno-net/var/zt-syno-net.log`: start, supervisor, restarts.
- `/var/log/zt-syno-net-guard.log`: the root guard.
- If Task Scheduler has no "zt-syno-net" task (for example you unticked the box during the
  install), create it by hand: Triggered Task > User-defined script, user `root`, event `Boot-up`,
  then Run. Use the command shown in the install wizard: it copies the launcher to `/run`, checks
  its SHA-256 against this exact build and only then runs it, so root never runs a file the
  package can change. The command changes when the guard changes: after such an upgrade, update the task.
  The automatic creation does all of this for you.
