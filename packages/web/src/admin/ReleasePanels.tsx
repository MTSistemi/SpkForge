// Import from GitHub releases, and the files withdrawn from the catalog.

import { useCallback, useEffect, useState } from 'react';
import type { Channel } from '../api.ts';
import { IconAlert, IconCheck, IconDownload, IconRefresh } from '../components/Icons.tsx';
import { Skeleton } from '../components/States.tsx';
import { formatBytes, formatDate } from '../format.ts';
import { useI18n } from '../i18n.tsx';
import { admin, type ImportResult, type Release, type WithdrawnFile } from './adminApi.ts';

interface PanelProps {
  token: string;
  onDone(): Promise<void>;
  fail(e: unknown): boolean;
  toast(kind: 'ok' | 'bad', text: string): void;
}

export function ImportPanel({ token, repo, onDone, fail, toast }: PanelProps & { repo: string }) {
  const { t, lang } = useI18n();
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [channel, setChannel] = useState<Channel>('beta');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  const load = useCallback(async () => {
    setBusy('list');
    try {
      setReleases(await admin.releases(token));
    } catch (error) {
      setReleases([]);
      fail(error);
    } finally {
      setBusy('');
    }
  }, [token, fail]);
  useEffect(() => { void load(); }, [load]);

  async function run(tag: string) {
    setBusy(tag);
    setResult(null);
    try {
      const r = await admin.importRelease(token, tag, channel);
      setResult(r);
      const bad = r.files.filter((f) => f.status === 'rejected').length;
      toast(bad ? 'bad' : 'ok', bad ? t.admin.importPartly(bad) : t.admin.importDone(tag));
      await onDone();
      await load();
    } catch (error) {
      fail(error);
    } finally {
      setBusy('');
    }
  }

  return (
    <section id="adm-import" className="panel" aria-labelledby="import-title">
      <header className="panel-head panel-head-row">
        <div>
          <h2 id="import-title">{t.admin.importTitle}</h2>
          <p>{t.admin.importLead} <code translate="no">{repo}</code></p>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={busy !== ''}>
          <IconRefresh className={busy === 'list' ? 'spin' : undefined} />{t.admin.importCheck}
        </button>
      </header>
      <div className="import-channel">
        <span id="import-channel-label">{t.admin.importChannel}</span>
        <div className="seg seg-channel" role="group" aria-labelledby="import-channel-label">
          {(['beta', 'stable'] as const).map((c) => (
            <button key={c} type="button" aria-pressed={channel === c} data-channel={c} onClick={() => setChannel(c)}>{t.channel[c]}</button>
          ))}
        </div>
      </div>
      {releases === null ? (
        <div className="panel-skel"><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /></div>
      ) : releases.length === 0 ? (
        <p className="panel-empty">{t.admin.importEmpty}</p>
      ) : (
        <ul className="releases">
          {releases.slice(0, 5).map((r) => (
            <li key={r.tag}>
              <div>
                <span className="mono release-tag" translate="no">{r.tag}</span>
                <span className="a-sub">{r.publishedAt && formatDate(Date.parse(r.publishedAt), lang)} · {t.page.files(r.files.length)}</span>
              </div>
              {r.imported ? (
                <span className="release-done"><IconCheck />{t.admin.importedAlready}</span>
              ) : (
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void run(r.tag)} disabled={busy !== ''} aria-busy={busy === r.tag || undefined}>
                  <IconDownload />{busy === r.tag ? t.admin.importing : t.admin.importRun}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {result && (
        <ul className="uploads" role="status">
          {result.files.map((f) => (
            <li key={f.fileName} className="upload" data-state={f.status === 'rejected' ? 'rejected' : 'published'}>
              <div className="upload-row">
                {f.status === 'rejected' ? <IconAlert className="upload-icon" /> : <IconCheck className="upload-icon" />}
                <span className="upload-name mono" translate="no">{f.fileName}</span>
                <span className="upload-state">{f.status === 'rejected' ? t.admin.rejected : f.status === 'unchanged' ? t.admin.importUnchanged : t.admin.published}</span>
              </div>
              {f.problems.map((p) => <p key={p.code} className="upload-msg">{t.admin.problems[p.code] ?? p.message}</p>)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Shown only when there is something to restore. */
export function WithdrawnPanel({ rows, token, onDone, fail, toast }: PanelProps & { rows: WithdrawnFile[] }) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState('');
  if (rows.length === 0) return null;

  async function restore(fileName: string) {
    setBusy(fileName);
    try {
      await admin.restore(token, fileName);
      toast('ok', t.admin.restored(fileName));
      await onDone();
    } catch (error) {
      fail(error);
    } finally {
      setBusy('');
    }
  }

  return (
    <section id="adm-withdrawn" className="panel" aria-labelledby="withdrawn-title">
      <header className="panel-head">
        <h2 id="withdrawn-title">{t.admin.withdrawnTitle}</h2>
        <p>{t.admin.withdrawnLead}</p>
      </header>
      <ul className="releases">
        {rows.map((f) => (
          <li key={f.fileName}>
            <div>
              <span className="mono release-tag" translate="no">{f.fileName}</span>
              <span className="a-sub">{formatBytes(f.size, lang)}</span>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => void restore(f.fileName)} disabled={busy !== ''}>{t.admin.restore}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
