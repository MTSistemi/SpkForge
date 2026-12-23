// The guide page and the PDF manuals come from the same file, guide.json:
// Italian and English side by side, block by block. tools/manual/build.ts turns
// it into the PDFs linked here.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import guideData from './guide.json';
import shotSizes from './shots.json';
import { IconDownload } from '../components/Icons.tsx';
import { useI18n, type Lang } from '../i18n.tsx';
import { MANUALS, readInline, searchText, type Block, type Group, type Guide } from './model.ts';
import './Guide.css';

const GUIDE = guideData as unknown as Guide;
const SIZES = shotSizes as unknown as Record<string, [number, number]>;
const GROUPS: Group[] = ['user', 'tech'];

function Inline({ text }: { text: string }): ReactNode {
  return readInline(text).map((part, i) => {
    if (part.kind === 'code') return <code key={i}>{part.text}</code>;
    if (part.kind === 'bold') return <strong key={i}><Inline text={part.text} /></strong>;
    if (part.kind === 'link') return <a key={i} href={part.href} rel="noopener noreferrer">{part.text}</a>;
    return part.text;
  });
}

function BlockView({ block, lang }: { block: Block; lang: Lang }) {
  switch (block.t) {
    case 'p': return <p><Inline text={block[lang]} /></p>;
    case 'h': return <h3>{block[lang]}</h3>;
    case 'note':
    case 'warn': return <div className={`guide-${block.t}`}><Inline text={block[lang]} /></div>;
    case 'code': return <pre className="guide-code" tabIndex={0}><code>{block[lang]}</code></pre>;
    case 'ul': return <ul>{block[lang].map((x, i) => <li key={i}><Inline text={x} /></li>)}</ul>;
    case 'ol': return <ol>{block[lang].map((x, i) => <li key={i}><Inline text={x} /></li>)}</ol>;
    case 'img': {
      const name = `${block.key}.${lang}`;
      const [width, height] = SIZES[name] ?? [];
      return (
        <figure>
          <a href={`/guide/${name}.jpg`}><img src={`/guide/${name}.jpg`} alt={block[lang]} width={width} height={height} loading="lazy" /></a>
          <figcaption>{block[lang]}</figcaption>
        </figure>
      );
    }
    case 'table': return (
      <div className="guide-table" tabIndex={0}>
        <table>
          <thead><tr>{block[lang].head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{block[lang].rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j}><Inline text={c} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
}

export function GuidePage() {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return GUIDE.sections.filter((s) => {
      const text = searchText(s, lang);
      return words.every((w) => text.includes(w));
    });
  }, [query, lang]);

  useEffect(() => {
    document.title = `${t.guide.title} — SpkForge`;
    return () => { document.title = 'SpkForge — package source for Synology DSM 7'; };
  }, [t]);
  // The page loads on demand: an address with a chapter is followed once it is here.
  useEffect(() => { document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, []);

  const groups = GROUPS.map((group) => ({ group, sections: shown.filter((s) => s.group === group) })).filter((g) => g.sections.length > 0);

  return (
    <div className="wrap guide">
      <header className="guide-head">
        <p className="kicker">{t.guide.version(GUIDE.version, GUIDE.date[lang])}</p>
        <h1 className="h2">{t.guide.title}</h1>
        <p className="lead">{t.guide.lead}</p>
        <div className="guide-pdfs">
          {GROUPS.map((group) => (
            <a key={group} className="btn" href={`/guide/${MANUALS[group][lang]}.pdf`}><IconDownload />{t.guide.groups[group]} (PDF)</a>
          ))}
        </div>
      </header>

      <div className="guide-grid">
        <aside className="guide-side">
          <input
            className="input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.guide.search}
            aria-label={t.guide.search}
          />
          <nav aria-label={t.guide.toc}>
            {groups.map(({ group, sections }) => (
              <div key={group}>
                <p className="guide-group">{t.guide.groups[group]}</p>
                <ul>{sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title[lang]}</a></li>)}</ul>
              </div>
            ))}
          </nav>
          <p role="status" className="guide-none">{shown.length === 0 && t.guide.noMatch}</p>
        </aside>

        <div className="guide-text">
          {groups.map(({ group, sections }) => (
            <div key={group}>
              <p className="guide-group guide-group-main">{t.guide.groups[group]}</p>
              {sections.map((s) => (
                <section key={s.id} id={s.id} className="guide-section">
                  <h2>{s.title[lang]}</h2>
                  {s.blocks.map((b, i) => <BlockView key={i} block={b} lang={lang} />)}
                </section>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
