// Demo instance for the manuals: the real server and the real DSM app, with
// invented data and a stand-in for GitHub. Nothing here reaches the network.
//
//   npm run build -w @spkforge/web
//   node tools/manual/demo.ts        site on http://127.0.0.1:8090/, token below
//                                    ZeroTier window on http://127.0.0.1:8091/

import { createCipheriv, createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createSpkForgeServer } from '../../packages/server/src/index.ts';
import { fakeSpk } from '../../packages/spk/test/fixtures.ts';
import { appFiles, buildSpk, type BuildResult } from '../../recipes/zt-syno-net/build.ts';

const REPO = 'MTSistemi/SpkForge';
/** The public address the demo believes it has. */
export const DEMO_URL = 'https://spk.example.com/';
export const DEMO_TOKEN = 'demo-admin-token';
const DAY = 86_400_000;
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const listen = (s: Server, port: number) => new Promise<string>((done) => {
  s.listen(port, '127.0.0.1', () => done(`http://127.0.0.1:${(s.address() as AddressInfo).port}`));
});

/** Incompressible filler, the same at every run, so files have believable sizes. */
function filler(seed: string, bytes: number): Uint8Array {
  return createCipheriv('aes-128-ctr', createHash('md5').update(seed).digest(), Buffer.alloc(16)).update(Buffer.alloc(bytes));
}

let built: { build: number; files: BuildResult[] }[] | undefined;
const TARGETS = ['x86_64', 'armv8', 'armv7', 'i686', 'universal'] as const;
function release(build: number): BuildResult[] {
  const binaries = {
    x86_64: filler(`x86_64-${build}`, 2_410_000), armv8: filler(`armv8-${build}`, 2_270_000),
    armv7: filler(`armv7-${build}`, 1_930_000), i686: filler(`i686-${build}`, 2_350_000),
  };
  return TARGETS.map((target) => buildSpk({ target, binaries, upstreamVersion: '1.16.2', build }));
}

/** The four GitHub addresses the import uses, for the given releases. */
function fakeGithub(releases: { build: number; files: BuildResult[]; at: string }[]): Server {
  const tagOf = (build: number) => `zt-syno-net-v1.16.2-${build}`;
  const view = releases.map(({ build, files, at }) => ({
    tag_name: tagOf(build), name: `zt-syno-net 1.16.2-${build}`, draft: false, prerelease: false, published_at: at,
    assets: files.map((f) => ({ name: f.fileName, size: f.bytes.length })),
  }));
  return createServer((req, res) => {
    const url = req.url ?? '';
    const reply = (body: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    if (url.startsWith(`/repos/${REPO}/releases?`)) return reply(view);
    for (const [i, { build, files }] of releases.entries()) {
      const tag = tagOf(build);
      if (url === `/repos/${REPO}/releases/tags/${tag}`) return reply(view[i]);
      if (url === `/${REPO}/releases/download/${tag}/SHA256SUMS`) return void res.end(files.map((f) => `${sha256(f.bytes)}  ${f.fileName}`).join('\n'));
      for (const f of files) {
        if (url === `/${REPO}/releases/download/${tag}/${f.fileName}`) return void res.end(f.bytes);
        if (url === `/repos/${REPO}/attestations/sha256:${sha256(f.bytes)}`) {
          const statement = {
            subject: [{ digest: { sha256: sha256(f.bytes) } }],
            predicateType: 'https://slsa.dev/provenance/v1',
            predicate: { buildDefinition: {
              externalParameters: { workflow: { ref: `refs/tags/${tag}`, repository: `https://github.com/${REPO}`, path: '.github/workflows/zt-syno-net.yml' } },
              resolvedDependencies: [{ digest: { gitCommit: createHash('sha1').update(tag).digest('hex') } }],
            } },
          };
          return reply({ attestations: [{ bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(statement)).toString('base64') } } }] });
        }
      }
    }
    res.statusCode = 404;
    reply({});
  });
}

/** A page that hosts the ZeroTier window as DSM does, over a pretend zerotier-one. */
function fakeDsm(lang: 'enu' | 'ita'): Server {
  const files = new Map(appFiles('1.16.2-18').filter((f) => f.data).map((f) => [f.name.replace(/^app\//, ''), f.data!]));
  const names = lang === 'ita' ? { office: 'ufficio-centrale', home: 'assistenza-remota' } : { office: 'head-office', home: 'remote-support' };
  const network = (id: string, name: string, status: string, ip?: string) => ({
    id, name, status, type: 'PRIVATE', mac: `4a:9c:${id.slice(0, 8).replace(/(..)(?=.)/g, '$1:')}`, assignedAddresses: ip ? [ip] : [],
  });
  let networks = [
    network('a1b2c3d4e5f60718', names.office, 'OK', '10.147.20.15/24'),
    network('a1b2c3d4e5f60729', names.home, 'OK', '10.147.31.8/24'),
  ];
  const json = (res: ServerResponse, body: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
  const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png' };
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://demo');
    const id = url.searchParams.get('id') ?? '';
    if (url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style>
<script>window.SYNO={SDS:{Session:{SynoToken:'demo'}}};window._S=()=>'${lang}'</script><iframe src="/app/index.html"></iframe>`);
      return;
    }
    if (url.pathname === '/app/cgi/api.cgi') {
      const action = url.searchParams.get('action');
      if (action === 'join') networks.push(network(id, '', 'ACCESS_DENIED'));
      if (action === 'leave') networks = networks.filter((n) => n.id !== id);
      json(res, action === 'status' ? { status: { address: '3f8a1c27de', version: '1.16.2', online: true, tcpFallbackActive: false }, networks } : { ok: true });
      return;
    }
    const name = url.pathname.replace(/^\/app\//, '');
    const data = files.get(name);
    if (!data) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', types[extname(name)] ?? 'application/octet-stream');
    res.end(data);
  });
}

function addDownloads(dataDir: string, published: { fileName: string; at: number }[]): void {
  const platforms: [string, string, string, number][] = [
    ['geminilake', '72806', 'x86_64', 21], ['v1000', '72806', 'x86_64', 17], ['rtd1296', '72806', 'armv8', 14], ['r1000', '81180', 'x86_64', 11],
    ['rtd1619b', '72806', 'armv8', 9], ['apollolake', '42962', 'x86_64', 8], ['armada38x', '42962', 'armv7', 6], ['web', '', 'universal', 5], ['evansport', '42962', 'i686', 2],
  ];
  const db = new DatabaseSync(join(dataDir, 'spkforge.db'));
  const insert = db.prepare('INSERT INTO downloads (file_name, at, platform, build, model) VALUES (?, ?, ?, ?, ?)');
  for (const [age, { fileName, at }] of published.entries()) {
    for (const [platform, build, target, count] of platforms) {
      if (!fileName.includes(`_${target}_`)) continue;
      for (let i = 0; i < count * (age < TARGETS.length ? 3 : 2); i++) insert.run(fileName, at + (i % 9) * DAY, platform, build, `synology_${platform}`);
    }
  }
  db.close();
}

export interface Demo {
  site: string;
  dsm: string;
  /** Files to upload in the panel: one good, one the server must refuse. */
  uploads: string[];
  close(): Promise<void>;
}

export async function startDemo(options: { lang?: 'it' | 'en'; ports?: [number, number] } = {}): Promise<Demo> {
  const dir = mkdtempSync(join(tmpdir(), 'spkforge-demo-'));
  const data = join(dir, 'data');
  mkdirSync(data);
  const now = Date.now();
  const at = (days: number) => new Date(now - days * DAY).toISOString();
  built ??= [18, 17, 16].map((build) => ({ build, files: release(build) }));
  const releases = [
    { ...built[0]!, at: at(1) },
    { ...built[1]!, at: at(24) },
    { ...built[2]!, at: at(41) },
  ];
  const github = fakeGithub(releases);
  const gh = await listen(github, 0);
  const app = createSpkForgeServer({
    dataDir: data, webDir: fileURLToPath(new URL('../../packages/web/dist', import.meta.url)), adminToken: DEMO_TOKEN,
    baseUrl: options.ports ? undefined : DEMO_URL, github: { repo: REPO, apiUrl: gh, webUrl: gh },
  });
  const site = await listen(app.server, options.ports?.[0] ?? 0);
  const dsmServer = fakeDsm(options.lang === 'it' ? 'ita' : 'enu');
  const dsm = await listen(dsmServer, options.ports?.[1] ?? 0);

  const admin = async (path: string, method: string, body?: BodyInit) => {
    const res = await fetch(`${site}/api/admin/${path}`, { method, headers: { Authorization: `Bearer ${DEMO_TOKEN}` }, ...(body ? { body } : {}) });
    if (!res.ok && res.status !== 422) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  };
  for (const build of [16, 17]) await admin('import', 'POST', JSON.stringify({ tag: `zt-syno-net-v1.16.2-${build}`, channel: 'stable' }));
  addDownloads(data, releases.slice(1).flatMap((r, i) => r.files.map((f) => ({ fileName: f.fileName, at: now - (i === 0 ? 23 : 40) * DAY }))));
  for (const target of ['i686', 'armv7']) await admin(`packages/zt-syno-net_${target}_1.16.2-16.spk`, 'DELETE');
  const signed = fakeSpk({ signed: true, info: { package: 'zerotier', version: '1.14.2-9' } });
  await admin('packages/zerotier_x86_64_1.14.2-9.spk', 'PUT', Buffer.from(signed));

  const uploads = [releases[0]!.files[0]!, { fileName: 'zt-syno-net_armv8_1.16.2-18.spk', bytes: fakeSpk({ payload: false }) }].map((f) => {
    const path = join(dir, f.fileName);
    writeFileSync(path, f.bytes);
    return path;
  });

  return {
    site, dsm, uploads,
    async close() {
      for (const s of [github, dsmServer, app.server]) s.closeAllConnections();
      await app.close();
      github.close();
      dsmServer.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lang = process.argv[2] === 'it' ? 'it' : 'en';
  const demo = await startDemo({ lang, ports: [8090, 8091] });
  console.log(`site ${demo.site}/  (admin token: ${DEMO_TOKEN})\nZeroTier window ${demo.dsm}/`);
  process.on('SIGINT', () => void demo.close().then(() => process.exit(0)));
}
