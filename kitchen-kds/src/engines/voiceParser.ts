import type { PrepStation } from '@kitchenroof/shared-contracts';

export type ParsedVoiceIntent =
  | { type: 'BUMP_ORDER'; orderRef: string }
  | { type: 'RECALL_LAST' }
  | { type: 'AUTO_86_ITEM'; itemNameQuery: string; available: boolean }
  | { type: 'SWITCH_STATION'; station: PrepStation | 'ALL' }
  | { type: 'UNKNOWN'; transcript: string };

const STATION_ALIASES: Array<{ keywords: string[]; station: PrepStation | 'ALL' }> = [
  { keywords: ['all', 'everything'], station: 'ALL' },
  { keywords: ['tandoor', 'grill', 'dum', 'biryani'], station: 'STATION_DUM_TANDOOR' },
  { keywords: ['fryer', 'fries', 'burger', 'smash'], station: 'STATION_GRILL_FRY' },
  { keywords: ['wok', 'curry', 'asian', 'noodle'], station: 'STATION_WOK' },
  { keywords: ['cold', 'dessert', 'shake', 'sweet'], station: 'STATION_COLD_DESSERT' },
  { keywords: ['expo', 'pack', 'packing', 'dispatch'], station: 'STATION_PACKING' },
];

/**
 * Deterministic hands-free KDS voice command parser supporting rush-hour speech inputs:
 * - "Bump order 104" / "Bump KR 4812"
 * - "Recall last order" / "Undo last bump"
 * - "86 Chicken Tikka" / "Out of stock Brioche" / "Restore Chicken Biryani"
 * - "Show fryer station"
 */
export function parseKitchenVoiceCommand(transcript: string): ParsedVoiceIntent {
  const cleaned = transcript.trim();
  const lower = cleaned.toLowerCase();

  if (!lower) {
    return { type: 'UNKNOWN', transcript };
  }

  if (
    lower.includes('recall last') ||
    lower.includes('undo last') ||
    lower === 'recall' ||
    lower === 'undo'
  ) {
    return { type: 'RECALL_LAST' };
  }

  const bumpMatch = /\bbump(?:\s+order)?\s+#?([a-z0-9-]+)\b/i.exec(cleaned);
  if (bumpMatch?.[1]) {
    return { type: 'BUMP_ORDER', orderRef: bumpMatch[1].toUpperCase() };
  }

  const out86Match = /^(?:mark\s+)?(?:86|out of stock|sold out)\s+(.+)$/i.exec(cleaned);
  if (out86Match?.[1]) {
    return {
      type: 'AUTO_86_ITEM',
      itemNameQuery: out86Match[1].trim(),
      available: false,
    };
  }

  const restoreMatch = /^(?:restore|in stock|enable)\s+(.+)$/i.exec(cleaned);
  if (restoreMatch?.[1]) {
    return {
      type: 'AUTO_86_ITEM',
      itemNameQuery: restoreMatch[1].trim(),
      available: true,
    };
  }

  if (lower.includes('station') || lower.startsWith('show ')) {
    for (const alias of STATION_ALIASES) {
      if (alias.keywords.some((kw) => lower.includes(kw))) {
        return { type: 'SWITCH_STATION', station: alias.station };
      }
    }
  }

  return { type: 'UNKNOWN', transcript };
}
