import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createSpkForgeServer, NASFORGE_TYPE, parseKeys, type SpkForgeServer } from '../src/index.ts';

const TOKEN = 'test-admin-token-0123456789';
const AUTH = { Authorization: `Bearer ${TOKEN}` };

function newKey(): { id: string; entry: string; secret: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url');
  const id = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return { id, entry: `${id}:${raw.toString('base64')}`, secret: privateKey };
}

const ours = newKey();
const theirs = newKey();

function seal(document: unknown, key = ours) {
  const body = Buffer.from(JSON.stringify(document));
  const signed = Buffer.concat([Buffer.from(`DSSEv1 ${NASFORGE_TYPE.length} ${NASFORGE_TYPE} ${body.length} `), body]);
  return {
    payloadType: NASFORGE_TYPE,
    payload: body.toString('base64'),
    signatures: [{ keyid: key.id, sig: sign(null, signed, key.secret).toString('base64') }],
  };
}

const app = (version: string, extra: object = {}) => ({
  format: 1, kind: 'app', id: 'syncthing', version, arch: ['arm64', 'amd64'],
  name: { it: 'Syncthing', en: 'Syncthing' }, description: { it: 'Tiene uguali le cartelle.', en: 'Keeps folders the same.' },
  category: 'files', color: '#0891b2', license: 'MPL-2.0', website: 'https://syncthing.net', ...extra,
});

let dir: string;
let server: SpkForgeServer;
let base: string;

async function start(nasforgeKeys: string | undefined) {
  server = createSpkForgeServer({ dataDir: dir, adminToken: TOKEN, baseUrl: 'https://spk.example.test/', nasforgeKeys });
  await new Promise<void>((done) => server.server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`;
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'spkforge-nasforge-'));
  await start(ours.entry);
});
after(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, body: unknown = '', headers: Record<string, string> = AUTH) => fetch(`${base}/api/admin/nasforge${path}`, {
  method: 'POST', headers, body: body instanceof Uint8Array ? new Uint8Array(body) : typeof body === 'string' ? body : JSON.stringify(body),
});
const codes = async (r: Response) => (await r.json() as { problems: { code: string }[] }).problems.map((p) => p.code);
async function offered(query = 'arch=arm64&version=0.2.0'): Promise<{ id: string; version: string }[]> {
  const { packages } = await (await fetch(`${base}/api/nasforge/catalog?${query}`)).json() as { packages: { payload: string }[] };
  return packages.map((p) => JSON.parse(Buffer.from(p.payload, 'base64').toString()) as { id: string; version: string }).map(({ id, version }) => ({ id, version }));
}

test('only our signatures get in, and only with the admin token', async () => {
  assert.equal((await post('', seal(app('1.0-1')), {})).status, 401);
  assert.deepEqual(await codes(await post('', seal(app('1.0-1'), theirs))), ['nasforge-signature']);
  const touched = seal(app('1.0-1'));
  touched.payload = Buffer.from(JSON.stringify(app('6.6-6'))).toString('base64');
  assert.deepEqual(await codes(await post('', touched)), ['nasforge-signature']);
  assert.deepEqual(await codes(await post('', { hello: 1 })), ['nasforge-envelope']);
  assert.equal((await post('', 'not json')).status, 400);
  assert.deepEqual(await codes(await post('', seal(app('1.0-1', { id: '../x' })))), ['nasforge-document']);
  assert.deepEqual(await offered(), []);
});

test('beta first, then stable; a NAS gets the newest version it can take', async () => {
  const envelope = seal(app('2.1.7-1'));
  assert.equal((await post('', envelope)).status, 201);
  assert.deepEqual(await offered(), []);
  assert.deepEqual(await offered('arch=arm64&version=0.2.0&channel=beta'), [{ id: 'syncthing', version: '2.1.7-1' }]);
  assert.equal((await post('/syncthing/2.1.7-1/channel', { channel: 'stable' })).status, 200);
  assert.deepEqual(await offered(), [{ id: 'syncthing', version: '2.1.7-1' }]);
  // The envelope comes back untouched, or its signature would not hold.
  const { packages } = await (await fetch(`${base}/api/nasforge/catalog`)).json() as { packages: unknown[] };
  assert.deepEqual(packages, [envelope]);

  await post('?channel=stable', seal(app('2.10.0-1', { needs: '0.3.0' })));
  await post('?channel=stable', seal(app('2.9.0-1', { arch: ['amd64'] })));
  assert.deepEqual(await offered(), [{ id: 'syncthing', version: '2.1.7-1' }]);
  assert.deepEqual(await offered('arch=arm64&version=0.3.0'), [{ id: 'syncthing', version: '2.10.0-1' }]);
  assert.deepEqual(await offered('arch=amd64&version=0.2.9'), [{ id: 'syncthing', version: '2.9.0-1' }]);
});

test('a published version never changes', async () => {
  assert.equal((await post('', seal(app('2.1.7-1')))).status, 200);
  const other = await post('', seal(app('2.1.7-1', { license: 'MIT' })));
  assert.equal(other.status, 422);
  assert.deepEqual(await codes(other), ['nasforge-version']);
});

test('a withdrawn version is offered to nobody, and comes back on beta', async () => {
  assert.equal((await post('/syncthing/2.1.7-1/withdraw')).status, 200);
  assert.equal((await post('/syncthing/2.1.7-1/withdraw')).status, 404);
  assert.deepEqual(await offered('arch=arm64&version=0.2.0&channel=beta'), []);
  assert.equal((await post('/syncthing/2.1.7-1/restore')).status, 200);
  assert.deepEqual(await offered(), []);
  assert.deepEqual(await offered('arch=arm64&version=0.2.0&channel=beta'), [{ id: 'syncthing', version: '2.1.7-1' }]);
});

test('a release of NASforge needs its archive, which is served only while the release is out', async () => {
  const bytes = Buffer.from('an archive');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const release = seal({ format: 1, kind: 'system', id: 'nasforge', version: '0.3.0', notes: { it: 'n', en: 'n' }, archive: { sha256, size: bytes.length } });
  assert.deepEqual(await codes(await post('?channel=stable', release)), ['nasforge-archive']);
  assert.deepEqual(await (await post('/archives', bytes)).json(), { sha256 });
  assert.equal((await fetch(`${base}/api/nasforge/archives/${sha256}`)).status, 404);
  assert.equal((await post('?channel=stable', release)).status, 201);
  const got = await fetch(`${base}/api/nasforge/archives/${sha256}`);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), bytes);
  await post('/nasforge/0.3.0/withdraw');
  assert.equal((await fetch(`${base}/api/nasforge/archives/${sha256}`)).status, 404);
  assert.equal((await fetch(`${base}/api/nasforge/archives/..%2F..%2Fspkforge.db`)).status, 404);
});

test('a program for the NAS has one archive for each architecture, all of them uploaded first', async () => {
  const arm = Buffer.from('built for arm64'), intel = Buffer.from('built for amd64');
  const of = (b: Buffer) => ({ sha256: createHash('sha256').update(b).digest('hex'), size: b.length });
  const part = (archives: unknown, extra: object = {}) => seal({ ...app('4.5.0-1', extra), kind: 'part', id: 'quantum-backup', archives });
  assert.deepEqual(await codes(await post('', part(undefined))), ['nasforge-document']);
  assert.deepEqual(await codes(await post('', part({ arm64: of(arm) }))), ['nasforge-document']);
  assert.deepEqual(await codes(await post('', part({ arm64: of(arm), amd64: { ...of(intel), size: 257 * 1024 * 1024 } }))), ['nasforge-document']);
  const good = part({ arm64: of(arm), amd64: of(intel) });
  await post('/archives', arm);
  assert.deepEqual(await codes(await post('?channel=stable', good)), ['nasforge-archive']);
  await post('/archives', intel);
  assert.equal((await post('?channel=stable', good)).status, 201);
  for (const b of [arm, intel]) {
    const got = await fetch(`${base}/api/nasforge/archives/${of(b).sha256}`);
    assert.equal(got.headers.get('content-length'), String(b.length));
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), b);
  }
  // An app may bring its images the same way, and then the same rules hold.
  assert.deepEqual(await codes(await post('', seal(app('3.0-1', { archives: { arm64: of(arm) } })))), ['nasforge-document']);
  await post('/quantum-backup/4.5.0-1/withdraw');
  assert.equal((await fetch(`${base}/api/nasforge/archives/${of(arm).sha256}`)).status, 404);
});

test('Synology NASes never see any of this', async () => {
  const { packages } = await (await fetch(`${base}/?arch=geminilake&major=7&minor=2&build=72806`)).json() as { packages: unknown[] };
  assert.deepEqual(packages, []);
  assert.deepEqual(await (await fetch(`${base}/api/packages`)).json(), []);
});

test('a key taken off the list takes its packages with it; without keys the catalog is off', async () => {
  assert.throws(() => parseKeys('0123456789abcdef:AAAA'), /not a NASforge public key/);
  await server.close();
  await start(theirs.entry);
  assert.deepEqual(await offered('channel=beta'), []);
  await server.close();
  await start(undefined);
  assert.equal((await fetch(`${base}/api/nasforge/catalog`)).status, 404);
  assert.equal((await post('', seal(app('3.0-1')))).status, 404);
  assert.equal((await (await fetch(`${base}/api/info`)).json() as { nasforge: boolean }).nasforge, false);
});
