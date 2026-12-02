import type { RenderMode } from "@pracht/core";
import type { PreactSsrPrecompileOptions } from "@pracht/preact-ssr-precompile";
import type { EnvSafetyOptions } from "./env-safety.ts";
import { createDefaultNodeAdapter, type PrachtAdapter } from "./plugin-adapter.ts";
import { normalizeAdditionalExtensions } from "./route-extensions.ts";

export type LlmsTxtSection = "pages" | "api" | "capabilities";

/**
 * Which spelling of a page URL is canonical: `"ignore"` (the default) answers
 * both `/about` and `/about/` and generates the first; `"never"` and
 * `"always"` generate one spelling and redirect the other to it with a 308.
 */
export type TrailingSlashPolicy = "ignore" | "never" | "always";

export interface PrachtLlmsTxtOptions {
  /** H1 title. Defaults to the app's package.json `name`. */
  title?: string;
  /**
   * Blockquote summary under the title. Defaults to the app's package.json
   * `description`; omitted when neither is set.
   */
  description?: string;
  /**
   * Origin (e.g. "https://example.com") prepended to every link so llms.txt
   * contains absolute URLs. Links stay root-relative when omitted.
   */
  origin?: string;
  /** Sections to emit. Defaults to ["pages", "api", "capabilities"]. */
  include?: LlmsTxtSection[];
  /**
   * Route/API path patterns to leave out, using the same segment globs as
   * `defineApp({ constraints })` (`*` = one segment, trailing `**` = the
   * rest). llms.txt invites agents to fetch every URL it lists, so exclude
   * anything an anonymous agent cannot use — pages behind an auth middleware,
   * internal tooling, deliberate error routes. Capabilities are matched by
   * their dispatch path (`/api/capabilities/**`).
   *
   * ```ts
   * llmsTxt: { exclude: ["/dashboard", "/admin/**"] }
   * ```
   */
  exclude?: string[];
  /**
   * Ceiling on how many prerendered instances a single dynamic route
   * contributes to the Pages section. Defaults to 50; `0` lists every
   * instance.
   *
   * The instances kept are the first ones `getStaticPaths()` returns, after
   * `exclude` is applied — the author's order, which for a blog is usually
   * newest-first.
   *
   * llms.txt is an index, not a sitemap. A 5,000-post blog expanded through
   * `getStaticPaths()` produces a 5,000-line, 180 KB file — larger than most
   * agent context budgets. Truncation is never silent: a line above the Pages
   * section names the route and the ratio it lists.
   */
  maxPagesPerRoute?: number;
}

export interface PrachtRobotsRule {
  /** Crawlers the group applies to. Defaults to `"*"`. */
  userAgent?: string | string[];
  allow?: string | string[];
  disallow?: string | string[];
  /** Seconds between requests; not honoured by every crawler. */
  crawlDelay?: number;
}

export interface PrachtRobotsOptions {
  /** Defaults to one group that allows every crawler everything. */
  rules?: PrachtRobotsRule | PrachtRobotsRule[];
  /**
   * Absolute sitemap URL(s). Defaults to `<sitemap.origin>/sitemap.xml` when
   * the `sitemap` option is enabled.
   */
  sitemap?: string | string[];
  /** Preferred host, emitted as a `Host:` line. */
  host?: string;
}

export type PrachtSitemapChangeFrequency =
  | "always"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "never";

export interface PrachtSitemapOptions {
  /** Absolute http(s) origin prepended to every path, e.g. `https://example.com`. */
  origin: string;
  /**
   * Path patterns to leave out, using the same segment globs as
   * `llmsTxt.exclude` (`*` = one segment, trailing `**` = the rest).
   *
   * ```ts
   * sitemap: { origin: "https://example.com", exclude: ["/dashboard", "/admin/**"] }
   * ```
   */
  exclude?: string[];
  /** Written to every entry. */
  changeFrequency?: PrachtSitemapChangeFrequency;
  /** Written to every entry; a number from 0 to 1. */
  priority?: number;
}

/**
 * Optional client-router features, compiled out of the client bundle when
 * disabled. `prefetch`, `navigationGuards`, and `accessibleNavigation`
 * default to `true`: turn one off
 * only when the app really does not use it, since the router silently stops
 * honouring the corresponding route options and `<Link>` props.
 * `hydrationWarnings`, `richData`, and `islandsNavigation` add bytes and
 * default to `false`.
 */
export interface PrachtClientOptions {
  /**
   * JS prefetching of route-state JSON and route/shell chunks, driven by
   * `route({ prefetch })` and `<Link prefetch>`. Off also drops the separate
   * prefetch chunk the router loads on every page, and makes the imperative
   * `prefetch()` export a no-op.
   */
  prefetch?: boolean;
  /**
   * `useBlocker()` navigation guards. Off also drops the per-history-entry
   * index the router stamps so a refused back/forward traversal can be put
   * back, and makes `useBlocker()` never block (it warns in development).
   */
  navigationGuards?: boolean;
  /**
   * After a client navigation to another page, move focus to the new page
   * (its `autofocus` element, else the top of the document) and announce it
   * to screen readers through a visually hidden live region, as a page load
   * would. Focus the app moves itself is left alone. Turn it off only when the
   * app manages focus and announcements on its own.
   */
  accessibleNavigation?: boolean;
  /**
   * Keep the hydration-mismatch reporter — the red banner and the matching
   * `console.error`, otherwise development-only — in the production client and
   * islands bundles, so a build can be checked for mismatches before it is
   * deployed. Defaults to `false`.
   *
   * Dev and production do not render the same HTML: an SSG build goes through
   * `@pracht/preact-ssr-precompile` and ships prerendered markup, so a
   * mismatch that only exists in the output you are about to deploy never
   * reaches the dev-mode banner. Build with this on, serve the output, walk
   * the emitted pages, and fail on anything reported. Leave it off for the
   * build you ship: it costs bytes and shows visitors the banner.
   */
  hydrationWarnings?: boolean;
  /**
   * Send loader data to the browser with its types intact: `Date`, `Map`,
   * `Set`, `BigInt`, `RegExp`, `URL`, `undefined`, non-finite numbers, and
   * shared or circular references arrive as what the loader returned instead
   * of their `JSON.stringify` form. Adds the route-data decoder to the client
   * bundle (about 0.3 KB gzip on full-hydration routes), and makes a loader
   * that returns a function, symbol, or class instance without `toJSON()`
   * fail with an error naming the path. Defaults to `false`.
   */
  richData?: boolean;
  /**
   * Navigate between `hydration: "islands"` pages without reloading the
   * document: the islands bootstrap fetches the next page's HTML through the
   * Navigation API, swaps it in, keeps the islands both pages share (and their
   * state), and hydrates the new ones. Pages it cannot swap — full-hydration
   * routes, other origins, nonce-based CSP — still load normally, as does every
   * link in a browser without the Navigation API. Every islands page then
   * loads the bootstrap, even one that renders no island. Defaults to `false`.
   */
  islandsNavigation?: boolean;
}

export interface PrachtPluginOptions {
  /**
   * Switch off client-router features the app does not use, so they are
   * compiled out of the client bundle. See {@link PrachtClientOptions}.
   */
  client?: PrachtClientOptions;
  /**
   * Group the Preact runtime into a shared `vendor` chunk. Defaults to `true`.
   *
   * The group is appended to whatever `build.rollupOptions.output` chunking
   * the app configures, so app-level grouping and the framework chunk compose
   * (see `frameworkChunkGroups()`). Set `false` to contribute nothing at all —
   * for an app that places `frameworkChunkGroups()` itself, or one that wants
   * Preact merged into its own chunks.
   */
  vendorChunk?: boolean;
  /**
   * Inline the matched route and shell's emitted production CSS in the HTML
   * head instead of linking those assets. Defaults to `false`; enable it for
   * small critical stylesheets after accounting for HTML/cache duplication.
   */
  inlineCss?: boolean;
  appFile?: string;
  routesDir?: string;
  shellsDir?: string;
  middlewareDir?: string;
  apiDir?: string;
  serverDir?: string;
  /**
   * Additional dot-prefixed route and shell module extensions to discover,
   * such as `[".vue"]`. Register the Vite plugin that transforms the format
   * separately; Pracht only discovers the modules and applies its route
   * client/server handling. Defaults to no additional extensions. `.tsrx`
   * remains discovered without configuration for backward compatibility.
   */
  additionalExtensions?: readonly string[];
  /**
   * Directory containing island components hydrated on
   * `hydration: "islands"` routes. Defaults to "/src/islands".
   */
  islandsDir?: string;
  /**
   * Directory containing server islands: components rendered per
   * request, with the visitor's cookies and middleware context, inside
   * otherwise cached pages. Defaults to "/src/server-islands".
   */
  serverIslandsDir?: string;
  /**
   * Directory containing capability modules registered in the app manifest
   * via `capabilities: { ... }`. Defaults to "/src/capabilities".
   */
  capabilitiesDir?: string;
  adapter?: PrachtAdapter;
  /** Enable file-system pages routing by pointing to the pages directory (e.g. "/src/pages"). */
  pagesDir?: string;
  /** Default render mode for pages when RENDER_MODE is not exported. Defaults to "ssr". */
  pagesDefaultRender?: RenderMode;
  /** Maximum number of SSG/ISG pages rendered concurrently during `pracht build`. */
  prerenderConcurrency?: number;
  /** Maximum request body size (bytes) accepted by the dev SSR middleware. Defaults to 1 MiB. */
  maxBodySize?: number;
  /**
   * Per-route gzip client-JS budgets evaluated by `pracht build`, e.g.
   * `{ "*": "120kb", "/dashboard": "200kb" }`. `"*"` applies to every route;
   * explicit route paths override it. Values are byte counts or size strings
   * ("120kb", "1mb"). Exceeded budgets fail the build unless
   * `pracht build --no-budget-fail` is used.
   */
  budgets?: Record<string, string | number>;
  /**
   * Opt into precompiling safe Preact JSX DOM subtrees for SSR/SSG server bundles.
   * Client bundles keep the normal Preact JSX transform for hydration.
   */
  precompileSsrJsx?: boolean | PreactSsrPrecompileOptions;
  /**
   * Client-bundle env leak detection. Enabled by default: production client
   * chunks referencing `process.env.X` / `import.meta.env.X` for a non-public
   * variable fail the build. Pass `{ allow: ["NAME"] }` to permit specific
   * variables, or `false` to disable the check entirely.
   */
  envSafety?: false | EnvSafetyOptions;
  /**
   * Opt into emitting an llms.txt file (https://llmstxt.org) generated from
   * the resolved app graph. `pracht build` writes `dist/client/llms.txt` and
   * the dev server serves `/llms.txt` live. Disabled by default.
   */
  llmsTxt?: false | PrachtLlmsTxtOptions;
  /**
   * Opt into emitting a robots.txt file. `pracht build` writes
   * `dist/client/robots.txt` and the dev server serves `/robots.txt` live.
   * `robots: {}` allows every crawler everything. Disabled by default.
   */
  robots?: false | PrachtRobotsOptions;
  /**
   * Opt into emitting a sitemap.xml file listing every concrete page path
   * (static routes plus `getStaticPaths()` instances of SSG/ISG routes).
   * `pracht build` writes `dist/client/sitemap.xml` and the dev server serves
   * `/sitemap.xml` live. Disabled by default.
   */
  sitemap?: false | PrachtSitemapOptions;
  /**
   * Publish `<path>.md` next to every SSG page whose route has a static
   * `markdown` string export and no middleware, link it from the page's
   * `<head>` and from llms.txt, and serve `/<path>.md` in `pracht dev`. The
   * file is the export verbatim, served with the page's headers. Defaults to
   * `true`; `false` keeps Markdown available through `Accept` negotiation only.
   */
  markdownFiles?: boolean;
  /**
   * Register the dev-only, read-only `pracht_*` WebMCP page tools on every
   * document `pracht dev` serves, so an agent-driven browser can ask the tab
   * which route matched, what its loader returned, which islands hydrated,
   * and what the last error was. `false` skips the script tag and the module.
   * Never part of a build either way. Enabled by default.
   */
  devPageTools?: boolean;
  /**
   * The canonical spelling of page URLs. `"ignore"` (the default) serves a
   * page at both `/about` and `/about/` and generates links without the
   * slash. `"never"` and `"always"` make one spelling canonical: links,
   * `href()`, `redirect()`, client navigation, prerender requests, and
   * llms.txt use it, and document requests for the other spelling get a 308
   * that keeps the query string. The root and a deploy base keep their slash.
   * API routes, files, route-state requests, and Markdown negotiation are
   * never redirected. A last segment containing a dot (`/feed.xml`) is a file
   * name and never gets a trailing slash.
   */
  trailingSlash?: TrailingSlashPolicy;
}

export type ResolvedPrachtPluginOptions = Required<PrachtPluginOptions>;

export const CLIENT_FEATURE_DEFAULTS: Required<PrachtClientOptions> = {
  prefetch: true,
  navigationGuards: true,
  accessibleNavigation: true,
  hydrationWarnings: false,
  richData: false,
  islandsNavigation: false,
};

const DEFAULTS: ResolvedPrachtPluginOptions = {
  client: CLIENT_FEATURE_DEFAULTS,
  vendorChunk: true,
  inlineCss: false,
  appFile: "/src/routes.ts",
  middlewareDir: "/src/middleware",
  routesDir: "/src/routes",
  shellsDir: "/src/shells",
  apiDir: "/src/api",
  serverDir: "/src/server",
  additionalExtensions: [],
  islandsDir: "/src/islands",
  serverIslandsDir: "/src/server-islands",
  capabilitiesDir: "/src/capabilities",
  adapter: createDefaultNodeAdapter(),
  pagesDir: "",
  pagesDefaultRender: "ssr",
  prerenderConcurrency: 10,
  maxBodySize: 1024 * 1024,
  budgets: {},
  precompileSsrJsx: false,
  envSafety: {},
  llmsTxt: false,
  robots: false,
  sitemap: false,
  markdownFiles: true,
  devPageTools: true,
  trailingSlash: "ignore",
};

const TRAILING_SLASH_POLICIES = new Set<unknown>(["ignore", "never", "always"]);

export function resolveOptions(options: PrachtPluginOptions): ResolvedPrachtPluginOptions {
  const resolved = {
    ...DEFAULTS,
    ...options,
  };
  // An explicit `llmsTxt: undefined` (permitted by the optional type) would
  // spread over the `false` default — treat it as disabled, not invalid.
  if (resolved.llmsTxt === undefined) {
    resolved.llmsTxt = false;
  }
  if (resolved.robots === undefined) {
    resolved.robots = false;
  }
  if (resolved.sitemap === undefined) {
    resolved.sitemap = false;
  }
  if (resolved.devPageTools === undefined) {
    resolved.devPageTools = true;
  }
  if (resolved.markdownFiles === undefined) {
    resolved.markdownFiles = true;
  }
  if (typeof resolved.markdownFiles !== "boolean") {
    throw new Error(
      `pracht({ markdownFiles }) expects a boolean, got ${JSON.stringify(resolved.markdownFiles)}.`,
    );
  }
  if (typeof resolved.devPageTools !== "boolean") {
    throw new Error("pracht({ devPageTools }) expects a boolean.");
  }
  if (resolved.trailingSlash === undefined) {
    resolved.trailingSlash = "ignore";
  }
  if (!TRAILING_SLASH_POLICIES.has(resolved.trailingSlash)) {
    throw new Error(
      `pracht({ trailingSlash }) expects "ignore", "never", or "always", got ${JSON.stringify(resolved.trailingSlash)}.`,
    );
  }
  resolved.client = resolveClientOptions(options.client);
  if (typeof resolved.vendorChunk !== "boolean") {
    throw new Error(
      `pracht({ vendorChunk }) expects a boolean, got ${JSON.stringify(resolved.vendorChunk)}.`,
    );
  }
  if (typeof resolved.inlineCss !== "boolean") {
    throw new Error(
      `pracht({ inlineCss }) expects a boolean, got ${JSON.stringify(resolved.inlineCss)}.`,
    );
  }
  resolved.additionalExtensions = normalizeAdditionalExtensions(resolved.additionalExtensions);
  if (!new Set(["spa", "ssr", "ssg", "isg"]).has(resolved.pagesDefaultRender)) {
    throw new Error('pracht({ pagesDefaultRender }) expects "spa", "ssr", "ssg", or "isg".');
  }
  if (!Number.isInteger(resolved.prerenderConcurrency) || resolved.prerenderConcurrency <= 0) {
    throw new Error("pracht({ prerenderConcurrency }) expects a positive integer.");
  }
  if (!Number.isInteger(resolved.maxBodySize) || resolved.maxBodySize <= 0) {
    throw new Error("pracht({ maxBodySize }) expects a positive integer number of bytes.");
  }
  validateBudgets(resolved.budgets);
  validateLlmsTxt(resolved.llmsTxt);
  validateRobots(resolved.robots);
  validateSitemap(resolved.sitemap);
  return resolved;
}

function resolveClientOptions(
  client: PrachtClientOptions | undefined,
): Required<PrachtClientOptions> {
  if (client === undefined) return CLIENT_FEATURE_DEFAULTS;
  if (typeof client !== "object" || client === null) {
    throw new Error("pracht({ client }) expects an options object.");
  }
  const resolved = { ...CLIENT_FEATURE_DEFAULTS };
  for (const key of Object.keys(CLIENT_FEATURE_DEFAULTS) as Array<keyof PrachtClientOptions>) {
    const value = client[key];
    if (value === undefined) continue;
    if (typeof value !== "boolean") {
      throw new Error(
        `pracht({ client: { ${key} } }) expects a boolean, got ${JSON.stringify(value)}.`,
      );
    }
    resolved[key] = value;
  }
  const unknown = Object.keys(client).filter((key) => !(key in CLIENT_FEATURE_DEFAULTS));
  if (unknown.length > 0) {
    throw new Error(
      `pracht({ client }) does not accept ${unknown.map((key) => JSON.stringify(key)).join(", ")}. ` +
        `Known features: ${Object.keys(CLIENT_FEATURE_DEFAULTS).join(", ")}.`,
    );
  }
  return resolved;
}

const LLMS_TXT_SECTIONS = new Set<LlmsTxtSection>(["pages", "api", "capabilities"]);

function validateLlmsTxt(llmsTxt: false | PrachtLlmsTxtOptions): void {
  if (llmsTxt === false) return;
  if (typeof llmsTxt !== "object" || llmsTxt === null) {
    throw new Error("pracht({ llmsTxt }) expects false or an options object.");
  }
  if (llmsTxt.include !== undefined) {
    const isValid =
      Array.isArray(llmsTxt.include) &&
      llmsTxt.include.every((section) => LLMS_TXT_SECTIONS.has(section));
    if (!isValid) {
      throw new Error(
        `pracht({ llmsTxt: { include } }) expects an array of "pages", "api", and/or "capabilities", got ${JSON.stringify(llmsTxt.include)}.`,
      );
    }
  }
  // A negative or fractional ceiling would silently round into a listing
  // nobody asked for; `0` is the documented "list everything".
  if (llmsTxt.maxPagesPerRoute !== undefined) {
    const value = llmsTxt.maxPagesPerRoute;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new Error(
        `pracht({ llmsTxt: { maxPagesPerRoute } }) expects a non-negative integer (0 lists every page), got ${JSON.stringify(value)}.`,
      );
    }
  }
}

function isAbsoluteHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const protocol = new URL(value).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

function toList<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function assertSingleLineStrings(option: string, value: unknown): void {
  for (const entry of toList(value)) {
    if (typeof entry !== "string" || entry === "" || /[\r\n]/.test(entry)) {
      throw new Error(
        `pracht({ ${option} }) expects non-empty single-line strings, got ${JSON.stringify(entry)}.`,
      );
    }
  }
}

function validateRobots(robots: false | PrachtRobotsOptions): void {
  if (robots === false) return;
  if (typeof robots !== "object" || robots === null || Array.isArray(robots)) {
    throw new Error("pracht({ robots }) expects false or an options object.");
  }
  for (const rule of toList(robots.rules)) {
    if (typeof rule !== "object" || rule === null || Array.isArray(rule)) {
      throw new Error(
        `pracht({ robots: { rules } }) expects rule objects such as { userAgent: "*", disallow: "/admin" }, got ${JSON.stringify(rule)}.`,
      );
    }
    assertSingleLineStrings("robots: { rules: { userAgent } }", rule.userAgent);
    assertSingleLineStrings("robots: { rules: { allow } }", rule.allow);
    assertSingleLineStrings("robots: { rules: { disallow } }", rule.disallow);
    if (
      rule.crawlDelay !== undefined &&
      (typeof rule.crawlDelay !== "number" ||
        !Number.isFinite(rule.crawlDelay) ||
        rule.crawlDelay < 0)
    ) {
      throw new Error(
        `pracht({ robots: { rules: { crawlDelay } } }) expects a non-negative number, got ${JSON.stringify(rule.crawlDelay)}.`,
      );
    }
  }
  if (robots.host !== undefined) assertSingleLineStrings("robots: { host }", robots.host);
  for (const sitemap of toList(robots.sitemap)) {
    if (!isAbsoluteHttpUrl(sitemap) || /[\r\n]/.test(sitemap)) {
      throw new Error(
        `pracht({ robots: { sitemap } }) expects absolute http(s) URLs such as "https://example.com/sitemap.xml", got ${JSON.stringify(sitemap)}.`,
      );
    }
  }
}

const SITEMAP_CHANGE_FREQUENCIES = new Set<unknown>([
  "always",
  "hourly",
  "daily",
  "weekly",
  "monthly",
  "yearly",
  "never",
]);

function validateSitemap(sitemap: false | PrachtSitemapOptions): void {
  if (sitemap === false) return;
  if (typeof sitemap !== "object" || sitemap === null || Array.isArray(sitemap)) {
    throw new Error("pracht({ sitemap }) expects false or an options object.");
  }
  if (!isAbsoluteHttpUrl(sitemap.origin)) {
    throw new Error(
      `pracht({ sitemap: { origin } }) expects an absolute http(s) URL such as "https://example.com", got ${JSON.stringify(sitemap.origin)}.`,
    );
  }
  if (
    sitemap.exclude !== undefined &&
    (!Array.isArray(sitemap.exclude) ||
      sitemap.exclude.some((pattern) => typeof pattern !== "string"))
  ) {
    throw new Error(
      `pracht({ sitemap: { exclude } }) expects an array of path patterns, got ${JSON.stringify(sitemap.exclude)}.`,
    );
  }
  if (
    sitemap.changeFrequency !== undefined &&
    !SITEMAP_CHANGE_FREQUENCIES.has(sitemap.changeFrequency)
  ) {
    throw new Error(
      `pracht({ sitemap: { changeFrequency } }) expects one of ${[...SITEMAP_CHANGE_FREQUENCIES].join(", ")}, got ${JSON.stringify(sitemap.changeFrequency)}.`,
    );
  }
  if (
    sitemap.priority !== undefined &&
    (typeof sitemap.priority !== "number" ||
      !Number.isFinite(sitemap.priority) ||
      sitemap.priority < 0 ||
      sitemap.priority > 1)
  ) {
    throw new Error(
      `pracht({ sitemap: { priority } }) expects a number from 0 to 1, got ${JSON.stringify(sitemap.priority)}.`,
    );
  }
}

function validateBudgets(budgets: Record<string, string | number>): void {
  for (const [key, value] of Object.entries(budgets)) {
    if (key !== "*" && !key.startsWith("/")) {
      throw new Error(
        `pracht({ budgets }) keys must be "*" or a route path starting with "/", got ${JSON.stringify(key)}.`,
      );
    }
    const isValidNumber = typeof value === "number" && Number.isFinite(value) && value > 0;
    const isValidString = typeof value === "string" && value.trim().length > 0;
    if (!isValidNumber && !isValidString) {
      throw new Error(
        `pracht({ budgets }) values must be a positive number of bytes or a size string like "120kb", got ${JSON.stringify(value)} for ${JSON.stringify(key)}.`,
      );
    }
  }
}
