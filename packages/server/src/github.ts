// Import packages from the GitHub releases of the repository that builds them.
//
// Every file must pass three checks before it is published: its SHA-256 is in
// the release's SHA256SUMS, GitHub holds a build provenance attestation for that
// exact digest, and the attestation names this repository. The answer comes from
// GitHub over TLS: the Sigstore signature itself is not verified here, anyone
// can do that with `gh attestation verify` (the interface shows the command).
//
// The repository is fixed in the server's configuration and download addresses
// are built here, so neither the caller nor a release can point us elsewhere.

import { createHash } from 'node:crypto';
import { SPK_FILE_NAME } from './indexer.ts';
import type { Provenance } from './store.ts';

export interface GithubConfig {
  /** owner/name of the repository whose releases may be imported. */
  repo: string;
  /** Overridden only by the tests. */
  apiUrl?: string;
  webUrl?: string;
}

export interface ReleaseSummary {
  tag: string;
  name: string;
  publishedAt: string;
  prerelease: boolean;
  files: { fileName: string; size: number }[];
}

export type ImportProblem = { code: string; message: string };

export interface FetchedFile {
  fileName: string;
  bytes?: Uint8Array;
  provenance?: Provenance;
  problems: ImportProblem[];
}

export class GithubError extends Error {
  override name = 'GithubError';
}

const TAG = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,120}$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;
const TIMEOUT_MS = 60_000;

export class Github {
  readonly repo: string;
  readonly #api: string;
  readonly #web: string;

  constructor(config: GithubConfig) {
    if (!REPO.test(config.repo)) throw new Error(`not a GitHub repository: ${config.repo}`);
    this.repo = config.repo;
    this.#api = config.apiUrl ?? 'https://api.github.com';
    this.#web = config.webUrl ?? 'https://github.com';
  }

  static validTag(tag: string): boolean {
    return TAG.test(tag);
  }

  async #get(url: string): Promise<Response> {
    try {
      return await fetch(url, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SpkForge' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new GithubError(`GitHub cannot be reached: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async #json(path: string): Promise<unknown> {
    const res = await this.#get(`${this.#api}/repos/${this.repo}/${path}`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw new GithubError(`GitHub answered ${res.status}`);
    return res.json();
  }

  /** Newest releases that carry at least one SPK. */
  async releases(): Promise<ReleaseSummary[]> {
    const list = (await this.#json('releases?per_page=20') ?? []) as GithubRelease[];
    return list.filter((r) => !r.draft).map(summary).filter((r) => r.files.length > 0);
  }

  /** Download and check every SPK of a release. */
  async fetchRelease(tag: string, maxBytes: number): Promise<FetchedFile[]> {
    const release = await this.#json(`releases/tags/${encodeURIComponent(tag)}`) as GithubRelease | undefined;
    if (!release) throw new GithubError(`no release ${tag}`);
    const sums = await this.#sums(tag);
    const files: FetchedFile[] = [];
    for (const { fileName, size } of summary(release).files) {
      if (size > maxBytes) {
        files.push({ fileName, problems: [{ code: 'too-large', message: `${size} bytes` }] });
        continue;
      }
      const res = await this.#get(this.#asset(tag, fileName));
      if (!res.ok) throw new GithubError(`GitHub answered ${res.status} for ${fileName}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if (sums.get(fileName) !== sha256) {
        files.push({ fileName, problems: [{ code: 'checksum', message: `SHA-256 ${sha256} is not the one in SHA256SUMS` }] });
        continue;
      }
      const provenance = await this.provenance(sha256);
      if (!provenance) {
        files.push({ fileName, problems: [{ code: 'no-provenance', message: `no build provenance attestation for sha256:${sha256}` }] });
        continue;
      }
      files.push({ fileName, bytes, provenance, problems: [] });
    }
    return files;
  }

  #asset(tag: string, name: string): string {
    return `${this.#web}/${this.repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
  }

  async #sums(tag: string): Promise<Map<string, string>> {
    const res = await this.#get(this.#asset(tag, 'SHA256SUMS'));
    if (!res.ok) throw new GithubError(`release ${tag} has no SHA256SUMS`);
    const sums = new Map<string, string>();
    for (const line of (await res.text()).split('\n')) {
      const m = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line.trim());
      if (m) sums.set(m[2]!, m[1]!);
    }
    return sums;
  }

  /** Which workflow run built the file with this digest, according to GitHub. */
  async provenance(sha256: string): Promise<Provenance | undefined> {
    const answer = await this.#json(`attestations/sha256:${sha256}`) as { attestations?: { bundle?: { dsseEnvelope?: { payload?: string } } }[] } | undefined;
    for (const { bundle } of answer?.attestations ?? []) {
      const found = readStatement(bundle?.dsseEnvelope?.payload, sha256);
      if (found && found.repository.toLowerCase() === `https://github.com/${this.repo}`.toLowerCase()) return found;
    }
    return undefined;
  }
}

interface GithubRelease {
  tag_name: string;
  name: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  assets: { name: string; size: number }[];
}

function summary(r: GithubRelease): ReleaseSummary {
  return {
    tag: r.tag_name,
    name: r.name || r.tag_name,
    publishedAt: r.published_at ?? '',
    prerelease: r.prerelease,
    files: r.assets.filter((a) => SPK_FILE_NAME.test(a.name)).map((a) => ({ fileName: a.name, size: a.size })),
  };
}

/** The parts we show of an in-toto SLSA provenance statement, when it covers this digest. */
export function readStatement(payload: string | undefined, sha256: string): Provenance | undefined {
  if (!payload) return undefined;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
    if (!String(s.predicateType).startsWith('https://slsa.dev/provenance/')) return undefined;
    if (!s.subject?.some((x: { digest?: { sha256?: string } }) => x.digest?.sha256 === sha256)) return undefined;
    const build = s.predicate.buildDefinition;
    const { repository, path, ref } = build.externalParameters.workflow;
    const commit = build.resolvedDependencies?.[0]?.digest?.gitCommit;
    if (typeof repository !== 'string' || !/^[0-9a-f]{40}$/.test(commit ?? '')) return undefined;
    return { repository, workflow: String(path), ref: String(ref), commit };
  } catch {
    return undefined;
  }
}
