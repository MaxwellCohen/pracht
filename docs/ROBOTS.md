# robots.txt

Opt-in generated `robots.txt`, enabled by the vite plugin's `robots` option
(default `false`) and modeled on `llmsTxt`. A plain `public/robots.txt` keeps
working for apps that do not need it. Sibling feature: [SITEMAP.md](SITEMAP.md).

## Option

`robots: { rules?, sitemap?, host? }`. `robots: {}` emits `User-Agent: *` /
`Allow: /`. `rules` is one rule or an array of
`{ userAgent?, allow?, disallow?, crawlDelay? }`; `userAgent` defaults to `*`.

Validation (`validateRobots` in `packages/vite-plugin/src/plugin-options.ts`)
runs in `resolveOptions` and throws `pracht({ robots ... }) expects ...`. An
explicit `undefined` normalizes to `false`.

## Serializer

`buildRobotsTxt(options)` (`packages/framework/src/robots-txt.ts`, exported from
`@pracht/core/server`) is synchronous. Output: `User-Agent`, `Allow`,
`Disallow`, `Crawl-delay` per group, groups separated by a blank line, then
`Host` and `Sitemap` lines. Values with line breaks are rejected so a value
cannot inject a directive; a negative `crawlDelay` is rejected.

## Sitemap line

When `sitemap` is enabled and `robots.sitemap` is unset, the plugin adds
`<sitemap.origin>/sitemap.xml` (through `withBase`). An explicit
`robots.sitemap` replaces it.

## Codegen, dev, build

- `resolveRobotsConfig` in `plugin-codegen.ts` JSON-stringifies the config into
  the server virtual module, imports the serializer only when enabled, and
  exports `generateRobotsTxt`.
- Dev (`plugin-dev-ssr.ts`): `GET`/`HEAD` `/robots.txt` is served from the
  generator with `text/plain` and the default security headers. Vite's
  `publicDir` middleware runs first, so a `public/robots.txt` still wins in dev;
  a startup warning flags the mismatch, and a route-collision warning fires
  when an app route matches the path.
- Build (`packages/cli/src/commands/build.ts`): right after `llms.txt`, the
  result is collision-checked against content artifacts, warned about if it
  overwrites `public/robots.txt`, and written to `dist/client/robots.txt`.
  Every adapter, including static, serves `dist/client`.
