---
title: Sitemap
lead: Serve a sitemap.xml as a static file in public/, or generate it from your routes with the sitemap option of the pracht() Vite plugin.
---

## A static file

A hand-written `public/sitemap.xml` is served at `/sitemap.xml` by every adapter, like any other file in `public/`. That is enough for a small site whose pages rarely change.

## Generate it with the sitemap option

Turn on the `sitemap` option to list every concrete page path in your app: static routes and the `getStaticPaths()` pages of SSG and ISG routes. Dynamic routes without enumerable paths are left out. `origin` is required and must be an absolute http(s) URL.

```ts [vite.config.ts]
pracht({
  adapter: nodeAdapter(),
  sitemap: {
    origin: "https://example.com",
    exclude: ["/dashboard", "/admin/**"],
    changeFrequency: "weekly",
    priority: 0.7,
  },
});
```

`exclude` takes the same path patterns as `llmsTxt.exclude`: `*` matches one segment and a trailing `**` matches the rest. `changeFrequency` and `priority` (0 to 1) apply to every entry. Every page is listed, however many `getStaticPaths()` returns.

To point crawlers at the sitemap, enable the [`robots` option](/docs/robots), which adds the `Sitemap:` line for you.

## From a content collection

A collection of Markdown documents can emit its own sitemap with `lastmod` dates and `hreflang` alternates for each locale. See [Generate a sitemap from a collection](/docs/content#generate-a-sitemap-from-a-collection).

## What you observe

- `pracht dev` serves `/sitemap.xml` live, so new routes show up without a restart.
- `pracht build` writes `dist/client/sitemap.xml` for every adapter, including static export.
- With the option off, nothing is generated and `public/sitemap.xml`, if you have one, is served as is.

Keep one or the other. If both exist, dev serves `public/sitemap.xml`, while `pracht build` overwrites it with the generated file and prints a warning. A content collection that also emits `/sitemap.xml` fails the build, so give it another `path` or turn the option off.
