# SilvanBlogs

A blog written in [Supernotes](https://supernotes.app) and served by a Cloudflare Worker.

## How it works

```
Supernotes card created/edited
  → webhook POST /webhook?token=…
  → if a card is tagged `publish`: Worker builds the article(s), stores the HTML in KV,
    re-tags them `published`
  → GET /, /articles/<id>.html are served from KV
```

- Every direct child of the blog card (`BLOG_ARTICLES_CARD_ID` in `src/supernotes.ts`) is an article.
  Child cards become nested sections (h2, h3, …), ordered by their target date.
- Tag an article `publish` to publish it. The Worker builds it and swaps the tag for `published`.
- Publishing is always explicit: editing a `published` article (or its children) changes
  nothing on the blog until you tag it `publish` again.
- Remove both tags to unpublish: the article disappears from the index and its page is
  deleted at the next sync (next `publish`, `/sync` or the daily cron).
- A daily cron (04:37 UTC) catches anything a lost webhook missed.
- Favicons and co. live in `public/` and are served as static assets.

## Endpoints

| Route | |
|---|---|
| `GET /`, `GET /index.html` | Index of all published articles |
| `GET /articles/<id>.html` | One article |
| `POST /webhook?token=…` | Supernotes webhook target |
| `POST /sync?token=…` | Run a sync now (same as the webhook/cron); returns a JSON summary |

## Setup

1. Repository secrets: `CLOUDFLARE_API_TOKEN` (Workers + KV edit), `SUPERNOTES_API_KEY`,
   `WEBHOOK_TOKEN` (a long random string, e.g. `openssl rand -hex 32`).
2. Push to `main`: the **Deploy** workflow deploys the Worker. The KV namespace is created on the first deploy.
3. Run the **Manage Supernotes webhook** workflow with `create` (`list` / `delete` to inspect or clean up).
4. Fill KV once: tag the existing articles `publish` again (they are `published` from the old
   setup, but the new store is empty and only `publish` builds pages).
5. Custom domain: in the Cloudflare dashboard, add `blog.silvan.codes` as a custom domain of the
   Worker (needs `silvan.codes` on Cloudflare DNS), then turn off GitHub Pages.

## Development

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in
npm run dev                      # local Worker with local KV
npm test                         # unit tests (mocked Supernotes + KV)
npm run type-check
```

## Limits (Workers free plan)

- 100k Worker requests/day (every page view is one) and 100k KV reads/day.
- 1k KV writes/day: pages are only written when their HTML actually changed.
- 50 Supernotes API calls per sync: one per card that has children, plus 3. When
  republishing many large articles, tag a few at a time.
