import { articleKey, INDEX_KEY, sync } from "./publish.ts";
import { SupernotesClient } from "./supernotes.ts";
import { describeShape, extractCards, isBlogRelevant } from "./webhook.ts";

const ARTICLE_ROUTE = /^\/articles\/([0-9a-f-]{36})\.html$/;

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/webhook") {
      if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
      if (!(await authorized(url, env))) return new Response("Unauthorized", { status: 401 });

      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return new Response("Bad request", { status: 400 });
      }

      const cards = extractCards(body);
      const relevant = cards.filter(isBlogRelevant);
      console.log("webhook", JSON.stringify({ shape: describeShape(body), cards }));

      if (relevant.length > 0) {
        const rebuild = new Set(relevant.map((c) => c.id));
        ctx.waitUntil(runSync(env, { rebuild }));
      }
      return new Response("OK");
    }

    if (url.pathname === "/rebuild") {
      if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
      if (!(await authorized(url, env))) return new Response("Unauthorized", { status: 401 });
      const id = url.searchParams.get("id");
      const result = await runSync(env, id ? { rebuild: new Set([id]) } : { rebuildAll: true });
      return Response.json(result, { status: "error" in result ? 500 : 200 });
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }

    if (url.pathname === "/" || url.pathname === "/index.html") {
      return html(await env.BLOG.get(INDEX_KEY), "The blog has not been built yet.");
    }

    const match = url.pathname.match(ARTICLE_ROUTE);
    if (match) {
      return html(await env.BLOG.get(articleKey(match[1])), "Article not found.");
    }

    return new Response("Not found", { status: 404 });
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runSync(env, {}));
  },
} satisfies ExportedHandler<Env>;

async function runSync(env: Env, options: Parameters<typeof sync>[2]) {
  try {
    const result = await sync(new SupernotesClient(env.SUPERNOTES_API_KEY), env.BLOG, options);
    console.log("sync", JSON.stringify(result));
    return result;
  } catch (err) {
    console.error("sync failed", err);
    return { error: String(err) };
  }
}

function html(body: string | null, missing: string): Response {
  if (body === null) return new Response(missing, { status: 404 });
  return new Response(body, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
}

/** The webhook can't send headers, so the secret travels as `?token=`. */
async function authorized(url: URL, env: Env): Promise<boolean> {
  const given = new TextEncoder().encode(url.searchParams.get("token") ?? "");
  const expected = new TextEncoder().encode(env.WEBHOOK_TOKEN ?? "");
  if (expected.length === 0 || given.length !== expected.length) return false;
  return crypto.subtle.timingSafeEqual(given, expected);
}
