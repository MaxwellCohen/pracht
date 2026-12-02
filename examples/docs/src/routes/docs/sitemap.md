---
title: Sitemap
lead: Generate a sitemap.xml from your routes with the @pracht/sitemap companion package, or serve a hand-written file from public/.
---

## Install the companion package

Install `@pracht/sitemap` and add its Vite plugin after `pracht()`:

```ts [vite.config.ts]
import { defineConfig } from "vite";
import { sitemap } from "@pracht/sitemap/vite";
import { pracht } from "@pracht/vite-plugin";

export default defineConfig({
  plugins: [pracht(), sitemap({ origin: "https://example.com" })],
});
```

`origin` is required and must be an absolute http(s) URL. A missing or malformed one fails when the config loads.

## What you observe

- `pracht dev` serves `/sitemap.xml` live, so new routes show up without a restart.
- `pracht build` writes `dist/client/sitemap.xml` for every adapter, including static export.

The file lists every concrete page: static routes plus the `getStaticPaths()` pages of SSG and ISG routes. Instances of dynamic SSR and SPA routes cannot be enumerated, so [add them with `include`](#add-pages-the-routes-cannot-list). Entries are sorted and de-duplicated, with no cap.

URLs are your origin, your Vite `base`, and the page path, spelled the way the page is served under `pracht({ trailingSlash })`.

## Add pages the routes cannot list

`include` adds paths yourself, either as a list or as a module path starting at your project root:

```ts [vite.config.ts]
sitemap({ origin: "https://example.com", include: "/src/sitemap-paths.ts" });
```

```ts [src/sitemap-paths.ts]
export default async function () {
  return (await db.products.list()).map((product) => `/products/${product.slug}`);
}
```

The default export is a `string[]` or a function returning one, so it can query a database or CMS. It runs on the server on each dev request and at build time. Paths start with `/` and carry no origin, query, or hash. A function cannot be passed in `vite.config.ts`.

Included paths are merged with the route pages and go through `exclude`, de-duplication, sorting, base, and trailing-slash handling.

## Large sites

A sitemap file holds at most 50,000 URLs. Above that, `/sitemap.xml` becomes an index that points at `/sitemap-1.xml`, `/sitemap-2.xml`, and so on, each holding consecutive pages in sorted order. Keep submitting `/sitemap.xml` as before.

`maxUrlsPerFile` lowers the limit, for example to stay under the 50 MB file size cap with very long URLs. It is an integer from 1 to 50,000. Dev serves the chunk files too, and build writes them next to `sitemap.xml`.

## Leave pages out

`exclude` takes path patterns where `*` matches one segment and a trailing `**` matches the rest:

```ts [vite.config.ts]
sitemap({
  origin: "https://example.com",
  exclude: ["/dashboard", "/admin/**"],
});
```

Patterns match route paths, without the base. Pages behind auth and redirect-only routes belong here. Framework paths such as `/__pracht/*` are always left out.

## A hand-written file

Without the package, a `public/sitemap.xml` is served at `/sitemap.xml` by every adapter, like any other file in `public/`. That is enough for a small site whose pages rarely change.

Keep one or the other. With both, dev serves the generated sitemap and prints a warning, and `pracht build` replaces the public file and warns again. A content collection that also emits `/sitemap.xml` fails the build, so give it another path.

To point crawlers at the sitemap, add `Sitemap: https://example.com/sitemap.xml` to `public/robots.txt`.
