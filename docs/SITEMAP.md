# sitemap.xml

`@pracht/sitemap` is an opt-in companion package that generates `/sitemap.xml`
from the resolved app graph. It adds no option to `pracht()` and no export to
`@pracht/core` or `@pracht/vite-plugin`. A plain `public/sitemap.xml` keeps
working for apps that do not install it.

## Options

```ts
// vite.config.ts
import { sitemap } from "@pracht/sitemap/vite";

plugins: [pracht({ adapter }), sitemap({ origin: "https://example.com", exclude: ["/admin/**"] })];
```

- `origin` is required: an absolute http(s) URL without query or hash, validated
  when `sitemap()` is called (`normalizeOrigin`, `packages/sitemap/src/sitemap.ts`).
- `exclude` takes the segment globs `llmsTxt.exclude` uses (`*` is one segment,
  a trailing `**` is the rest), validated up front by `createExcludeMatcher`.
  The matcher is reimplemented in the package so core's public API stays
  unchanged.

- `include` adds pages the graph cannot enumerate: a literal `string[]`
  (validated when `sitemap()` is called) or a root-relative module path whose
  default export is a `string[]` or a function returning one. A function passed
  in `vite.config.ts` is rejected because it cannot be serialized into the
  server module. Each path must start with `/` and have no origin, query, or
  hash.

- `maxUrlsPerFile` is an integer from 1 to 50,000 (default 50,000, the
  sitemaps.org limit), validated when `sitemap()` is called. There is no
  size-based splitting.

There is no `changeFrequency`, `priority`, or `lastmod`.

## Entries

`buildSitemapXml({ routes, registry, origin, exclude })` lists every concrete
page path: non-dynamic routes plus the `getStaticPaths()` instances of SSG/ISG
dynamic routes. Dynamic SSR/SPA routes, framework-reserved paths (`_pracht`,
`__pracht` segments), and paths that match `exclude` are skipped. A
`getStaticPaths()` that throws skips its route, as in `llms.txt`. There is no
cap, and like `llms.txt` it does not filter redirect-only routes: exclude them.

`include` paths are merged in before `exclude`, so exclusion applies to them,
but they skip the reserved-path filter and the dynamic-route rule. The module
form is imported by the injected generator
(`import * as __prachtSitemapIncludeModule from "<path>"`), so it runs
server-side through Vite's module graph: dev edits show on the next request.
Results are validated at generation time, and errors name the bad value and the
module path.

Paths are deduped and sorted by code unit, so the file is byte-stable. Each URL
is `origin + withBase(applyTrailingSlash(path))`, taking the Vite `base` and the
`pracht({ trailingSlash })` policy from `@pracht/core/server`.

## Splitting

`buildSitemapFiles` returns every file. At or below the limit that is one
`sitemap.xml` urlset, byte-identical to an unsplit build. Above it, the sorted,
deduped list is cut into consecutive slices written as `sitemap-N.xml`, and
`sitemap.xml` becomes a `<sitemapindex>` whose `<loc>` values are origin +
`withBase()` + file name (the trailing-slash policy does not apply to files).
The generator returns one artifact per file, so the build's collision checks
and public-file warning apply to each. Dev serves `/sitemap.xml` and any
`/sitemap-N.xml` that exists; other numbers fall through to the app.

## How the graph is read

Like `@pracht/openapi`, the plugin's `transform` hook appends
`export async function generatePrachtSitemapArtifacts()` to the
`virtual:pracht/server` and `virtual:pracht/dev-metadata` modules. It uses the
`resolvedApp` and `registry` bindings already in scope there and returns
`{ artifacts, warnings }` with one `application/xml` artifact for
`sitemap.xml`.

- **Dev** — a `configureServer` middleware (`order: "pre"`, base-aware) calls the
  hook on every `GET`/`HEAD` of `/sitemap.xml` and answers `no-store`, `nosniff`;
  other methods get `405`. A `public/sitemap.xml` triggers a warning at startup:
  the endpoint wins in dev.
- **Build** — `pracht build` calls every known companion hook
  (`generatePrachtOpenApiArtifacts`, `generatePrachtSitemapArtifacts`) through
  one shared writer in `packages/cli/src/commands/build.ts`. It checks each
  artifact against content-collection output paths (a collection emitting
  `/sitemap.xml` fails the build), then writes it to `dist/client/sitemap.xml`
  for every adapter, including static export. An existing `public/sitemap.xml`
  is replaced with a warning.
