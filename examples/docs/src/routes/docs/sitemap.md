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

The file lists every concrete page: static routes plus the `getStaticPaths()` pages of SSG and ISG routes. Dynamic SSR and SPA routes have no enumerable paths and are left out. Entries are sorted and de-duplicated, with no cap.

URLs are your origin, your Vite `base`, and the page path, spelled the way the page is served under `pracht({ trailingSlash })`.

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
