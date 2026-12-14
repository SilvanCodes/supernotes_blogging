import { TAG_TO_PUBLISH } from "./supernotes.ts";

export type WebhookCard = { id: string; tags: string[]; action?: string };

/**
 * Supernotes does not document its webhook payload. Observed (Dec 2026):
 *   [{ card_id, action, card: { data: { id, tags, ... }, membership, backlinks, parents } }]
 * Other plausible shapes are accepted too: `{ data: [...] }`, a map of id -> card, and
 * cards that are flat (`{ id, tags }`) or wrapped like API responses (`{ data: { id, tags } }`).
 */
export function extractCards(body: unknown): WebhookCard[] {
  const items: unknown[] = Array.isArray(body)
    ? body
    : isObject(body) && Array.isArray(body.data)
      ? body.data
      : isObject(body) && isObject(body.data) && typeof body.data.id === "string"
        ? [body]
        : isObject(body) && typeof body.id === "string"
          ? [body]
          : isObject(body)
            ? Object.values(body)
            : [];

  const cards: WebhookCard[] = [];
  for (const item of items) {
    if (!isObject(item)) continue;
    const entry = isObject(item.card) ? item.card : item;
    const card = isObject(entry.data) ? entry.data : entry;
    const id = typeof card.id === "string" ? card.id : item.card_id;
    if (typeof id !== "string") continue;
    const tags = Array.isArray(card.tags) ? card.tags.filter((t): t is string => typeof t === "string") : [];
    cards.push(typeof item.action === "string" ? { id, tags, action: item.action } : { id, tags });
  }
  return cards;
}

/** Publishing is explicit: only a card tagged `publish` starts a sync. */
export const isBlogRelevant = ({ tags }: WebhookCard) => tags.includes(TAG_TO_PUBLISH);

/** Describes the payload's structure (keys, not content) for the logs. */
export function describeShape(body: unknown, depth = 2): unknown {
  if (Array.isArray(body)) return body.length ? [describeShape(body[0], depth)] : [];
  if (!isObject(body)) return typeof body;
  if (depth === 0) return "object";
  return Object.fromEntries(Object.entries(body).slice(0, 30).map(([k, v]) => [k, describeShape(v, depth - 1)]));
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
