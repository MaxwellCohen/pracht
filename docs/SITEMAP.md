# sitemap.xml

Opt-in generated `sitemap.xml`, enabled by the vite plugin's `sitemap` option
(default `false`) and modeled on `llmsTxt`. A plain `public/sitemap.xml` keeps
working for apps that do not need it. Sibling feature: [ROBOTS.md](ROBOTS.md).

## Option

`sitemap: { origin, exclude?, changeFrequency?, priority? }`.

- `origin` is required: an absolute http(s) origin, validated in
  `resolveOptions` (`validateSitemap`, `packages/vite-plugin/src/plugin-options.ts`).
- `exclude` uses the same segment globs as `llmsTxt.exclude`
  (`createExcludeMatcher` in `packages/framework/src/page-paths.ts`, shared by
  both, validated up front).
- `changeFrequency` (sitemap enum) and `priority` (0..1) apply to every entry.
  There is no per-entry API: no `lastmod`, no `alternates`.

## Entries

`buildSitemapXml({ app, registry, origin, exclude, changeFrequency, priority })`
(`packages/framework/src/sitemap-xml.ts`, exported from `@pracht/core/server`)
walks `collectPageEntries` with `maxPagesPerRoute: 0`, so every concrete page
path is listed: static routes plus `getStaticPaths()` instances of SSG/ISG
dynamic routes. Dynamic routes without enumerable paths and framework-reserved
paths (`_pracht`, `__pracht`) are skipped. URL = origin (trailing slash
stripped) + `withBase(applyTrailingSlash(path))`; output is sorted and
XML-escaped. `serializeSitemapXml(entries)` is the underlying serializer for
entries with `lastModified` and `alternates`.

## Codegen, dev, build

Identical to `llmsTxt` and [ROBOTS.md](ROBOTS.md): `resolveSitemapConfig` feeds
`generateSitemapXml` in the server virtual module; dev serves `/sitemap.xml`
(`application/xml`) with the same public-file and route-collision warnings;
`pracht build` writes `dist/client/sitemap.xml` for every adapter, including
static, and warns when it overwrites `public/sitemap.xml`.

When `robots` is also enabled it advertises `<origin>/sitemap.xml` automatically.

## Collections

`sitemapArtifacts()` in `@pracht/content` (`packages/content/src/artifacts.ts`)
emits a sitemap from a collection instead, with `lastmod` from a frontmatter
field and `xhtml:link` `hreflang` alternates for localized documents (grouped by
`id`). It carries its own small serializer because `@pracht/core` is only an
optional peer of `@pracht/content`. Writing `/sitemap.xml` from both a
collection and the core option fails the build; see [CONTENT.md](CONTENT.md).
