// Pure HTML rendering: no I/O, so it can be tested without Supernotes or Cloudflare.

export type CardNode = {
  name: string;
  html: string;
  children: CardNode[];
};

export type ArticleMeta = {
  id: string;
  name: string;
  created_when: string;
  modified_when: string;
};

export const articlePath = (id: string) => `/articles/${id}.html`;

export const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const SECTION_OPEN = '<section class="elc-stack">';
const MAX_HEADING = 6;

/**
 * Renders a card and its descendants as nested sections, like a document outline:
 *
 *   <section> <h1>Article</h1> content
 *     <section> <h2>Heading from the content</h2> … </section>
 *     <section> <h2>Child card</h2> content
 *       <section> <h3>Grandchild card</h3> … </section>
 *     </section>
 *   </section>
 *
 * - A card's title is a heading at its depth: h1 for the article, h2 for its children, …
 * - Headings inside a card's content are shifted below its title: `#` in an h2-level
 *   card becomes h3. Each starts a section nested by level, closing sections of the
 *   same or a deeper level.
 * - Child cards are nested inside their parent's section, after its content.
 * - Levels are capped at h6; deeper headings become siblings at h6.
 * Sections are stacks, so headings and paragraphs get consistent vertical spacing.
 */
export const renderCard = ({ name, html, children }: CardNode, level = 1): string => {
  const title = Math.min(level, MAX_HEADING);
  const childrenHtml = children.map((child) => renderCard(child, level + 1)).join("");
  return `
${SECTION_OPEN}
<h${title}>${escapeHtml(name)}</h${title}>
${outline(shiftHeadings(html, level))}${childrenHtml}
</section>`;
};

/** Moves every heading in a card's content down by the card's level. */
export const shiftHeadings = (html: string, by: number) =>
  html.replace(
    /<(\/?)h([1-6])(?=[\s>])/g,
    (_, slash: string, n: string) => `<${slash}h${Math.min(Number(n) + by, MAX_HEADING)}`,
  );

/** Wraps each heading and what follows it in a section, nested by heading level. */
const outline = (html: string): string => {
  const [intro, ...parts] = html.split(/(?=<h[1-6][\s>])/);
  const open: number[] = [];
  let out = intro;
  for (const part of parts) {
    const level = Number(part[2]);
    while (open.length && open[open.length - 1] >= level) {
      open.pop();
      out += "\n</section>";
    }
    open.push(level);
    out += `\n${SECTION_OPEN}\n${part}`;
  }
  return out + "\n</section>".repeat(open.length);
};

export const renderArticle = (root: CardNode) => page(root.name, renderCard(root));

export const renderIndex = (articles: ArticleMeta[]) => {
  const sorted = [...articles].sort((a, b) => (a.created_when > b.created_when ? -1 : 1));
  const entries = sorted
    .map(
      ({ id, name, created_when, modified_when }) => `
<section>
  <a href="${articlePath(id)}">
    <h2>${escapeHtml(name)}</h2>
    <p>Created at: ${new Date(created_when).toDateString()}</p>
    <p>Updated at: ${new Date(modified_when).toDateString()}</p>
  </a>
</section>`,
    )
    .join("");
  return page("SilvanBlogs", entries);
};

const page = (title: string, body: string) => `<!DOCTYPE html>
<html lang="en">
  <head>
    <title>${escapeHtml(title)}</title>
    <meta charset="UTF-8" />
    <meta name="description" content="Read Silvan's blog" />
    <meta name="keywords" content="Silvan, Developer, Programmer, Computer Scientist" />
    <meta name="author" content="Silvan Codes" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />

    <link rel="preload" href="https://elc.silvan.codes/elc.css" as="style" />
    <link rel="stylesheet" href="https://elc.silvan.codes/elc.css" />
    <link rel="preload" href="https://silvan.codes/assets/styles/global.css" as="style" />
    <link rel="stylesheet" href="https://silvan.codes/assets/styles/global.css" />
    <link rel="preload" href="https://silvan.codes/assets/fonts/ParadroidMono-Light.ttf" as="font" type="font/ttf" />
    <link rel="preload" href="https://silvan.codes/assets/fonts/Solid-Mono.ttf" as="font" type="font/ttf" />

    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
    <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
    <link rel="manifest" href="/site.webmanifest" />
    <link rel="mask-icon" href="/safari-pinned-tab.svg" color="#5bbad5" />
    <meta name="msapplication-TileColor" content="#da532c" />
    <meta name="theme-color" content="#ffffff" />

    <link href="https://unpkg.com/mono-icons@1.3.1/iconfont/icons.css" rel="stylesheet" />
    <style>
      :root { --ratio: 1.98; }
      .elc-cover { --cover-min-block-size: auto; --cover-padding: var(--s1); }
      .elc-cluster { --cluster-justify-content: space-between; }
      html, body, main { block-size: 100%; }
      h1 { font-size: var(--s1); }
      header a { color: inherit; text-decoration: none; }
      section { padding: var(--s0); }
      footer section { padding: var(--s-1); }
    </style>
  </head>
  <body class="elc-cover elc-center">
    <main class="elc-stack">
      <header class="elc-center">
        <a href="/"><h1>SilvanBlogs</h1></a>
      </header>
      <hr />
      <article class="elc-stack">${body}</article>
      <hr />
      <footer class="elc-stack">
        <section>
          <p>
            <a href="https://silvan.codes" target="_blank" rel="noreferrer" tabindex="0">
              My Website
            </a>
            <br />
            <a href="https://github.com/SilvanCodes" target="_blank" rel="noreferrer" tabindex="0">
              My Github
            </a>
          </p>
        </section>

        <hr />

        <section>
          <p>
            Give anonymous feedback at:
            <a href="https://www.admonymous.co/silvancodes" target="_blank" rel="noreferrer" tabindex="0">
              admonymous
            </a>
            <br />
            Buy me a coffee at:
            <a href="https://www.buymeacoffee.com/silvancodes" target="_blank" rel="noreferrer" tabindex="0">
              BuyMeACoffee
            </a>
            <br />
            Email me at:
            <a href="mailto:hello@silvan.codes" tabindex="0">
              hello@silvan.codes
            </a>
            <br />
            Safe the planet at:
            <a href="https://www.wren.co/join/silvancodes" target="_blank" rel="noreferrer" tabindex="0">
              wren
            </a>
          </p>
        </section>
      </footer>
    </main>
  </body>
</html>
`;
