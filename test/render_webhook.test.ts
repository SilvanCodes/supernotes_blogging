import assert from "node:assert/strict";
import { test } from "node:test";
import { renderCard } from "../src/render.ts";
import { extractCards, isBlogRelevant } from "../src/webhook.ts";

test("splits card content into sections at headings only", () => {
  const html = renderCard({ name: "T", html: "<p>a</p><hr><h2>B</h2><header>x</header><h3 id=y>C</h3>", children: [] });
  assert.equal((html.match(/<section class="elc-stack">/g) ?? []).length, 3);
  assert.match(html, /<p>a<\/p><hr>\n<\/section>/);
  assert.doesNotMatch(html, /<section class="elc-stack"><hr/);
  assert.doesNotMatch(html, /<section class="elc-stack"><header>/);
});

test("extracts cards from every plausible webhook shape", () => {
  const flat = { id: "1", tags: ["publish"], name: "x" };
  const wrapped = { data: { id: "2", tags: ["published"] } };
  assert.deepEqual(extractCards([flat]), [{ id: "1", tags: ["publish"] }]);
  assert.deepEqual(extractCards({ data: [flat, wrapped] }).map((c) => c.id), ["1", "2"]);
  assert.deepEqual(extractCards({ "2": wrapped }).map((c) => c.id), ["2"]);
  assert.deepEqual(extractCards(wrapped).map((c) => c.id), ["2"]);
  assert.deepEqual(extractCards(flat).map((c) => c.id), ["1"]);
  assert.deepEqual(extractCards("nope"), []);
  assert.deepEqual(extractCards([{ id: "3" }]), [{ id: "3", tags: [] }]);
});

test("extracts cards from the payload Supernotes actually sends", () => {
  const payload = [
    {
      card_id: "c1",
      action: "update",
      card: { data: { id: "c1", name: "x", tags: ["publish"] }, membership: {}, backlinks: [], parents: {} },
    },
    { card_id: "c2", action: "delete", card: { data: {}, membership: {} } },
  ];
  assert.deepEqual(extractCards(payload), [
    { id: "c1", tags: ["publish"], action: "update" },
    { id: "c2", tags: [], action: "delete" },
  ]);
  assert.equal(extractCards(payload).filter(isBlogRelevant).length, 1);
});

test("only cards tagged publish start a sync", () => {
  assert.equal(isBlogRelevant({ id: "1", tags: ["publish"] }), true);
  assert.equal(isBlogRelevant({ id: "1", tags: ["published", "x"] }), false);
  assert.equal(isBlogRelevant({ id: "1", tags: ["publishing"] }), false);
});
