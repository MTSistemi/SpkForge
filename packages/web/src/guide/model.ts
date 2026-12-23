// Shape of guide.json and what the page and the PDF builder share.
// No imports: tools/manual/build.ts runs this file directly in Node.

export type GuideLang = 'it' | 'en';
export type Group = 'user' | 'tech';
type Both<T> = Record<GuideLang, T>;
export type Table = { head: string[]; rows: string[][] };

export type Block =
  | ({ t: 'p' | 'h' | 'note' | 'warn' | 'code' } & Both<string>)
  | ({ t: 'ul' | 'ol' } & Both<string[]>)
  /** A screenshot, public/guide/<key>.<lang>.jpg, made by tools/manual/shots.ts. */
  | ({ t: 'img'; key: string } & Both<string>)
  | ({ t: 'table' } & Both<Table>);

export interface Section { id: string; group: Group; title: Both<string>; blocks: Block[] }
export interface Guide { version: string; date: Both<string>; sections: Section[] }

/** PDF names, without the extension. */
export const MANUALS: Record<Group, Both<string>> = {
  user: { it: 'spkforge-manuale-utente', en: 'spkforge-user-manual' },
  tech: { it: 'spkforge-manuale-tecnico', en: 'spkforge-technical-manual' },
};

export type InlinePart =
  | { kind: 'text' | 'bold' | 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

/** The inline marks of a text: **bold** (may hold code), `code` and [text](https://…). */
export function readInline(text: string): InlinePart[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:https:\/\/|#|\/)[^)\s]*\))/).flatMap((part, i): InlinePart[] => {
    if (part === '') return [];
    if (i % 2 === 0) return [{ kind: 'text', text: part }];
    if (part.startsWith('`')) return [{ kind: 'code', text: part.slice(1, -1) }];
    if (part.startsWith('**')) return [{ kind: 'bold', text: part.slice(2, -2) }];
    const [, label, href] = /^\[(.+)\]\((.+)\)$/.exec(part)!;
    return [{ kind: 'link', text: label!, href: href! }];
  });
}

/** Everything written in a section, lower case, for the search box. */
export function searchText(section: Section, lang: GuideLang): string {
  const parts = [section.title[lang]];
  for (const b of section.blocks) {
    if (b.t === 'table') parts.push(...b[lang].head, ...b[lang].rows.flat());
    else parts.push(...[b[lang]].flat());
  }
  return parts.join(' ').toLowerCase();
}
