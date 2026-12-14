import assert from "node:assert/strict";
import { test } from "node:test";
import { renderCard } from "../src/render.ts";
import { extractCards, isBlogRelevant } from "../src/webhook.ts";

/** Reduces rendered HTML to its outline: "[" opens a section, "]" closes one, hN marks headings. */
const outlineOf = (html: string) =>
  html
    .replace(/<section[^>]*>/g, "[")
    .replace(/<\/section>/g, "]")
    .replace(/<(h[1-6])[^>]*>.*?<\/\1>/g, "$1")
    .replace(/<[^>]+>[^<\[\]]*/g, "")
    .replace(/[^\[\]h1-6]/g, "")
    .replace(/h(?=[^1-6])/g, "");

test("nests content headings and child cards like an outline", () => {
  const html = renderCard({
    name: "Article",
    html: "<p>intro</p><h1>Setup</h1><p>a</p><h2>Detail</h2><p>b</p><h1>Usage</h1><p>c</p>",
    children: [
      { name: "Child", html: "<p>x</p><h1 id=y>Inner</h1><p>y</p>", children: [
        { name: "Grandchild", html: "<p>z</p>", children: [] },
      ] },
      { name: "Second", html: "", children: [] },
    ],
  });
  // Article(h1) > Setup(h2) > Detail(h3); Usage(h2); Child(h2) > Inner(h3), Grandchild(h3); Second(h2)
  assert.equal(outlineOf(html), "[h1[h2[h3]][h2][h2[h3][h3]][h2]]");
  assert.match(html, /<h3 id=y>Inner<\/h3>/);
  assert.match(html, /<p>intro<\/p>\n<section/);
});

test("splits sections only at real headings and caps levels at h6", () => {
  const html = renderCard({ name: "T", html: "<p>a</p><hr><header>x</header><h6>Deep</h6>", children: [] }, 5);
  assert.equal(outlineOf(html), "[h5[h6]]");
  assert.match(html, /<p>a<\/p><hr><header>x<\/header>\n<section/);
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
