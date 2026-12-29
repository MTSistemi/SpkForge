// The manuals as HTML for WeasyPrint, from the same guide.json as the Guide page.
//
//   node tools/manual/build.ts [out dir]      default tools/manual/out
//   weasyprint <out dir>/<name>.html <name>.pdf
//
// Dockerfile runs both, so the PDFs of the site always match its text.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MANUALS, readInline, type Block, type Group, type Guide, type GuideLang } from '../../packages/web/src/guide/model.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const url = (path: string) => pathToFileURL(join(ROOT, path)).href;

const LABELS = {
  it: { user: 'Manuale utente', tech: 'Manuale tecnico', userSub: 'Installare e usare ZeroTier su un NAS Synology, gestire la sorgente', techSub: 'Architettura, installazione, sicurezza, backup, emergenze e API', toc: 'Indice', version: 'Versione', page: 'pagina', of: 'di' },
  en: { user: 'User manual', tech: 'Technical manual', userSub: 'Install and use ZeroTier on a Synology NAS, run the source', techSub: 'Architecture, installation, security, backup, emergencies and API', toc: 'Contents', version: 'Version', page: 'page', of: 'of' },
};

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(text: string): string {
  return readInline(text).map((part) => {
    if (part.kind === 'code') return `<code>${escape(part.text)}</code>`;
    if (part.kind === 'bold') return `<strong>${inline(part.text)}</strong>`;
    if (part.kind === 'link') return `<a href="${escape(part.href)}">${escape(part.text)}</a>`;
    return escape(part.text);
  }).join('');
}

function render(block: Block, lang: GuideLang): string {
  switch (block.t) {
    case 'p': return `<p>${inline(block[lang])}</p>`;
    case 'h': return `<h3>${escape(block[lang])}</h3>`;
    case 'note':
    case 'warn': return `<div class="${block.t}">${inline(block[lang])}</div>`;
    case 'code': return `<pre>${escape(block[lang])}</pre>`;
    case 'ul':
    case 'ol': return `<${block.t}>${block[lang].map((x) => `<li>${inline(x)}</li>`).join('')}</${block.t}>`;
    case 'img': return `<figure><img src="${url(`packages/web/public/guide/${block.key}.${lang}.jpg`)}" alt=""><figcaption>${escape(block[lang])}</figcaption></figure>`;
    case 'table': {
      const { head, rows } = block[lang];
      return `<table><thead><tr>${head.map((h) => `<th>${escape(h)}</th>`).join('')}</tr></thead><tbody>${
        rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
  }
}

// A note that closes a chapter must not end up alone on a page: it is kept in
// one piece with the block it belongs to, and with that block's heading. A
// table may be longer than a page, so it is left free to break.
function chapter(blocks: Block[], lang: GuideLang): string {
  const kind = (fromEnd: number) => blocks.at(-fromEnd)?.t;
  const closes = (kind(1) === 'note' || kind(1) === 'warn') && kind(2) !== undefined && kind(2) !== 'table';
  const kept = !closes ? 0 : kind(3) === 'h' ? 3 : 2;
  const html = (list: Block[]) => list.map((b) => render(b, lang)).join('\n');
  const split = blocks.length - kept;
  return html(blocks.slice(0, split)) + (kept ? `\n<div class="closing">${html(blocks.slice(split))}</div>` : '');
}

function css(title: string, lang: GuideLang): string {
  const l = LABELS[lang];
  const font = (family: string, file: string, weight: string) =>
    `@font-face{font-family:"${family}";font-weight:${weight};src:url("${url(`node_modules/${file}`)}") format("woff2")}`;
  return `
${font('Plex', '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2', '400')}
${font('Plex', '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2', '700')}
${font('Plex Mono', '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2', '400')}
@page{size:A4;margin:20mm 18mm 20mm;
  @bottom-left{content:"SpkForge — ${title}";font:8pt Plex,sans-serif;color:#5b6168}
  @bottom-right{content:"${l.page} " counter(page) " ${l.of} " counter(pages);font:8pt Plex,sans-serif;color:#5b6168}}
@page cover{margin:0;background:#17191c;@bottom-left{content:none}@bottom-right{content:none}}
*{box-sizing:border-box}
body{margin:0;font:10pt/1.5 Plex,"DejaVu Sans",sans-serif;color:#17191c}
.cover{page:cover;break-after:page;height:297mm;padding:70mm 24mm 0;color:#ebe8e1}
.cover img{width:30mm;height:30mm;border-radius:5mm}
.cover h1{font-size:40pt;line-height:1.1;margin:8mm 0 4mm}
.cover .title{font-size:20pt;color:#f28c4f;margin:0}
.cover .sub{font-size:12pt;color:#c5c9ce;margin:3mm 0 0}
.cover .meta{margin-top:70mm;font-size:10pt;color:#9aa1a9}
.toc{break-after:page}
.toc h2{font-size:18pt}
.toc ol{padding-left:7mm}
.toc li{margin:2mm 0}
.toc a{color:inherit;text-decoration:none}
.toc a::after{content:leader(". ") target-counter(attr(href),page);color:#5b6168}
section{break-before:page}
section:first-of-type{break-before:auto}
h2{font-size:18pt;line-height:1.2;margin:0 0 5mm;padding-bottom:2mm;border-bottom:.6mm solid #b4501d}
h3{font-size:12.5pt;line-height:1.3;margin:6mm 0 2mm;break-after:avoid}
p{margin:2.5mm 0;orphans:3;widows:3}
ul,ol{margin:2.5mm 0;padding-left:7mm}
li{margin:1.4mm 0;break-inside:avoid}
section ol{break-inside:avoid}
ol>li::marker{font-weight:700;color:#a94a19}
a{color:#a94a19}
code{font-family:"Plex Mono","DejaVu Sans Mono",monospace;font-size:8.8pt;background:#ebe8e1;padding:0 .8mm;border-radius:.6mm;overflow-wrap:anywhere}
pre{font:8pt/1.55 "Plex Mono","DejaVu Sans Mono",monospace;background:#f3f1ec;border:.25mm solid #dcd8cf;border-radius:1.5mm;padding:3mm 4mm;white-space:pre-wrap;break-inside:avoid}
figure{margin:4mm 0;break-inside:avoid}
figure img{display:block;max-width:100%;max-height:98mm;border:.25mm solid #bfbab0;border-radius:1.5mm}
figcaption{font-size:8.5pt;color:#5b6168;margin-top:1.5mm}
.note,.warn{margin:3.5mm 0;padding:2.5mm 4mm;border:.25mm solid #dcd8cf;border-radius:1.5mm;background:#fbfaf7;break-inside:avoid}
.warn{border-color:#c9a24a;background:#fbf3df}
.closing{break-inside:avoid}
table{width:100%;border-collapse:collapse;margin:3.5mm 0;font-size:9pt}
th{text-align:left;color:#5b6168;border-bottom:.4mm solid #bfbab0;padding:1.5mm 2mm}
td{vertical-align:top;border-bottom:.2mm solid #dcd8cf;padding:1.8mm 2mm}
tr{break-inside:avoid}`;
}

export function manual(guide: Guide, group: Group, lang: GuideLang): string {
  const l = LABELS[lang];
  const sections = guide.sections.filter((s) => s.group === group);
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>SpkForge — ${l[group]}</title>
<meta name="author" content="MTSistemi"><style>${css(l[group], lang)}</style></head><body>
<div class="cover"><img src="${url('packages/web/public/favicon.svg')}" alt=""><h1>SpkForge</h1><p class="title">${l[group]}</p><p class="sub">${escape(l[`${group}Sub`])}</p>
<p class="meta">${l.version} ${escape(guide.version)} · ${escape(guide.date[lang])}<br>MTSistemi · https://github.com/MTSistemi/SpkForge</p></div>
<nav class="toc"><h2>${l.toc}</h2><ol>${sections.map((s) => `<li><a href="#${s.id}">${escape(s.title[lang])}</a></li>`).join('')}</ol></nav>
${sections.map((s, i) => `<section id="${s.id}"><h2>${i + 1}. ${escape(s.title[lang])}</h2>${chapter(s.blocks, lang)}</section>`).join('\n')}
</body></html>`;
}

export function readGuide(): Guide {
  return JSON.parse(readFileSync(join(ROOT, 'packages/web/src/guide/guide.json'), 'utf8')) as Guide;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? join(ROOT, 'tools/manual/out'));
  mkdirSync(out, { recursive: true });
  const guide = readGuide();
  for (const group of ['user', 'tech'] as const) {
    for (const lang of ['it', 'en'] as const) writeFileSync(join(out, `${MANUALS[group][lang]}.html`), manual(guide, group, lang));
  }
  console.log(`4 manuals written to ${out}`);
}
