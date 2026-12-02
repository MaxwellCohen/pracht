# @pracht/sitemap

Opt-in `sitemap.xml` generation for Pracht apps, from the resolved route graph.

```ts
// vite.config.ts
import { defineConfig } from "vite";
import { sitemap } from "@pracht/sitemap/vite";
import { pracht } from "@pracht/vite-plugin";

export default defineConfig({
  plugins: [
    pracht(),
    sitemap({ origin: "https://example.com", exclude: ["/admin/**"] }),
  ],
});
```

`pracht dev` serves `/sitemap.xml` live. `pracht build` writes
`dist/client/sitemap.xml` for every adapter, so all of them serve it as a static
asset.

It lists static routes plus the `getStaticPaths()` pages of SSG and ISG routes,
sorted and de-duplicated, under your Vite `base` and `trailingSlash` policy.

## Options

- `origin` (required): absolute http(s) URL the site is served from.
- `exclude`: path patterns to leave out. `*` matches one segment and a trailing
  `**` matches the rest.
- `include`: pages the routes cannot list, such as instances of dynamic SSR or
  SPA routes. Pass literal paths, or a root-relative module path:

```ts
sitemap({ origin: "https://example.com", include: ["/products/widget"] });
sitemap({ origin: "https://example.com", include: "/src/sitemap-paths.ts" });
```

```ts
// src/sitemap-paths.ts: a string[] or a function returning one, server-side
export default async function () {
  return (await db.products.list()).map((product) => `/products/${product.slug}`);
}
```

- `maxUrlsPerFile`: URLs per file, an integer from 1 to 50,000 (the default and
  the sitemaps.org limit). Above it, `/sitemap.xml` becomes a `<sitemapindex>`
  pointing at `/sitemap-1.xml`, `/sitemap-2.xml`, and so on.

Included paths are root-relative (no origin, query, or hash), go through
`exclude`, and are not subject to the framework-reserved path filter. A function
cannot be passed in `vite.config.ts`; export it from a module.

See the [Sitemap guide](https://pracht.resynapse.dev/docs/sitemap).
