# SilvanBlogs

A blog written in [Supernotes](https://supernotes.app) and served by a Cloudflare Worker.

## How it works

```
Supernotes card created/edited
  → webhook POST /webhook?token=…
  → Worker builds the affected articles, stores the HTML in KV, re-tags cards
  → GET /, /articles/<id>.html are served from KV
```

- Every direct child of the blog card (`BLOG_ARTICLES_CARD_ID` in `src/supernotes.ts`) is an article.
  Child cards become nested sections (h2, h3, …), ordered by their target date.
- Tag an article `publish` to publish it. The Worker builds it and swaps the tag for `published`.
- Edit a `published` article card and it is rebuilt. Edits to *child* cards alone don't
  identify the article, so touch the article card too (or call `/rebuild`).
- Remove both tags to unpublish: the article disappears from the index and its page is deleted.
- A daily cron (04:37 UTC) catches anything a lost webhook missed.
- Favicons and co. live in `public/` and are served as static assets.

## Endpoints

| Route | |
|---|---|
| `GET /`, `GET /index.html` | Index of all published articles |
| `GET /articles/<id>.html` | One article |
| `POST /webhook?token=…` | Supernotes webhook target |
| `POST /rebuild?token=…[&id=<card id>]` | Rebuild everything (or one article); returns a JSON summary |

## Setup

1. Repository secrets: `CLOUDFLARE_API_TOKEN` (Workers + KV edit), `SUPERNOTES_API_KEY`,
   `WEBHOOK_TOKEN` (a long random string, e.g. `openssl rand -hex 32`).
2. Push to `main`: the **Deploy** workflow deploys the Worker. The KV namespace is created on the first deploy.
3. Fill KV once: `curl -X POST "https://<worker>/rebuild?token=<WEBHOOK_TOKEN>"`.
4. Run the **Manage Supernotes webhook** workflow with `create` (`list` / `delete` to inspect or clean up).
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
- 50 Supernotes API calls per sync: one per card that has children, plus 3. A full
  `/rebuild` of many large articles can exceed that; rebuild them one by one with `&id=`.
