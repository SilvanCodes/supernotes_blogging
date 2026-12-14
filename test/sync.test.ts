import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { articleKey, INDEX_KEY, sync } from "../src/publish.ts";
import { BLOG_ARTICLES_CARD_ID, type Card, SupernotesClient } from "../src/supernotes.ts";

// --- fakes -----------------------------------------------------------------

class MemoryKV {
  store = new Map<string, string>();
  writes = 0;
  async get(key: string) { return this.store.get(key) ?? null; }
  async put(key: string, value: string) { this.writes++; this.store.set(key, value); }
  async delete(key: string) { this.store.delete(key); }
  async list({ prefix }: { prefix: string }) {
    return { keys: [...this.store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) };
  }
}

const card = (id: string, name: string, tags: string[], extra: Partial<Card["data"]> = {}, children?: number): Card => ({
  data: { id, name, html: `<p>${name} body</p>`, tags, created_when: "2026-01-01T00:00:00Z",
    modified_when: "2026-01-02T00:00:00Z", targeted_when: null, ...extra },
  membership: children === undefined ? undefined : { total_child_count: children },
});

let cards: Map<string, { card: Card; parent: string }>;
let requests: { method: string; body: any }[];

const fakeFetch = async (url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body));
  requests.push({ method: init.method!, body });
  if (url.endsWith("/cards/get/select")) {
    const tag = body.filter_group?.filters?.[0]?.arg;
    const out: Record<string, Card> = {};
    for (const { card, parent } of cards.values()) {
      if (parent === body.parent_id && (!tag || card.data.tags.includes(tag))) out[card.data.id] = card;
    }
    return Response.json(out);
  }
  if (url.endsWith("/cards") && init.method === "PATCH") {
    const out: Record<string, unknown> = {};
    for (const [id, patch] of Object.entries<any>(body)) {
      cards.get(id)!.card.data.tags = patch.data.tags;
      out[id] = { success: true, card_id: id, status_code: 200, payload: {} };
    }
    return Response.json(out, { status: 207 });
  }
  return new Response("unexpected", { status: 500 });
};

const add = (c: Card, parent = BLOG_ARTICLES_CARD_ID) => cards.set(c.data.id, { card: c, parent });

beforeEach(() => {
  cards = new Map();
  requests = [];
  globalThis.fetch = fakeFetch as typeof fetch;
});

const run = (kv: MemoryKV) => sync(new SupernotesClient("key"), kv as unknown as KVNamespace);

// --- tests -----------------------------------------------------------------

test("publishes tagged article with nested children in targeted order and re-tags it", async () => {
  add(card("a", "Article <1>", ["publish", "x"]));
  add(card("c2", "Second", [], { targeted_when: "2026-02-02" }, 0), "a");
  add(card("c1", "First", [], { targeted_when: "2026-02-01" }), "a");
  add(card("g", "Grandchild", [], {}, 0), "c1");
  const kv = new MemoryKV();

  const result = await run(kv);

  assert.deepEqual(result.published, ["a"]);
  const html = kv.store.get(articleKey("a"))!;
  assert.match(html, /<title>Article &lt;1&gt;<\/title>/);
  assert.ok(html.indexOf("<h2>First</h2>") < html.indexOf("<h3>Grandchild</h3>"));
  assert.ok(html.indexOf("<h3>Grandchild</h3>") < html.indexOf("<h2>Second</h2>"));
  assert.match(kv.store.get(INDEX_KEY)!, /href="\/articles\/a.html"/);
  assert.deepEqual(cards.get("a")!.card.data.tags, ["x", "published"]);
  // c2 and g report 0 children, so they are not fetched: 2 tag selects + a + c1 + PATCH.
  assert.equal(result.apiCalls, 5);
});

test("editing a published article changes nothing until it is tagged publish again", async () => {
  add(card("p", "Old", ["published"], {}, 0));
  const kv = new MemoryKV();
  kv.store.set(articleKey("p"), "<html>old</html>");

  let result = await run(kv);
  assert.deepEqual(result.published, []);
  assert.equal(kv.store.get(articleKey("p")), "<html>old</html>");
  assert.match(kv.store.get(INDEX_KEY)!, /Old/);

  cards.get("p")!.card.data.tags = ["published", "publish"];
  result = await run(kv);
  assert.deepEqual(result.published, ["p"]);
  assert.match(kv.store.get(articleKey("p"))!, /Old body/);
  assert.deepEqual(cards.get("p")!.card.data.tags, ["published"]);
});

test("republishing identical content does not rewrite the page", async () => {
  add(card("p", "Same", ["publish"], {}, 0));
  const kv = new MemoryKV();
  await run(kv);
  const writes = kv.writes;
  cards.get("p")!.card.data.tags = ["publish"];
  const result = await run(kv);
  assert.deepEqual(result.unchanged, ["p"]);
  assert.equal(kv.writes, writes);
});

test("published cards without a stored page are left out of the index", async () => {
  add(card("p", "Never built", ["published"], {}, 0));
  const kv = new MemoryKV();
  await run(kv);
  assert.doesNotMatch(kv.store.get(INDEX_KEY)!, /Never built/);
});

test("articles that are no longer published are removed", async () => {
  const kv = new MemoryKV();
  kv.store.set(articleKey("gone"), "<html>");
  add(card("p", "Kept", ["published"], {}, 0));
  kv.store.set(articleKey("p"), "<html>");

  const result = await run(kv);

  assert.deepEqual(result.removed, ["gone"]);
  assert.equal(kv.store.has(articleKey("p")), true);
});

test("cards outside the blog card are ignored even when tagged", async () => {
  add(card("elsewhere", "Not a post", ["publish"]), "some-other-card");
  const kv = new MemoryKV();
  const result = await run(kv);
  assert.deepEqual(result.published, []);
  assert.equal(requests.filter((r) => r.method === "PATCH").length, 0);
});

test("a failed API call does not re-tag anything", async () => {
  add(card("a", "Article", ["publish"]));
  globalThis.fetch = (async (url: string, init: RequestInit) =>
    url.endsWith("/cards/get/select") && JSON.parse(String(init.body)).parent_id === "a"
      ? new Response("boom", { status: 500 })
      : fakeFetch(url, init)) as typeof fetch;

  await assert.rejects(run(new MemoryKV()), /500 boom/);
  assert.deepEqual(cards.get("a")!.card.data.tags, ["publish"]);
});
