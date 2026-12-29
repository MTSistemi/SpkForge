import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { readInline, type Block } from '../../packages/web/src/guide/model.ts';
import { manual, readGuide } from './build.ts';

const guide = readGuide();
const blocks = guide.sections.flatMap((s) => s.blocks.map((b): [string, Block] => [s.id, b]));
const file = (path: string) => new URL(`../../${path}`, import.meta.url);

test('every text is there in both languages, with the same shape', () => {
  assert.equal(new Set(guide.sections.map((s) => s.id)).size, guide.sections.length, 'chapter ids are unique');
  for (const s of guide.sections) assert.ok(s.title.it && s.title.en, s.id);
  for (const [id, b] of blocks) {
    if (b.t === 'table') {
      assert.deepEqual([b.it.head.length, b.it.rows.length], [b.en.head.length, b.en.rows.length], `${id}: table`);
      for (const row of [...b.it.rows, ...b.en.rows]) assert.equal(row.length, b.it.head.length, `${id}: ${row[0]}`);
    } else if (b.t === 'ol' || b.t === 'ul') {
      assert.equal(b.it.length, b.en.length, `${id}: list "${b.en[0]}"`);
    } else assert.ok(b.it && b.en, `${id}: ${b.t}`);
  }
});

test('every picture exists in both languages, and none is left over', () => {
  const sizes = JSON.parse(readFileSync(file('packages/web/src/guide/shots.json'), 'utf8')) as Record<string, unknown>;
  const used = blocks.flatMap(([, b]) => (b.t === 'img' ? [`${b.key}.it`, `${b.key}.en`] : []));
  for (const name of used) assert.ok(existsSync(file(`packages/web/public/guide/${name}.jpg`)) && sizes[name], name);
  const shipped = readdirSync(file('packages/web/public/guide/')).filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4));
  assert.deepEqual(shipped.filter((name) => !used.includes(name)), []);
});

test('no mark is left unread, and links to chapters lead somewhere', () => {
  for (const [id, b] of blocks) {
    if (b.t === 'code' || b.t === 'h' || b.t === 'img') continue;
    const texts = b.t === 'table' ? [...b.it.rows.flat(), ...b.en.rows.flat()] : [b.it, b.en].flat();
    for (const part of texts.flatMap(readInline)) {
      if (part.kind === 'text') assert.doesNotMatch(part.text, /\*\*|`|\]\(/, `${id}: ${part.text}`);
      if (part.kind === 'link' && part.href.startsWith('#')) assert.ok(guide.sections.some((s) => `#${s.id}` === part.href), part.href);
    }
  }
});

test('the API table lists every address of the server', () => {
  const source = readFileSync(file('packages/server/src/http.ts'), 'utf8');
  const fixed = [...source.matchAll(/path === '(\/api\/[^']+)'/g)].map((m) => m[1]!);
  const withName = [...source.matchAll(/\/\^((?:\\\/[a-z]+)+)\\\/\(\[\^\/\]\+\)((?:\\\/[a-z]+)?)\$\//g)].map((m) => `${m[1]}/<x>${m[2]}`.replaceAll('\\', ''));
  assert.ok(fixed.length > 8 && withName.length > 3, 'the addresses are still found in http.ts');
  const api = guide.sections.find((s) => s.id === 'api')!.blocks.find((b) => b.t === 'table')!;
  for (const lang of ['it', 'en'] as const) {
    const listed = api[lang].rows.map((r) => r[0]!.replace(/<[^>]+>/g, '<x>').replace(/\?.*/, '`'));
    for (const path of new Set([...fixed, ...withName])) assert.ok(listed.some((l) => l.endsWith(` ${path}\``)), `${lang}: ${path}`);
  }
});

test('the version is the one of the ZeroTier we build', () => {
  const upstream = JSON.parse(readFileSync(file('recipes/zt-syno-net/upstream.json'), 'utf8')) as { version: string };
  assert.equal(guide.version.split('-')[0], upstream.version);
});

test('the printed manual holds every chapter of its group', () => {
  const html = manual(guide, 'tech', 'en');
  for (const s of guide.sections) assert.equal(html.includes(`<section id="${s.id}">`), s.group === 'tech', s.id);
});

test('a note that closes a chapter is printed in one piece with what it refers to', () => {
  const html = manual(guide, 'user', 'en');
  const closing = html.match(/<div class="closing">.*?<\/section>/gs) ?? [];
  assert.ok(closing.some((c) => c.includes('<h3>2. Install it</h3>') && c.includes('<ol>') && c.includes('class="warn"')));
  for (const s of guide.sections.filter((x) => x.group === 'user')) {
    const last = s.blocks.at(-1)!;
    const text = html.slice(html.indexOf(`<section id="${s.id}">`)).split('</section>')[0]!;
    const expected = (last.t === 'note' || last.t === 'warn') && s.blocks.at(-2)!.t !== 'table';
    assert.equal(text.includes('class="closing"'), expected, s.id);
  }
});
