import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatedFiles, recipeVersion } from '../generate.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'spk', 'zerotier-one', 'src');

test('generated spksrc files are in sync with the SpkForge sources (run contrib/spksrc/generate.ts)', () => {
  for (const [name, expected] of Object.entries(generatedFiles())) {
    const actual = readFileSync(join(SRC, name));
    const wanted = typeof expected === 'string' ? Buffer.from(expected, 'utf8') : Buffer.from(expected);
    assert.ok(actual.equals(wanted), `${name} is stale`);
  }
});

test('the spksrc package depends on no other package and runs as the package user', () => {
  const makefile = readFileSync(join(SRC, '..', 'Makefile'), 'utf8');
  assert.match(makefile, /^SERVICE_USER = auto$/m);
  assert.match(makefile, /^DEPENDS = cross\/zerotier$/m);
  assert.doesNotMatch(makefile, /SPK_DEPENDS|INSTALL_DEP|SimplePermission/i);
  const setup = readFileSync(join(SRC, 'service-setup.sh'), 'utf8');
  assert.ok(setup.includes('SERVICE_COMMAND="/bin/sh ${SYNOPKG_PKGDEST}/bin/zerotier-one-supervise"'), 'runs under the supervisor');
  assert.ok(readFileSync(join(SRC, 'zerotier-one-supervise'), 'utf8').includes('"${DAEMON}" -U "${HOME_DIR}"'));
  assert.ok(setup.includes('/run/zerotier-one.caps') && setup.includes('/run/zerotier-one.migrating'));
  assert.doesNotMatch(setup.replace(/^\s*#.*$/gm, ''), /getcap|setcap/, 'getcap/setcap are root-only on DSM');
  assert.ok(setup.includes('identity.secret" ] && [ ! -r'), 'must refuse to start with an unreadable identity');
  const guard = readFileSync(join(SRC, 'zerotier-one-guard'), 'utf8');
  assert.match(guard, /^PKG_USER="sc-zerotier-one"$/m);
  assert.ok(guard.includes('echo "/var/packages/zerotier-one/target/bin/zerotier-one"'));
  // The framework creates the task and its wizard steps from the one guard file.
  assert.match(makefile, /^SCHEDULED_TASK_BOOTUP = src\/zerotier-one-guard$/m);
  assert.match(makefile, /^SCHEDULED_TASK_DESC_ITA = [^%]+[^.%]$/m, 'the framework adds the final dot');
  assert.deepEqual(readdirSync(join(SRC, 'wizard')).sort(), ['install_uifile', 'install_uifile_ita']);
  for (const file of ['install_uifile', 'install_uifile_ita']) {
    const wizard = JSON.parse(readFileSync(join(SRC, 'wizard', file), 'utf8'));
    assert.equal(wizard.length, 1);
    assert.equal(wizard[0].items[0].subitems[0].key, 'wizard_network_id');
  }
});

test('the Italian steps of the scheduled task framework have every text and placeholder', () => {
  const ita = JSON.parse(readFileSync(join(SRC, '../../../mk/spksrc.spk/scheduled-task/texts/ita.json'), 'utf8'));
  // Keys and placeholders of spksrc's texts/enu.json.
  const wanted: Record<string, string[]> = {
    title: [], manual_title: [], needs: ['{display}', '{user}', '{list}'], at_bootup: ['{name}'], at_shutdown: ['{name}'], and: [],
    root_note: [], untick: [], guard_note: [], checkbox: [], password: [], manual: ['{user}'], event_bootup: [], event_shutdown: [],
    uninstall: ['{list}', '{user}', '{display}'], uninstall_stop: ['{list}', '{user}', '{display}'], manual_save: [], manual_run: [],
  };
  assert.deepEqual(Object.keys(ita).sort(), [...Object.keys(wanted), 'js'].sort());
  for (const [key, marks] of Object.entries(wanted)) for (const m of marks) assert.ok(ita[key].includes(m), `${key} ${m}`);
  assert.deepEqual(Object.keys(ita.js).sort(), ['enter_password', 'guard_not_run', 'not_created', 'press_next', 'wrong_password']);
  for (const key of ['wrong_password', 'not_created', 'guard_not_run']) assert.ok(ita.js[key].includes('{code}'));
});

test('the spksrc package ships the same DSM app, versioned with SPK_VERS-SPK_REV', () => {
  const makefile = readFileSync(join(SRC, '..', 'Makefile'), 'utf8');
  assert.match(makefile, /^DSM_UI_DIR = app$/m);
  assert.match(makefile, /^DSM_APP_NAME = SynoCommunity\.ZeroTierOne\.Instance$/m);
  assert.match(makefile, /chmod 755 \$\(STAGING_DIR\)\/\$\(DSM_UI_DIR\)\/cgi\/api\.cgi/);
  const version = recipeVersion();
  const config = JSON.parse(readFileSync(join(SRC, 'app', 'config'), 'utf8'));
  assert.equal(config['ZtSynoNet.js']['SynoCommunity.ZeroTierOne.Instance'].version, version);
  assert.ok(readFileSync(join(SRC, 'app', 'index.html'), 'utf8').includes(`app.js?v=${version}`));
  assert.ok(readFileSync(join(SRC, 'app', 'cgi', 'api.cgi'), 'utf8').includes('authenticate.cgi'));
});

test('zerotier-one has its own name everywhere and takes over the other ZeroTier packages', () => {
  const makefile = readFileSync(join(SRC, '..', 'Makefile'), 'utf8');
  assert.match(makefile, /^SPK_NAME = zerotier-one$/m);
  // Nothing of the SpkForge build's name may leak into the SynoCommunity package
  // (paths, task, app ids): Package Center would mix the two up.
  for (const [name, content] of Object.entries(generatedFiles())) {
    if (typeof content !== 'string') continue;
    assert.ok(!content.includes('/var/packages/zt-syno-net/var"') || name.endsWith('-guard'), `${name} points at zt-syno-net`);
    assert.doesNotMatch(content, /SpkForge\.ZtSynoNet|webman\/3rdparty\/zt-syno-net|task_name":"zt-syno-net/, `${name} uses the SpkForge ids`);
  }
  const guard = readFileSync(join(SRC, 'zerotier-one-guard'), 'utf8');
  const old = guard.match(/^OLD_DIRS="([^"]*)"$/m)![1]!.split(' ');
  assert.deepEqual(old, ['/var/packages/zt-syno-net/var', '/volume1/@appdata/zt-syno-net', '/var/packages/zerotier/var', '/volume1/@appdata/zerotier',
    '/volume1/docker/zerotier-one', '/volume1/docker/zerotier', '/var/lib/zerotier-one'],
  'the other current build first, then the old zerotier package, then the Docker image folders');
  assert.match(guard, /task_name=zerotier-one-bootup /, 'the guard deletes the task the framework created');
});
