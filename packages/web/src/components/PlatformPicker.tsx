// Searchable picker of a NAS model or platform (ARIA 1.2 combobox with a
// grouped listbox). Typing looks through the models first: people know those.
// Platforms are grouped by CPU family with friendly labels.

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Family, Model, Platform } from '../api.ts';
import { FAMILY_ORDER } from '../format.ts';
import { useI18n } from '../i18n.tsx';
import { IconChevron, IconSearch, IconX } from './Icons.tsx';

/** A platform, and the model it was found by if any. Empty strings: nothing chosen. */
export interface Choice { platform: string; model: string }

interface Option extends Choice { family: Family | null }

interface PlatformPickerProps {
  platforms: Platform[];
  models: Model[];
  value: Choice;
  onChange(choice: Choice): void;
  labelId: string;
}

const MAX_MODELS = 20;

/** "ds 920 plus" and "DS920+" are the same model. */
function modelKey(text: string): string {
  return text.toLowerCase().replace(/plus/g, '+').replace(/[^a-z0-9+]/g, '');
}

/** Models holding the typed text: those with DSM 7 first, then those that start with it. */
function findModels(models: Model[], query: string): Model[] {
  const key = modelKey(query);
  if (key.length < 2) return [];
  const rank = (m: Model) => (m.family ? 0 : 2) + (modelKey(m.model).startsWith(key) ? 0 : 1);
  return models.filter((m) => modelKey(m.model).includes(key)).sort((a, b) => rank(a) - rank(b)).slice(0, MAX_MODELS);
}

export function PlatformPicker({ platforms, models, value, onChange, labelId }: PlatformPickerProps) {
  const { t } = useI18n();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Near the bottom of the window the list would open out of sight. Typing
  // interrupts a scroll under way, so this runs again for each letter.
  useEffect(() => {
    if (open) listRef.current?.scrollIntoView({ block: 'nearest' });
  }, [open, query]);

  const family = platforms.find((p) => p.platform === value.platform)?.family;
  const shownText = open ? query : value.model || value.platform;

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byFamily = new Map<Family, Option[]>();
    for (const p of platforms) {
      if (q && !p.platform.includes(q) && !t.families[p.family].toLowerCase().includes(q) && !p.family.includes(q)) continue;
      byFamily.set(p.family, [...(byFamily.get(p.family) ?? []), { ...p, model: '' }]);
    }
    const found: { key: string; label: string; items: Option[] }[] = FAMILY_ORDER.filter((f) => byFamily.has(f))
      .map((f) => ({ key: f, label: t.families[f], items: byFamily.get(f)! }));
    const matches = findModels(models, q);
    return matches.length > 0 ? [{ key: 'models', label: t.fit.models, items: matches as Option[] }, ...found] : found;
  }, [platforms, models, query, t]);

  const flat = groups.flatMap((g) => g.items);
  const activeItem = flat[Math.min(active, flat.length - 1)];
  const optionId = (item: Option) => `${listId}-${item.model ? `m-${item.model}` : item.platform}`;
  const isSelected = (item: Option) => item.platform === value.platform && item.model === value.model;
  const selectedIndex = () => Math.max(0, flat.findIndex(isSelected));

  function choose({ platform, model }: Option) {
    onChange({ platform, model });
    setOpen(false);
    setQuery('');
  }

  function scrollActive(index: number) {
    const item = flat[index];
    if (!item) return;
    requestAnimationFrame(() => document.getElementById(optionId(item))?.scrollIntoView({ block: 'nearest' }));
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        const start = selectedIndex();
        setActive(start);
        scrollActive(start);
        return;
      }
      const next = event.key === 'ArrowDown' ? Math.min(flat.length - 1, active + 1) : Math.max(0, active - 1);
      setActive(next);
      scrollActive(next);
    } else if (event.key === 'Enter') {
      if (open && activeItem) {
        event.preventDefault();
        choose(activeItem);
      }
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setQuery('');
      }
    } else if (event.key === 'Home' && open) {
      event.preventDefault();
      setActive(0);
      scrollActive(0);
    } else if (event.key === 'End' && open) {
      event.preventDefault();
      setActive(flat.length - 1);
      scrollActive(flat.length - 1);
    }
  }

  return (
    <div className="picker" data-open={open || undefined}>
      <div className="picker-field">
        <IconSearch className="picker-search" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-labelledby={labelId}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && activeItem ? optionId(activeItem) : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={t.fit.platformPlaceholder}
          value={shownText}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => {
            setOpen(true);
            setActive(selectedIndex());
          }}
          onBlur={(e) => {
            if (!listRef.current?.contains(e.relatedTarget as Node | null)) {
              setOpen(false);
              setQuery('');
            }
          }}
          onKeyDown={onKeyDown}
        />
        {value.platform && !open && (
          <span className="picker-family" aria-hidden="true">
            {value.model ? <span className="mono">{value.platform}</span> : family && t.families[family]}
          </span>
        )}
        {value.platform && !open ? (
          <button type="button" className="picker-clear" aria-label={t.fit.clear} title={t.fit.clear} onClick={() => { onChange({ platform: '', model: '' }); inputRef.current?.focus(); }}>
            <IconX />
          </button>
        ) : (
          <IconChevron className="picker-chevron" />
        )}
      </div>

      <ul ref={listRef} id={listId} role="listbox" aria-labelledby={labelId} className="picker-list" hidden={!open} tabIndex={-1}>
        {groups.length === 0 && <li className="picker-empty" role="presentation">{t.fit.noMatch}</li>}
        {groups.map((group) => (
          <li key={group.key} role="presentation">
            <ul role="group" aria-labelledby={`${listId}-g-${group.key}`}>
              <li role="presentation" id={`${listId}-g-${group.key}`} className="picker-group">
                {group.label} {group.key !== 'models' && <span className="mono">{group.key}</span>}
              </li>
              {group.items.map((item) => (
                <li
                  key={item.model || item.platform}
                  id={optionId(item)}
                  role="option"
                  aria-selected={isSelected(item)}
                  data-active={activeItem === item || undefined}
                  className="picker-option"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(flat.indexOf(item))}
                  onClick={() => choose(item)}
                >
                  {item.model || item.platform}
                  {item.model && <span className="picker-of">{item.family ? item.platform : t.fit.noDsm7}</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
