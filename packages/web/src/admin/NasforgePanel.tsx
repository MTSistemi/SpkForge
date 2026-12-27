// The signed packages of NASforge: publish, change channel, withdraw, restore.

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, invalidate, type Channel, type NasforgePackage } from '../api.ts';
import { IconAlert, IconCheck, IconUpload } from '../components/Icons.tsx';
import { Skeleton } from '../components/States.tsx';
import { formatDate } from '../format.ts';
import { useI18n } from '../i18n.tsx';
import { admin, type Problem } from './adminApi.ts';

interface Sent { name: string; problems: Problem[] }

export function NasforgePanel({ token, fail, toast }: { token: string; fail(e: unknown): boolean; toast(kind: 'ok' | 'bad', text: string): void }) {
  const { t, lang, pick } = useI18n();
  const [rows, setRows] = useState<NasforgePackage[] | null>(null);
  const [busy, setBusy] = useState('');
  const [sent, setSent] = useState<Sent[]>([]);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setRows(await admin.nasforge(token));
      invalidate('/api/nasforge');
    } catch (error) {
      setRows([]);
      fail(error);
    }
  }, [token, fail]);
  useEffect(() => { void load(); }, [load]);

  async function send(list: FileList | null) {
    if (!list?.length) return;
    setBusy('upload');
    setSent([]);
    // Archives first: the server refuses a release whose archive is missing.
    const files = [...list].sort((a, b) => Number(a.name.endsWith('.json')) - Number(b.name.endsWith('.json')));
    for (const file of files) {
      let problems: Problem[] = [];
      try {
        if (file.name.endsWith('.json')) ({ problems } = await admin.publishNasforge(token, file));
        else await admin.nasforgeArchive(token, file);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          fail(error);
          return;
        }
        problems = [{ code: '', message: error instanceof Error ? error.message : String(error) }];
      }
      setSent((done) => [...done, { name: file.name, problems }]);
    }
    setBusy('');
    await load();
  }

  async function act(p: NasforgePackage, action: 'channel' | 'withdraw' | 'restore', channel?: Channel) {
    const name = `${p.id} ${p.version}`;
    setBusy(name);
    try {
      await admin.nasforgeAction(token, p.id, p.version, action, channel);
      toast('ok', action === 'withdraw' ? t.admin.withdrawn(name) : action === 'restore' ? t.admin.restored(name) : t.admin.channelSet(name, t.channel[channel!]));
      await load();
    } catch (error) {
      fail(error);
    } finally {
      setBusy('');
    }
  }

  return (
    <section id="adm-nasforge" className="panel" aria-labelledby="nasforge-adm-title">
      <header className="panel-head panel-head-row">
        <div>
          <h2 id="nasforge-adm-title">{t.admin.nasforgeTitle}</h2>
          <p>{t.admin.nasforgeLead}</p>
        </div>
        <button type="button" className="btn btn-sm btn-primary" disabled={busy !== ''} onClick={() => input.current?.click()}>
          <IconUpload />{t.admin.nasforgeUpload}
        </button>
        <input ref={input} type="file" accept=".json,.gz" multiple className="visually-hidden" tabIndex={-1} aria-label={t.admin.nasforgeUpload}
          onChange={(e) => { const { files } = e.target; void send(files).finally(() => { if (input.current) input.current.value = ''; }); }} />
      </header>
      {sent.length > 0 && (
        <ul className="uploads" role="status">
          {sent.map((f) => (
            <li key={f.name} className="upload" data-state={f.problems.length ? 'rejected' : 'published'}>
              <div className="upload-row">
                {f.problems.length ? <IconAlert className="upload-icon" /> : <IconCheck className="upload-icon" />}
                <span className="upload-name mono" translate="no">{f.name}</span>
                <span className="upload-state">{f.problems.length ? t.admin.rejected : t.admin.accepted}</span>
              </div>
              {f.problems.map((p) => <p key={p.code} className="upload-msg">{t.admin.problems[p.code] ?? p.message}</p>)}
            </li>
          ))}
        </ul>
      )}
      {rows === null ? (
        <div className="panel-skel"><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /></div>
      ) : rows.length === 0 ? (
        <p className="panel-empty">{t.nasforge.empty}</p>
      ) : (
        <ul className="releases">
          {rows.map((p) => {
            const name = `${p.id} ${p.version}`;
            return (
              <li key={name} aria-busy={busy === name || undefined}>
                <div>
                  <span className="release-tag">{pick(p.name)} <span className="mono" translate="no">{p.version}</span></span>
                  <span className="a-sub">{formatDate(p.publishedAt, lang)}{p.arch.length > 0 && ` · ${p.arch.join(', ')}`} · {t.admin.nasforgeKey} <span className="mono" translate="no">{p.keyId}</span></span>
                </div>
                {p.withdrawn ? (
                  <button type="button" className="btn btn-sm" disabled={busy !== ''} onClick={() => void act(p, 'restore')}>{t.admin.restore}</button>
                ) : (
                  <div className="nasforge-actions">
                    <div className="seg seg-channel" role="group" aria-label={t.admin.channelOf(name)}>
                      {(['stable', 'beta'] as const).map((c) => (
                        <button key={c} type="button" aria-pressed={p.channel === c} data-channel={c} disabled={busy !== ''}
                          onClick={() => p.channel !== c && void act(p, 'channel', c)}>{t.channel[c]}</button>
                      ))}
                    </div>
                    <button type="button" className="btn btn-sm" disabled={busy !== ''} aria-label={`${t.admin.withdraw} ${name}`} onClick={() => void act(p, 'withdraw')}>{t.admin.withdraw}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
