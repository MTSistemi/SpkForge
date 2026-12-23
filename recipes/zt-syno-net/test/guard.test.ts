// The guard, run for real on Linux with DSM's own tools replaced by stubs.
//
// As a normal user "su" is a stub and the package user is whoever runs the
// tests: this covers the logic. As root (CI runs it so) the package user is a
// real one and su, setcap and chmod are the real thing: this covers what a
// hijacked daemon could try against a guard that runs as root.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardScript } from '../guard.ts';

const LINUX = process.platform === 'linux';
const ROOT = LINUX && process.getuid!() === 0;
const skipLinux = !LINUX && 'needs Linux /proc';
const skipRoot = !ROOT && 'needs root on Linux (npm run test:guard-root)';
const USER = ROOT ? 'zt-guard-test' : LINUX ? spawnSync('id', ['-un'], { encoding: 'utf8' }).stdout.trim() : '';

const PUBLIC = `0123456789:0:${'ab'.repeat(64)}`;
const SECRET = `${PUBLIC}:${'cd'.repeat(64)}`;
const NETWORK = '0123456789abcdef';

interface Bench {
  root: string;
  pkg: string;
  old: string;
  sh(cmd: string): string;
  start(options?: { fast?: boolean }): ChildProcess;
  run(cmd: string, args: string[]): ChildProcess;
  until(what: string, ready: () => boolean, ms?: number): Promise<void>;
  log(): string;
}

async function bench(body: (b: Bench) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'zt-guard-'));
  chmodSync(root, 0o755);
  const pkg = join(root, 'pkg');
  const old = join(root, 'old');
  const daemon = join(pkg, 'target/bin/zerotier-one');
  const sh = (cmd: string) => {
    const r = spawnSync('sh', ['-c', cmd], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${cmd}\n${r.stderr}`);
    return r.stdout;
  };
  const procs: ChildProcess[] = [];
  const run = (cmd: string, args: string[]) => {
    // Its own process group: stopping the guard must stop its children too.
    const p = spawn(cmd, args, { stdio: 'ignore', detached: true });
    procs.push(p);
    return p;
  };
  if (ROOT) sh(`id -u ${USER} >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin ${USER}`);
  sh(`mkdir -p ${pkg}/target/bin ${pkg}/var ${old}/networks.d ${old}/moons.d ${root}/run ${root}/stub ${root}/fake
      touch ${pkg}/INFO ${pkg}/enabled
      cp "$(command -v sleep)" ${daemon}; cp "$(command -v sleep)" ${root}/fake/zerotier-one`);
  writeFileSync(join(old, 'identity.public'), PUBLIC);
  writeFileSync(join(old, 'identity.secret'), SECRET, { mode: 0o600 });
  writeFileSync(join(old, 'networks.d', `${NETWORK}.conf`), 'net');
  writeFileSync(join(old, 'networks.d', `${NETWORK}.local.conf`), 'allowManaged=1');
  if (ROOT) sh(`chown -R ${USER}: ${pkg}/target ${pkg}/var`);
  const stub = (name: string, text: string) => writeFileSync(join(root, 'stub', name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  stub('synopkg', `echo "$*" >> ${root}/synopkg.calls; echo '{"status":"stop"}'`);
  stub('synowebapi', `echo "$*" >> ${root}/webapi.calls`);
  stub('lsmod', 'echo tun');
  for (const t of ['insmod', 'modprobe', 'mknod']) stub(t, 'exit 0');
  if (!ROOT) {
    stub('su', 'shift 3; exec sh "$@"'); // su -s /bin/sh USER -c CMD
    stub('setcap', 'exit 0');
    stub('getcap', 'echo "$1 cap_net_admin,cap_net_raw=ep"');
  }
  const start = ({ fast = false } = {}) => {
    let script = guardScript({ pkg: 'zt-syno-net', user: USER, daemon })
      .replace('PKG_DIR="/var/packages/$PKG"', `PKG_DIR="${pkg}"`)
      .replace(/^OLD_DIRS=.*$/m, `OLD_DIRS="${old}"`)
      .replace(/"\/run\//g, `"${root}/run/`)
      .replace(/^LOG=.*$/m, `LOG="${root}/guard.log"`)
      .replace(/^export PATH=.*$/m, `export PATH=${root}/stub:$PATH`)
      // Never touch the cgroups or the tun device of the machine running the tests.
      .replace(/^for r in \$\(awk.*$/m, '')
      .replace(/^ensure_tun\(\) \{[\s\S]*?^\}$/m, 'ensure_tun() { :; }')
      .replace('    sleep 5\n', '    sleep 0.2\n');
    if (fast) script = script.replace('-gt 360', '-gt 3');
    writeFileSync(join(root, 'guard.sh'), script);
    return run('sh', [join(root, 'guard.sh')]);
  };
  const until = async (what: string, ready: () => boolean, ms = 15000) => {
    const end = Date.now() + ms;
    while (!ready()) {
      if (Date.now() > end) assert.fail(`${what}: not within ${ms} ms\n${log()}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  const log = () => (existsSync(join(root, 'guard.log')) ? readFileSync(join(root, 'guard.log'), 'utf8') : '(no log)');
  try {
    await body({ root, pkg, old, sh, start, run, until, log });
  } finally {
    for (const p of procs) {
      const exited = p.exitCode !== null || p.signalCode !== null;
      const gone = exited ? undefined : new Promise((done) => p.once('exit', done));
      try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* the whole group has ended */ }
      await gone;
    }
    // A child of the guard, killed a moment ago, may still be closing a file here.
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('guard: takes over identity and networks, past a shell that only mentions zerotier-one', { skip: skipLinux }, () => bench(async (b) => {
  b.run('sh', ['-c', 'sleep 20 # cat > /run/zt-syno-net-guard.sh ... zerotier-one-x86_64 ...']);
  writeFileSync(join(b.old, 'networks.d', 'not-a-network.conf'), 'x');
  b.start();
  const secret = join(b.pkg, 'var/identity.secret');
  await b.until('migration', () => existsSync(secret));
  assert.equal(readFileSync(secret, 'utf8'), SECRET);
  assert.equal(statSync(secret).mode & 0o777, 0o600);
  assert.equal(readFileSync(join(b.pkg, 'var/identity.public'), 'utf8'), PUBLIC);
  assert.equal(readFileSync(join(b.pkg, `var/networks.d/${NETWORK}.conf`), 'utf8'), 'net');
  assert.ok(existsSync(join(b.pkg, `var/networks.d/${NETWORK}.local.conf`)));
  assert.ok(!existsSync(join(b.pkg, 'var/networks.d/not-a-network.conf')), 'only network files are taken');
  await b.until('marker removed', () => !existsSync(join(b.root, 'run/zt-syno-net.migrating')));
  await b.until('package started', () => existsSync(join(b.root, 'synopkg.calls')) && /start zt-syno-net/.test(readFileSync(join(b.root, 'synopkg.calls'), 'utf8')));
}));

test('guard: waits for a real zerotier-one to stop, and logs the wait once', { skip: skipLinux }, () => bench(async (b) => {
  const other = b.run(join(b.root, 'fake/zerotier-one'), ['60']);
  await b.until('fake daemon', () => /zerotier-one/.test(readFileSync(`/proc/${other.pid}/comm`, 'utf8')));
  b.start();
  await b.until('wait logged', () => /migration waits/.test(b.log()));
  await settle(1500);
  assert.ok(!existsSync(join(b.pkg, 'var/identity.secret')), 'no migration while the old daemon runs');
  assert.ok(existsSync(join(b.root, 'run/zt-syno-net.migrating')), 'the marker tells the package to wait');
  assert.doesNotMatch(readFileSync(join(b.root, 'synopkg.calls'), 'utf8'), /start /, 'the package is not started meanwhile');
  other.kill('SIGKILL');
  await b.until('migration', () => existsSync(join(b.pkg, 'var/identity.secret')));
  assert.equal(b.log().match(/migration waits/g)!.length, 1);
}));

test('guard: a file that is not an identity is never taken', { skip: skipLinux }, () => bench(async (b) => {
  writeFileSync(join(b.old, 'identity.secret'), 'root:$6$secret:19000:0:99999:7:::\n');
  b.start();
  await b.until('started', () => /guard v\d+ started/.test(b.log()));
  await settle(1500);
  assert.ok(!existsSync(join(b.pkg, 'var/identity.secret')));
  assert.ok(!existsSync(join(b.root, 'run/zt-syno-net.migrating')), 'nothing to migrate: the package may start');
}));

test('guard: deletes its boot-up task once the package is gone, not while its volume is offline', { skip: skipLinux }, () => bench(async (b) => {
  b.sh(`rm -rf ${b.pkg}/target`); // the volume is offline: /var/packages/<pkg> is still there
  await new Promise<void>((done) => b.start({ fast: true }).on('exit', () => done()));
  assert.ok(!existsSync(join(b.root, 'webapi.calls')), 'task kept');
  b.sh(`rm -rf ${b.pkg}`);
  await new Promise<void>((done) => b.start({ fast: true }).on('exit', () => done()));
  assert.match(readFileSync(join(b.root, 'webapi.calls'), 'utf8'), /method=delete version=1 task_name=zt-syno-net/);
}));

test('guard as root: links planted by the package user lead nowhere', { skip: skipRoot }, () => bench(async (b) => {
  const victim = join(b.root, 'victim');
  b.sh(`mkdir -p ${victim}/dir; echo untouched > ${victim}/file; chmod 0644 ${victim}/file; chmod 0755 ${victim}/dir
        su -s /bin/sh ${USER} -c 'ln -s ${victim}/dir ${b.pkg}/var/networks.d; ln -s ${victim}/dir ${b.pkg}/var/moons.d
          ln -s ${victim}/file ${b.pkg}/var/identity.public; ln -s ${victim}/file ${b.pkg}/var/identity.secret.new'`);
  b.start();
  await b.until('a full round', () => /capabilities granted/.test(b.log()));
  await settle(2500);
  assert.equal(b.sh(`ls -A ${victim}/dir`), '', 'nothing written through a linked directory');
  assert.equal(readFileSync(join(victim, 'file'), 'utf8'), 'untouched\n');
  assert.equal(statSync(join(victim, 'file')).mode & 0o777, 0o644);
  assert.equal(statSync(join(victim, 'file')).uid, 0);
}));

test('guard as root: an identity linked to a system file keeps that file as it was', { skip: skipRoot }, () => bench(async (b) => {
  // v6 ran chmod 0600 on whatever identity.secret had become after its check.
  const file = join(b.root, 'system-file');
  writeFileSync(file, 'root:x:0:0\n', { mode: 0o644 });
  b.sh(`ln ${file} ${b.pkg}/var/identity.secret; su -s /bin/sh ${USER} -c 'ln -s ${file} ${b.pkg}/var/identity.public'`);
  b.start();
  await b.until('a full round', () => /capabilities granted/.test(b.log()));
  await settle(2500);
  const st = statSync(file);
  assert.deepEqual([st.uid, st.mode & 0o777, readFileSync(file, 'utf8')], [0, 0o644, 'root:x:0:0\n']);
}));

test('guard as root: gives a restored identity back and grants the capability to a 0700 daemon', { skip: skipRoot }, () => bench(async (b) => {
  const secret = join(b.pkg, 'var/identity.secret');
  writeFileSync(secret, SECRET, { mode: 0o600 }); // written by root
  b.start();
  const uid = Number(b.sh(`id -u ${USER}`));
  await b.until('ownership', () => lstatSync(secret).uid === uid);
  assert.equal(readFileSync(secret, 'utf8'), SECRET);
  const daemon = join(b.pkg, 'target/bin/zerotier-one');
  await b.until('capability', () => existsSync(join(b.root, 'run/zt-syno-net.caps')));
  assert.match(b.sh(`PATH=$PATH:/usr/sbin:/sbin getcap ${daemon}`), /cap_net_admin/);
  assert.equal(statSync(daemon).mode & 0o777, 0o700);
  assert.equal(statSync(daemon).uid, uid);
}));
