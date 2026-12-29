// Search of a NAS model by what people type.

import type { Model } from './api.ts';

const MAX_MODELS = 20;

/** "ds 920 plus", "Synology DS920+" and "DS920+" are the same model. */
function modelKey(text: string): string {
  return text.toLowerCase().replace(/synology|diskstation|rackstation|flashstation/g, '').replace(/plus/g, '+').replace(/[^a-z0-9+]/g, '');
}

/** Models holding the typed text: those with DSM 7 first, then those that start with it. */
export function findModels(models: Model[], query: string): Model[] {
  const key = modelKey(query);
  if (key.length < 2) return [];
  const rank = (m: Model) => (m.family ? 0 : 2) + (modelKey(m.model).startsWith(key) ? 0 : 1);
  return models.filter((m) => modelKey(m.model).includes(key)).sort((a, b) => rank(a) - rank(b)).slice(0, MAX_MODELS);
}
