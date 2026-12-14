import { TAG_ONCE_PUBLISHED, TAG_TO_PUBLISH } from "./supernotes.ts";

export type WebhookCard = { id: string; tags: string[] };

/**
 * Supernotes does not document its webhook payload. Accept every shape seen or
 * plausible: an array of cards, `{ data: [...] }`, or a map of id -> card, where a
 * card is either flat (`{ id, tags }`) or wrapped like API responses (`{ data: { id, tags } }`).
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
    const card = isObject(item) && isObject(item.data) ? item.data : item;
    if (!isObject(card) || typeof card.id !== "string") continue;
    const tags = Array.isArray(card.tags) ? card.tags.filter((t): t is string => typeof t === "string") : [];
    cards.push({ id: card.id, tags });
  }
  return cards;
}

/** Only cards that are, or are about to be, blog articles can change the blog. */
export const isBlogRelevant = ({ tags }: WebhookCard) =>
  tags.includes(TAG_TO_PUBLISH) || tags.includes(TAG_ONCE_PUBLISHED);

/** Describes the payload's structure (keys, not content) for the logs. */
export function describeShape(body: unknown, depth = 2): unknown {
  if (Array.isArray(body)) return body.length ? [describeShape(body[0], depth)] : [];
  if (!isObject(body)) return typeof body;
  if (depth === 0) return "object";
  return Object.fromEntries(Object.entries(body).slice(0, 30).map(([k, v]) => [k, describeShape(v, depth - 1)]));
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
