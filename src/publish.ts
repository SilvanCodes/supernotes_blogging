import { type ArticleMeta, type CardNode, renderArticle, renderIndex } from "./render.ts";
import {
  type Card,
  hasNoChildren,
  SupernotesClient,
  TAG_ONCE_PUBLISHED,
  TAG_TO_PUBLISH,
} from "./supernotes.ts";

export const INDEX_KEY = "index";
export const ARTICLE_PREFIX = "article:";
export const articleKey = (id: string) => `${ARTICLE_PREFIX}${id}`;

export type SyncOptions = {
  /** Rebuild already published articles with these ids (e.g. the cards a webhook reported). */
  rebuild?: Set<string>;
  /** Rebuild every published article. Costs one API call per card with children. */
  rebuildAll?: boolean;
};

export type SyncResult = {
  published: string[];
  rebuilt: string[];
  removed: string[];
  unchanged: string[];
  apiCalls: number;
};

/**
 * Brings the KV store in line with Supernotes:
 * - builds articles tagged `publish` and re-tags them `published`,
 * - rebuilds the requested already-published articles,
 * - rebuilds the index from all published articles,
 * - drops stored articles that are no longer published.
 */
export async function sync(
  client: SupernotesClient,
  kv: KVNamespace,
  { rebuild = new Set(), rebuildAll = false }: SyncOptions = {},
): Promise<SyncResult> {
  const [pending, published] = await Promise.all([
    client.articlesTagged(TAG_TO_PUBLISH),
    client.articlesTagged(TAG_ONCE_PUBLISHED),
  ]);

  const result: SyncResult = { published: [], rebuilt: [], removed: [], unchanged: [], apiCalls: 0 };

  const toBuild: [Card, string[]][] = [
    ...Object.values(pending).map((card): [Card, string[]] => [card, result.published]),
    ...Object.values(published)
      .filter(({ data }) => !(data.id in pending) && (rebuildAll || rebuild.has(data.id)))
      .map((card): [Card, string[]] => [card, result.rebuilt]),
  ];

  for (const [card, bucket] of toBuild) {
    const html = renderArticle(await fetchTree(client, card));
    const changed = await putIfChanged(kv, articleKey(card.data.id), html);
    (changed ? bucket : result.unchanged).push(card.data.id);
  }

  const live = new Map<string, ArticleMeta>();
  for (const { data } of [...Object.values(published), ...Object.values(pending)]) {
    live.set(data.id, {
      id: data.id,
      name: data.name,
      created_when: data.created_when,
      modified_when: data.modified_when,
    });
  }
  await putIfChanged(kv, INDEX_KEY, renderIndex([...live.values()]));

  const stored = await kv.list({ prefix: ARTICLE_PREFIX });
  for (const { name } of stored.keys) {
    const id = name.slice(ARTICLE_PREFIX.length);
    if (!live.has(id)) {
      await kv.delete(name);
      result.removed.push(id);
    }
  }

  // Last, so a failed build leaves the card tagged `publish` and it is retried next time.
  await client.markPublished(Object.values(pending));

  result.apiCalls = client.calls;
  return result;
}

async function fetchTree(client: SupernotesClient, card: Card): Promise<CardNode> {
  const children = hasNoChildren(card) ? [] : Object.values(await client.children(card.data.id));
  children.sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
  return {
    name: card.data.name,
    html: card.data.html ?? "",
    children: await Promise.all(children.map((child) => fetchTree(client, child))),
  };
}

const sortKey = ({ data }: Card) => data.targeted_when ?? data.created_when;

/** KV writes are limited to 1,000 a day on the free plan, so skip writes that change nothing. */
async function putIfChanged(kv: KVNamespace, key: string, value: string): Promise<boolean> {
  if ((await kv.get(key)) === value) return false;
  await kv.put(key, value);
  return true;
}
