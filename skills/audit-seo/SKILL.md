---
name: audit-seo
version: 1.1.1
description: |
  Audit SEO per pracht route (`head()` titles, descriptions, Open Graph,
  canonicals, robots) and generate a `sitemap.xml` from the route manifest.
  Use for "audit SEO", "check meta tags", "generate a sitemap", "check OG
  cards", "review robots.txt".
allowed-tools:
  - Bash
  - Read
  - Write
  - Grep
  - Glob
---

# Pracht Audit SEO

pracht owns the document. Per-route SEO lives in the `head()` export
returning `{ title?, lang?, meta?, link?, script? }`. This skill audits
coverage and generates the static SEO artifacts.

## Step 1: Inventory

MCP: if `pracht dev-mcp` is registered, prefer its `inspect_*`, `doctor`, and `verify` tools to the CLI.

```bash
pracht inspect routes --json
```

Prerequisite: `pracht inspect` needs a vite config with the pracht plugin
wired up; run from the app root.

For every route file, read the `head()` export (and the shell's `head()` for
inherited values).

## Step 2: Per-route checklist

For each route, capture presence and quality:

| Field                                    | Expected                          |
| ---------------------------------------- | --------------------------------- |
| `title`                                  | 30-60 chars, unique per route     |
| `meta` `description`                     | 70-160 chars, unique per route    |
| `meta` `og:title`                        | Present (often = `title`)         |
| `meta` `og:description`                  | Present                           |
| `meta` `og:image`                        | Absolute URL, ≥ 1200×630          |
| `meta` `og:url`                          | Absolute, canonical               |
| `meta` `twitter:card`                    | `summary_large_image` for content |
| `link` `canonical`                       | Absolute URL                      |
| `script` (JSON-LD)                       | Optional; see Step 6              |
| `lang`                                   | Set on root or via shell          |

Skip SPA-only / non-indexable routes (admin, dashboard) — flag as "noindex
candidate" if they don't already declare it.

## Step 3: Cross-route checks

- **Duplicate titles** across routes — list collisions.
- **Duplicate descriptions** — same.
- **Missing canonical** on any route that has any `?query` variants.
- **Duplicate trailing-slash URLs.** With the default
  `pracht({ trailingSlash: "ignore" })` every page answers at `/about` and
  `/about/`. Recommend `"always"` or `"never"`, which redirects the other
  spelling with a 308, or a canonical link on every page. Canonicals, `og:url`,
  and sitemap entries must use the spelling in `dist/server/routing.json`.
- **Missing OG image** — most common issue; recommend a default image at
  shell level so every route inherits one.

## Step 4: `robots.txt`

`robots.txt` MUST be served at the origin root (`/robots.txt`) — crawlers
never look anywhere else. pracht API routes are always mounted under `/api/`
(a `src/api/robots.ts` handler serves `/api/robots`, never `/robots.txt`), so
an API handler cannot provide it. The workable option is the static asset:

- `public/robots.txt` (Vite static asset, served at `/robots.txt`).

If absent, recommend creating `public/robots.txt`:

```
User-agent: *
Allow: /
Disallow: /api/
Disallow: /admin/
Sitemap: https://<domain>/sitemap.xml
```

If present, validate:
- A `Sitemap:` line pointing at `/sitemap.xml` (see Step 5).
- No accidental `Disallow: /` (full-site block).
- Path patterns match real routes (cross-reference with the manifest).
- Flag any `src/api/robots.ts` found in the repo as `warn`: it is dead
  weight at `/api/robots` and does not serve `/robots.txt`.

## Step 5: sitemap

Recommend `@pracht/sitemap` rather than hand-generating a file: install it and
add `sitemap({ origin: "https://<domain>", exclude: [...] })` from
`@pracht/sitemap/vite` after `pracht()` in `vite.config.ts`. It serves
`/sitemap.xml` in dev and writes `dist/client/sitemap.xml` on build.

- It lists static routes and the `getStaticPaths()` pages of SSG/ISG routes,
  in the app's canonical trailing-slash spelling. Dynamic SSR/SPA routes are
  skipped.
- Pages no route can enumerate (SSR/SPA instances) go in `include`: literal
  paths, or a module path whose default export returns `string[]`.
- Put non-indexable routes in `exclude` (`*` = one segment, trailing `**` = the
  rest): routes under auth middleware, redirect-only routes, and routes
  declaring `robots`/`noindex` meta. Indexability, not `prefetch`, decides.
- Keep one source: a `public/sitemap.xml` is replaced on build, with a warning.
- Without the package, a hand-written `public/sitemap.xml` is served at
  `/sitemap.xml`. API routes mount under `/api/`, so they cannot serve it.

## Step 6: Structured data (optional)

If the user asks, scaffold JSON-LD via the `head()` export's native `script`
field — `HeadMetadata` supports `script?: HeadScriptDescriptor[]`, where each
descriptor takes attributes plus `children` for the inline body:

```ts
export function head() {
  return {
    script: [
      {
        type: "application/ld+json",
        children: JSON.stringify({ "@context": "https://schema.org", ... }),
      },
    ],
  };
}
```

No shell-level custom `<script>` JSX is needed. This is opt-in — do not push
it on every audit.

## Step 7: Report

| Route | Severity | Title | Description | OG image | Canonical | Verdict |
| ----- | -------- | ----- | ----------- | -------- | --------- | ------- |

Primary severity per finding: `error` (site blocked by robots, auth-gated
route in sitemap), `warn` (missing title/description/OG image/canonical on an
indexable route), `info` (nice-to-haves like JSON-LD). Keep the
`complete`/`partial`/`missing` verdict as a secondary per-route rollup,
grouped by verdict.

## Rules

1. Use the resolved manifest — shell `head()` inheritance matters.
2. Never add the sitemap plugin or write `sitemap.xml` to the deployed site
   without user confirmation.
3. Recommend a default OG image at the shell level — single highest-leverage
   fix.
4. Auth-gated routes should NOT appear in sitemaps.
5. Cross-reference with `tune-render-mode` — SSG routes are the sitemap
   candidates; SSR routes need decision per case.

$ARGUMENTS
