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

export type SyncResult = {
  published: string[];
  unchanged: string[];
  removed: string[];
  apiCalls: number;
};

/**
 * Publishing is explicit: only articles tagged `publish` are (re)built.
 * - builds articles tagged `publish` and re-tags them `published`,
 * - rebuilds the index from all published articles that have a stored page,
 * - drops stored articles that are tagged neither `publish` nor `published`.
 * Editing a `published` article changes nothing until it is tagged `publish` again.
 */
export async function sync(client: SupernotesClient, kv: KVNamespace): Promise<SyncResult> {
  const [pending, published] = await Promise.all([
    client.articlesTagged(TAG_TO_PUBLISH),
    client.articlesTagged(TAG_ONCE_PUBLISHED),
  ]);

  const result: SyncResult = { published: [], unchanged: [], removed: [], apiCalls: 0 };

  for (const card of Object.values(pending)) {
    const html = renderArticle(await fetchTree(client, card));
    const changed = await putIfChanged(kv, articleKey(card.data.id), html);
    (changed ? result.published : result.unchanged).push(card.data.id);
  }

  const live = new Map<string, Card>();
  for (const card of [...Object.values(published), ...Object.values(pending)]) {
    live.set(card.data.id, card);
  }

  const stored = new Set<string>();
  const { keys } = await kv.list({ prefix: ARTICLE_PREFIX });
  for (const { name } of keys) {
    const id = name.slice(ARTICLE_PREFIX.length);
    if (live.has(id)) {
      stored.add(id);
    } else {
      await kv.delete(name);
      result.removed.push(id);
    }
  }
  for (const id of result.published) stored.add(id); // KV list can lag behind fresh writes.
  for (const id of result.unchanged) stored.add(id);

  const index: ArticleMeta[] = [...live.values()]
    .filter(({ data }) => stored.has(data.id))
    .map(({ data }) => ({
      id: data.id,
      name: data.name,
      created_when: data.created_when,
      modified_when: data.modified_when,
    }));
  await putIfChanged(kv, INDEX_KEY, renderIndex(index));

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
