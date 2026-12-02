---
title: robots.txt
lead: Serve a robots.txt as a static file in public/, or generate it from the robots option of the pracht() Vite plugin.
---

## A static file

If your rules never change, put them in `public/robots.txt`. Vite copies `public/` into the build output, so every adapter serves it at `/robots.txt`, in dev and in production. You need nothing else.

```txt [public/robots.txt]
User-agent: *
Allow: /
Disallow: /admin
```

## Generate it with the robots option

Turn on the `robots` option when you would rather configure the rules in code. `robots: {}` allows every crawler everything. `rules` takes one rule or an array, `userAgent` defaults to `*`, and every field is optional.

```ts [vite.config.ts]
pracht({
  adapter: nodeAdapter(),
  robots: {
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/admin", "/dashboard"] },
      { userAgent: "Googlebot", crawlDelay: 5 },
    ],
    host: "example.com",
  },
});
```

This produces:

```txt
User-Agent: *
Allow: /
Disallow: /admin
Disallow: /dashboard

User-Agent: Googlebot
Crawl-delay: 5

Host: example.com
```

When the [`sitemap` option](/docs/sitemap) is also enabled, a `Sitemap: <origin>/sitemap.xml` line is added for you. Set `robots.sitemap` to a URL or an array of URLs to list your own instead.

## What you observe

- `pracht dev` serves `/robots.txt` live.
- `pracht build` writes `dist/client/robots.txt` for every adapter, including static export.
- With the option off, nothing is generated and `public/robots.txt`, if you have one, is served as is.

Keep one or the other. If both exist, dev serves `public/robots.txt`, while `pracht build` overwrites it with the generated file and prints a warning.
