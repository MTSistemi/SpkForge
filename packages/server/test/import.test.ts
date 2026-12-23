import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildSpk } from '../../../recipes/zt-syno-net/build.ts';
import { createSpkForgeServer, type SpkForgeServer } from '../src/index.ts';
import { fakeSpk } from '../../spk/test/fixtures.ts';

const TOKEN = 'test-admin-token-0123456789';
const AUTH = { Authorization: `Bearer ${TOKEN}` };
const BIN = new Uint8Array(64 * 1024).fill(0x7f);
const ALL = { x86_64: BIN, armv8: BIN, armv7: BIN, i686: BIN };
const COMMIT = 'a'.repeat(40);
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const listen = (s: Server) => new Promise<string>((done) => {
  s.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(s.address() as AddressInfo).port}`));
});

// A release as GitHub serves it: one good file, one whose bytes do not match
// SHA256SUMS, one without attestation, one attested by another repository.
const good = buildSpk({ target: 'x86_64', binaries: ALL, upstreamVersion: '1.16.2', build: 5 });
const tampered = buildSpk({ target: 'armv8', binaries: ALL, upstreamVersion: '1.16.2', build: 5 });
const unattested = buildSpk({ target: 'armv7', binaries: ALL, upstreamVersion: '1.16.2', build: 5 });
const foreign = buildSpk({ target: 'i686', binaries: ALL, upstreamVersion: '1.16.2', build: 5 });
const TAG = 'zt-syno-net-v1.16.2-5';

function attestation(digest: string, repository: string) {
  const statement = {
    subject: [{ digest: { sha256: digest } }],
    predicateType: 'https://slsa.dev/provenance/v1',
    predicate: { buildDefinition: {
      externalParameters: { workflow: { ref: `refs/tags/${TAG}`, repository, path: '.github/workflows/zt-syno-net.yml' } },
      resolvedDependencies: [{ digest: { gitCommit: COMMIT } }],
    } },
  };
  return { attestations: [{ bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(statement)).toString('base64') } } }] };
}

let github: Server;
let dir: string;
let app: SpkForgeServer;
let base: string;

before(async () => {
  const files = [good, tampered, unattested, foreign];
  const release = {
    tag_name: TAG, name: 'zt-syno-net 1.16.2-5', draft: false, prerelease: false, published_at: '2026-11-17T00:00:00Z',
    assets: [...files.map((f) => ({ name: f.fileName, size: f.bytes.length })), { name: 'SHA256SUMS', size: 1 }],
  };
  const sums = files.map((f) => `${f === tampered ? '0'.repeat(64) : sha256(f.bytes)}  ${f.fileName}`).join('\n');
  github = createServer((req, res) => {
    const url = req.url!;
    const reply = (status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url === '/repos/o/r/releases?per_page=20') return reply(200, [release, { ...release, tag_name: 'draft', draft: true }, { ...release, tag_name: 'no-spk', assets: [] }, { ...release, tag_name: 'only-good', assets: release.assets.slice(0, 1) }]);
    if (url === `/repos/o/r/releases/tags/${TAG}`) return reply(200, release);
    if (url === `/repos/o/r/attestations/sha256:${sha256(good.bytes)}`) return reply(200, attestation(sha256(good.bytes), 'https://github.com/o/r'));
    if (url === `/repos/o/r/attestations/sha256:${sha256(foreign.bytes)}`) return reply(200, attestation(sha256(foreign.bytes), 'https://github.com/evil/r'));
    if (url === `/o/r/releases/download/${TAG}/SHA256SUMS`) return void res.end(sums);
    const file = files.find((f) => url === `/o/r/releases/download/${TAG}/${f.fileName}`);
    if (file) return void res.end(file.bytes);
    reply(404, {});
  });
  const gh = await listen(github);
  dir = mkdtempSync(join(tmpdir(), 'spkforge-import-'));
  mkdirSync(join(dir, 'packages'));
  app = createSpkForgeServer({ dataDir: dir, adminToken: TOKEN, github: { repo: 'o/r', apiUrl: gh, webUrl: gh } });
  base = await listen(app.server);
});

after(async () => {
  await app.close();
  await new Promise((done) => github.close(done));
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, body: unknown = {}) => fetch(`${base}/api/admin/${path}`, { method: 'POST', headers: AUTH, body: JSON.stringify(body) });
interface Version { fileName: string; channel: string; sha256: string; download: string; provenance: { commit: string } | null }
const versions = async () => {
  const res = await fetch(`${base}/api/packages/zt-syno-net`);
  return res.ok ? (await res.json() as { versions: Version[] }).versions : [];
};

test('a release is imported only where checksum and provenance hold', async () => {
  const list = await (await fetch(`${base}/api/admin/releases`, { headers: AUTH })).json() as { tag: string; imported: boolean }[];
  assert.deepEqual(list.map((r) => [r.tag, r.imported]), [[TAG, false], ['only-good', false]]);
  const res = await post('import', { tag: TAG, channel: 'beta' });
  assert.equal(res.status, 200);
  const { files } = await res.json() as { files: { fileName: string; status: string; problems: { code: string }[] }[] };
  assert.deepEqual(Object.fromEntries(files.map((f) => [f.fileName, [f.status, ...f.problems.map((p) => p.code)]])), {
    [good.fileName]: ['published'],
    [tampered.fileName]: ['rejected', 'checksum'],
    [unattested.fileName]: ['rejected', 'no-provenance'],
    [foreign.fileName]: ['rejected', 'no-provenance'],
  });
  const published = await versions();
  assert.deepEqual(published.map((v) => [v.fileName, v.channel, v.provenance?.commit]), [[good.fileName, 'beta', COMMIT]]);
});

test('importing again changes nothing, and keeps the channel the admin chose', async () => {
  await post(`packages/${good.fileName}/channel`, { channel: 'stable' });
  const { files } = await (await post('import', { tag: TAG, channel: 'beta' })).json() as { files: { fileName: string; status: string }[] };
  assert.equal(files.find((f) => f.fileName === good.fileName)!.status, 'unchanged');
  assert.equal((await versions())[0]!.channel, 'stable');
});

test('import refuses odd tags, unknown releases, and anyone without the token', async () => {
  assert.equal((await post('import', { tag: '../../evil' })).status, 400);
  assert.equal((await post('import', {})).status, 400);
  assert.equal((await post('import', { tag: 'v0' })).status, 502);
  assert.equal((await fetch(`${base}/api/admin/import`, { method: 'POST', body: '{}' })).status, 401);
});

test('a bad upload never replaces the good file published under the same name', async () => {
  const bad = fakeSpk({ payload: false, info: { package: 'zt-syno-net' } });
  const res = await fetch(`${base}/api/admin/packages/${good.fileName}`, { method: 'PUT', headers: AUTH, body: new Uint8Array(bad) });
  assert.equal(res.status, 422);
  assert.equal((await res.json() as { kept: boolean }).kept, true);
  assert.equal((await versions())[0]!.sha256, sha256(good.bytes));
  assert.equal(sha256(readFileSync(join(dir, 'packages', good.fileName))), sha256(good.bytes));
});

test('downloads can be resumed, HEAD sends no body, and only whole downloads count', async () => {
  const path = new URL((await versions())[0]!.download).pathname;
  const stats = async () => (await (await fetch(`${base}/api/admin/stats`, { headers: AUTH })).json() as { total: number }).total;
  const before = await stats();
  const head = await fetch(`${base}${path}`, { method: 'HEAD' });
  assert.equal(head.headers.get('content-length'), String(good.bytes.length));
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  assert.equal(await stats(), before, 'HEAD is not a download');
  const first = await fetch(`${base}${path}`);
  const etag = first.headers.get('etag')!;
  await first.arrayBuffer();
  const tail = await fetch(`${base}${path}`, { headers: { Range: 'bytes=1000-', 'If-Range': etag } });
  assert.equal(tail.status, 206);
  assert.equal(tail.headers.get('content-range'), `bytes 1000-${good.bytes.length - 1}/${good.bytes.length}`);
  assert.deepEqual(new Uint8Array(await tail.arrayBuffer()), new Uint8Array(good.bytes.slice(1000)));
  assert.equal(await stats(), before + 1, 'the resumed part is the same download');
  const last = await fetch(`${base}${path}`, { headers: { Range: 'bytes=-10' } });
  assert.equal((await last.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(`${base}${path}`, { headers: { Range: 'bytes=99999999-' } })).status, 416);
  const changed = await fetch(`${base}${path}`, { headers: { Range: 'bytes=1000-', 'If-Range': '"other"' } });
  assert.equal(changed.status, 200, 'another version of the file: from the start');
  await changed.arrayBuffer();
});

test('a withdrawn file can be restored, to beta subscribers only', async () => {
  await fetch(`${base}/api/admin/packages/${good.fileName}`, { method: 'DELETE', headers: AUTH });
  assert.equal((await versions()).length, 0);
  const list = await (await fetch(`${base}/api/admin/withdrawn`, { headers: AUTH })).json() as { fileName: string }[];
  assert.deepEqual(list.map((f) => f.fileName), [good.fileName]);
  const offered = (await (await fetch(`${base}/api/admin/releases`, { headers: AUTH })).json() as { tag: string; imported: boolean }[]).find((r) => r.tag === 'only-good');
  assert.equal(offered!.imported, true, 'withdrawing a file does not offer its release for import again');
  assert.equal((await post(`withdrawn/${good.fileName}/restore`)).status, 200);
  const [v] = await versions();
  assert.equal(v!.channel, 'beta');
  assert.equal(v!.provenance?.commit, COMMIT, 'the provenance belongs to the bytes');
  assert.equal((await post(`withdrawn/${good.fileName}/restore`)).status, 404);
});

test('malformed requests and vanished files are answered, not crashed on', async () => {
  const raw = (path: string) => new Promise<number>((done, fail) => {
    const { port } = new URL(base);
    request({ host: '127.0.0.1', port, path }, (res) => { res.resume(); done(res.statusCode!); }).on('error', fail).end();
  });
  assert.equal(await raw('/packages/%zz/1/x.spk'), 400);
  assert.equal(await raw('//'), 404);
  const path = new URL((await versions())[0]!.download).pathname;
  unlinkSync(join(dir, 'packages', good.fileName));
  assert.equal((await fetch(`${base}${path}`)).status, 404);
  assert.deepEqual(await (await fetch(`${base}/api/health`)).json(), { status: 'ok' });
});
