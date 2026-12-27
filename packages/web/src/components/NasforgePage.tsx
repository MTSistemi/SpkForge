// Packages for NASforge, on their own page: they do not run on a Synology NAS.

import { useEffect } from 'react';
import { useResource, type NasforgePackage } from '../api.ts';
import { useI18n } from '../i18n.tsx';
import { Link } from '../router.tsx';
import { IconArrowLeft, IconExternal } from './Icons.tsx';
import { ErrorState, Loading, Skeleton } from './States.tsx';
import './PackagePage.css';

const ARCH: Record<string, string> = { arm64: 'ARM 64-bit', amd64: 'Intel/AMD 64-bit' };

export function NasforgePage() {
  const { t, pick } = useI18n();
  const list = useResource<NasforgePackage[]>('/api/nasforge/packages');
  useEffect(() => {
    document.title = `${t.nasforge.title} — SpkForge`;
    return () => { document.title = 'SpkForge — package source for Synology DSM 7'; };
  }, [t]);
  const apps = list.status === 'ok' ? list.data.filter((p) => p.kind !== 'system') : [];

  return (
    <section className="section" aria-labelledby="nasforge-title">
      <div className="wrap">
        <nav className="crumbs" aria-label="Breadcrumb"><Link href="/"><IconArrowLeft />SpkForge</Link></nav>
        <div className="section-head">
          <p className="kicker">{t.nasforge.kicker}</p>
          <h1 id="nasforge-title" className="h2">{t.nasforge.title}</h1>
          <p className="lead">{t.nasforge.lead}</p>
        </div>
        {list.status === 'loading' && <Loading><Skeleton height="8rem" /></Loading>}
        {list.status === 'error' && <ErrorState onRetry={list.reload} />}
        {list.status === 'ok' && apps.length === 0 && <div className="state"><p>{t.nasforge.empty}</p></div>}
        {apps.length > 0 && (
          <ul className="pkg-grid">
            {apps.map((p) => (
              <li key={p.id}>
                <article className="pkg-card pkg-card-flat">
                  <span className="pkg-icon pkg-letter" style={{ background: p.color || undefined }} aria-hidden="true">{pick(p.name).slice(0, 1)}</span>
                  <div className="pkg-main">
                    <header className="pkg-head">
                      <h2 className="pkg-name">{pick(p.name)}</h2>
                      <span className="pkg-version"><span className="mono">{p.version}</span></span>
                    </header>
                    <p className="pkg-desc">{pick(p.description)}</p>
                    <div className="chips">{p.arch.map((a) => <span key={a} className="chip">{ARCH[a] ?? a}</span>)}</div>
                  </div>
                  <footer className="pkg-foot">
                    <span>{p.license}</span>
                    <a href={p.website} rel="noopener noreferrer" className="pkg-open">{t.nasforge.website}<IconExternal /></a>
                  </footer>
                </article>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
