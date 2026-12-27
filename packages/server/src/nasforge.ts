// The packages of NASforge, the NAS software by MTSistemi. They live next to
// the Synology ones and never mix with them: a DSM NAS is not told about them.
//
// A package is a signed document (DSSE envelope, Ed25519), not a program: the
// server keeps the envelope byte for byte, and each NASforge checks the
// signature again. A server someone broke into cannot make a package up.

import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { compareVersions } from '@spkforge/spk';
import type { Channel } from './catalog.ts';

export const NASFORGE_TYPE = 'application/vnd.mtsistemi.nasforge.package+json';
/** Largest accepted envelope, bytes. */
export const MAX_ENVELOPE = 256 * 1024;
/** Largest accepted archive of NASforge itself, and of a program for a NAS: the NAS refuses more than this. */
const MAX_SYSTEM = 64 * 1024 * 1024;
export const MAX_ARCHIVE = 256 * 1024 * 1024;

export interface Envelope {
  payloadType: string;
  payload: string;
  signatures: { keyid: string; sig: string }[];
}

interface Texts { it: string; en: string }

interface Archive { sha256: string; size: number }
/** app: containers. part: a program that works on the NAS itself. system: NASforge. */
type Kind = 'app' | 'part' | 'system';

interface NasforgeDocument {
  format: number;
  kind: Kind;
  id: string;
  version: string;
  needs?: string;
  arch?: string[];
  name?: Texts;
  description?: Texts;
  notes?: Texts;
  category?: string;
  color?: string;
  license?: string;
  website?: string;
  archive?: Archive;
  /** One for each architecture. */
  archives?: Record<string, Archive>;
}

export interface NasforgeVersion {
  id: string;
  version: string;
  kind: Kind;
  channel: Channel;
  withdrawn: boolean;
  keyId: string;
  publishedAt: number;
  arch: string[];
  needs: string;
  name: { ita: string; enu: string };
  description: { ita: string; enu: string };
  category: string;
  color: string;
  license: string;
  website: string;
}

export interface NasforgeProblem { code: string; message: string }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nasforge (
  id            TEXT NOT NULL,
  version       TEXT NOT NULL,
  envelope      TEXT NOT NULL,
  key_id        TEXT NOT NULL,
  channel       TEXT NOT NULL,
  withdrawn     INTEGER NOT NULL DEFAULT 0,
  published_at  INTEGER NOT NULL,
  PRIMARY KEY (id, version)
);
`;

const ID = /^[a-z][a-z0-9-]{1,31}$/;
const VERSION = /^\d+(\.\d+){0,3}(-\d+)?$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** Public keys written as "keyid:base64", separated by commas or spaces. */
export function parseKeys(text: string): Map<string, KeyObject> {
  const keys = new Map<string, KeyObject>();
  for (const item of text.split(/[\s,]+/).filter(Boolean)) {
    const [id = '', value = ''] = item.split(':');
    const raw = Buffer.from(value, 'base64');
    if (raw.length !== 32 || createHash('sha256').update(raw).digest('hex').slice(0, 16) !== id) {
      throw new Error(`not a NASforge public key: ${id}`);
    }
    keys.set(id, createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' }));
  }
  return keys;
}

const isTexts = (v: unknown): v is Texts =>
  typeof v === 'object' && v !== null && typeof (v as Texts).it === 'string' && typeof (v as Texts).en === 'string';

const isArchive = (a: Archive | undefined, max: number): boolean =>
  Boolean(a) && SHA256.test(String(a!.sha256)) && Number.isSafeInteger(a!.size) && a!.size >= 1 && a!.size <= max;
const archivesOf = (d: NasforgeDocument): Archive[] =>
  d.kind === 'system' ? [d.archive!] : Object.values(d.archives ?? {});

/** What is wrong with a document that carries a good signature. */
function problemsOf(d: NasforgeDocument): NasforgeProblem[] {
  const bad = (message: string): NasforgeProblem[] => [{ code: 'nasforge-document', message }];
  if (typeof d !== 'object' || d === null || d.format !== 1) return bad('format is not 1');
  if (d.kind !== 'app' && d.kind !== 'part' && d.kind !== 'system') return bad('kind is neither app nor part nor system');
  if (typeof d.id !== 'string' || !ID.test(d.id)) return bad('id');
  if (typeof d.version !== 'string' || !VERSION.test(d.version)) return bad('version');
  if (d.needs !== undefined && (typeof d.needs !== 'string' || !VERSION.test(d.needs))) return bad('needs');
  if (d.kind === 'system') {
    if (d.id !== 'nasforge') return bad('a system document is called nasforge');
    if (!isArchive(d.archive, MAX_SYSTEM)) return bad('archive');
    return [];
  }
  // The names a system release uses are not for packages.
  if (d.id === 'nasforge') return bad('id');
  if (!Array.isArray(d.arch) || d.arch.length === 0 || !d.arch.every((a) => a === 'arm64' || a === 'amd64')) return bad('arch');
  if (d.kind === 'part' || d.archives !== undefined) {
    const a = d.archives;
    if (typeof a !== 'object' || a === null || Object.keys(a).sort().join() !== [...d.arch].sort().join()) return bad('archives need one entry for each architecture');
    if (!Object.values(a).every((x) => isArchive(x, MAX_ARCHIVE))) return bad('archives');
  }
  if (!isTexts(d.name) || !isTexts(d.description)) return bad('name and description need it and en');
  if (typeof d.website !== 'string' || !d.website.startsWith('https://')) return bad('website');
  return [];
}

export class Nasforge {
  private readonly db: DatabaseSync;
  private readonly archives: string;
  private readonly keys: Map<string, KeyObject>;

  constructor(db: DatabaseSync, dataDir: string, keys: Map<string, KeyObject>) {
    this.db = db;
    this.keys = keys;
    this.archives = resolve(dataDir, 'nasforge');
    mkdirSync(this.archives, { recursive: true });
    db.exec(SCHEMA);
  }

  /** The document inside an envelope and the key that signed it, or why not. */
  private open(envelope: Envelope): { document: NasforgeDocument; keyId: string } | NasforgeProblem {
    const refused = (message: string) => ({ code: 'nasforge-signature', message });
    if (envelope?.payloadType !== NASFORGE_TYPE || typeof envelope.payload !== 'string' || !Array.isArray(envelope.signatures)) {
      return { code: 'nasforge-envelope', message: 'not a signed NASforge package' };
    }
    const body = Buffer.from(envelope.payload, 'base64');
    // Two spellings of the same bytes would be two different files with one signature.
    if (body.toString('base64') !== envelope.payload) return refused('payload is not plain base64');
    const signed = Buffer.concat([Buffer.from(`DSSEv1 ${NASFORGE_TYPE.length} ${NASFORGE_TYPE} ${body.length} `), body]);
    for (const s of envelope.signatures) {
      const key = this.keys.get(String(s?.keyid));
      if (!key) continue;
      if (!verify(null, signed, key, Buffer.from(String(s.sig), 'base64'))) return refused('the signature does not match');
      return { document: JSON.parse(body.toString('utf8')) as NasforgeDocument, keyId: s.keyid };
    }
    return refused('signed with a key this server does not know');
  }

  /** Publish an envelope. A version, once out, never changes: a fix is a new version. */
  publish(bytes: Uint8Array, channel: Channel): { id: string; version: string; status: 'published' | 'unchanged' | 'rejected'; problems: NasforgeProblem[] } {
    const reject = (problems: NasforgeProblem[], id = '', version = '') => ({ id, version, status: 'rejected' as const, problems });
    const envelope = JSON.parse(Buffer.from(bytes).toString('utf8')) as Envelope;
    const opened = this.open(envelope);
    if ('code' in opened) return reject([opened]);
    const { document: d, keyId } = opened;
    const problems = problemsOf(d);
    if (problems.length > 0) return reject(problems);
    const { id, version } = d;
    if (!archivesOf(d).every((a) => existsSync(this.archivePath(a.sha256)) && statSync(this.archivePath(a.sha256)).size === a.size)) {
      return reject([{ code: 'nasforge-archive', message: 'upload the archive first' }], id, version);
    }
    const known = this.db.prepare('SELECT envelope FROM nasforge WHERE id = ? AND version = ?').get(id, version) as { envelope: string } | undefined;
    if (known) {
      if ((JSON.parse(known.envelope) as Envelope).payload === envelope.payload) return { id, version, status: 'unchanged', problems: [] };
      return reject([{ code: 'nasforge-version', message: 'this version is already published with another content' }], id, version);
    }
    // Only the fields that count: nothing else in the file reaches the NAS.
    const clean: Envelope = {
      payloadType: envelope.payloadType,
      payload: envelope.payload,
      signatures: envelope.signatures.filter((s) => this.keys.has(s.keyid)).map(({ keyid, sig }) => ({ keyid, sig })),
    };
    this.db.prepare('INSERT INTO nasforge (id, version, envelope, key_id, channel, published_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, version, JSON.stringify(clean), keyId, channel, Date.now());
    return { id, version, status: 'published', problems: [] };
  }

  private rows(): { view: NasforgeVersion; envelope: Envelope }[] {
    const rows = this.db.prepare('SELECT * FROM nasforge ORDER BY id').all() as unknown as {
      id: string; version: string; envelope: string; key_id: string; channel: string; withdrawn: number; published_at: number;
    }[];
    // A key taken off the list takes its packages with it.
    return rows.filter((row) => this.keys.has(row.key_id)).map((row) => {
      const envelope = JSON.parse(row.envelope) as Envelope;
      const d = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8')) as NasforgeDocument;
      const both = (t: Texts | undefined) => ({ ita: t?.it ?? '', enu: t?.en ?? '' });
      return {
        envelope,
        view: {
          id: row.id,
          version: row.version,
          kind: d.kind,
          channel: row.channel === 'beta' ? 'beta' as const : 'stable' as const,
          withdrawn: row.withdrawn === 1,
          keyId: row.key_id,
          publishedAt: row.published_at,
          arch: d.arch ?? [],
          needs: d.needs ?? '',
          name: d.name ? both(d.name) : { ita: 'NASforge', enu: 'NASforge' },
          description: both(d.description ?? d.notes),
          category: d.category ?? '',
          color: /^#[0-9a-f]{6}$/i.test(d.color ?? '') ? d.color! : '',
          license: d.license ?? '',
          website: d.website ?? '',
        },
      };
    }).sort((a, b) => a.view.id.localeCompare(b.view.id) || compareVersions(b.view.version, a.view.version));
  }

  /** Every version, withdrawn ones too. */
  versions(): NasforgeVersion[] {
    return this.rows().map((r) => r.view);
  }

  /** The newest version of each package that a NAS can take. */
  offered(ask: { arch?: string; version?: string; channel?: string } = {}): { view: NasforgeVersion; envelope: Envelope }[] {
    const seen = new Set<string>();
    return this.rows().filter(({ view: v }) => {
      if (v.withdrawn || seen.has(v.id)) return false;
      if (v.channel === 'beta' && ask.channel !== 'beta') return false;
      if (ask.arch && v.arch.length > 0 && !v.arch.includes(ask.arch)) return false;
      if (ask.version && v.needs && compareVersions(v.needs, ask.version) > 0) return false;
      seen.add(v.id);
      return true;
    });
  }

  setChannel(id: string, version: string, channel: Channel): boolean {
    return this.db.prepare('UPDATE nasforge SET channel = ? WHERE id = ? AND version = ?').run(channel, id, version).changes > 0;
  }

  /** Withdraw, or put back on the beta channel: it was withdrawn for a reason. */
  setWithdrawn(id: string, version: string, withdrawn: boolean): boolean {
    const sql = withdrawn ? 'UPDATE nasforge SET withdrawn = 1 WHERE id = ? AND version = ? AND withdrawn = 0'
      : "UPDATE nasforge SET withdrawn = 0, channel = 'beta' WHERE id = ? AND version = ? AND withdrawn = 1";
    return this.db.prepare(sql).run(id, version).changes > 0;
  }

  private archivePath(sha256: string): string {
    return join(this.archives, `${sha256}.tar.gz`);
  }

  /** Keep an archive under its own hash. */
  saveArchive(bytes: Uint8Array): string {
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const path = this.archivePath(sha256);
    if (!existsSync(path)) {
      writeFileSync(`${path}.part`, bytes);
      renameSync(`${path}.part`, path);
    }
    return sha256;
  }

  /** Path of an archive, only when a release that is still out announces it. */
  archive(sha256: string): string | undefined {
    if (!SHA256.test(sha256)) return undefined;
    const announced = this.rows().some(({ view, envelope }) => !view.withdrawn
      && archivesOf(JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8')) as NasforgeDocument).some((a) => a.sha256 === sha256));
    const path = this.archivePath(sha256);
    return announced && existsSync(path) ? path : undefined;
  }
}
