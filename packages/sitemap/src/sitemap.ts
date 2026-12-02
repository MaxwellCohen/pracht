import type { ModuleRegistry, ResolvedRoute, RouteModule, RouteParams } from "@pracht/core";
import {
  applyTrailingSlash,
  buildPathFromSegments,
  resolveRegistryModule,
  withBase,
} from "@pracht/core/server";

export interface BuildSitemapXmlOptions {
  /** `resolvedApp.routes` from the generated server module. */
  routes: readonly ResolvedRoute[];
  registry?: ModuleRegistry;
  /** Absolute http(s) origin prepended to every path, e.g. `https://example.com`. */
  origin: string;
  /**
   * Path patterns to leave out: `*` matches one segment and a trailing `**`
   * matches the rest. Reserved `_pracht` / `__pracht` paths are always omitted.
   */
  exclude?: readonly string[];
  /** Extra route paths to list, merged with the graph's. */
  include?: readonly string[];
  /**
   * An imported `include` module and its root-relative path. Its default export
   * is a `string[]` or a function returning one, read each time the sitemap is built.
   */
  includeModule?: { module: unknown; path: string };
  /** URLs per file before splitting into a sitemap index. Default and maximum 50,000. */
  maxUrlsPerFile?: number;
}

export const MAX_URLS_PER_FILE = 50_000;

/** Throws unless the value is an integer from 1 to 50,000; returns the limit. */
export function normalizeMaxUrlsPerFile(value: unknown): number {
  if (value === undefined) return MAX_URLS_PER_FILE;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_URLS_PER_FILE
  ) {
    throw new TypeError(
      `Invalid sitemap maxUrlsPerFile ${JSON.stringify(value)}: expected an integer from 1 to ${MAX_URLS_PER_FILE}.`,
    );
  }
  return value;
}

export interface SitemapFile {
  /** `sitemap.xml`, or `sitemap-N.xml` for a chunk of a split sitemap. */
  fileName: string;
  content: string;
}

/** Throws unless every value is a root-relative path without origin, query, or hash. */
export function validateIncludePaths(values: unknown, source: string): string[] {
  if (!Array.isArray(values)) {
    throw new TypeError(`${source} must be an array of paths, got ${JSON.stringify(values)}.`);
  }
  for (const value of values) {
    if (
      typeof value !== "string" ||
      !value.startsWith("/") ||
      value.startsWith("//") ||
      /[?#]/.test(value)
    ) {
      throw new TypeError(
        `Invalid sitemap include path ${JSON.stringify(value)} in ${source}: expected a path starting with "/", without origin, query, or hash.`,
      );
    }
  }
  return values as string[];
}

async function resolveIncludePaths(options: BuildSitemapXmlOptions): Promise<string[]> {
  const paths = options.include ? validateIncludePaths(options.include, "sitemap() include") : [];
  const loaded = options.includeModule;
  if (!loaded) return paths;
  const source = `the include module ${JSON.stringify(loaded.path)}`;
  const exported = (loaded.module as { default?: unknown } | undefined)?.default;
  if (exported === undefined) {
    throw new TypeError(
      `${source} has no default export: export a string[] or a function returning one.`,
    );
  }
  const values = typeof exported === "function" ? await exported() : exported;
  return [...paths, ...validateIncludePaths(values, `${source} default export`)];
}

// Segments pracht reserves for its own endpoints; they are plumbing, not pages.
const RESERVED_PATH_SEGMENTS = new Set(["_pracht", "__pracht"]);

export function isReservedPath(path: string): boolean {
  return path.split("/").some((segment) => RESERVED_PATH_SEGMENTS.has(segment));
}

/** Throws when `origin` is not an absolute http(s) URL; returns it without trailing slashes. */
export function normalizeOrigin(origin: unknown): string {
  let valid = false;
  if (typeof origin === "string") {
    try {
      const url = new URL(origin);
      valid = (url.protocol === "http:" || url.protocol === "https:") && !url.search && !url.hash;
    } catch {
      valid = false;
    }
  }
  if (!valid) {
    throw new TypeError(
      `Invalid sitemap origin ${JSON.stringify(origin)}: expected an absolute http(s) URL such as "https://example.com".`,
    );
  }
  return (origin as string).replace(/\/+$/, "");
}

function splitSegments(path: string): string[] {
  return path.split("/").filter(Boolean);
}

function matchesPattern(pattern: string, path: string): boolean {
  const patternSegments = splitSegments(pattern);
  const pathSegments = splitSegments(path);
  for (let index = 0; index < patternSegments.length; index += 1) {
    const patternSegment = patternSegments[index];
    if (patternSegment === "**") return true;
    const pathSegment = pathSegments[index];
    if (pathSegment === undefined) return false;
    if (patternSegment === "*") continue;
    if (patternSegment !== pathSegment) return false;
  }
  return patternSegments.length === pathSegments.length;
}

/**
 * Validates every pattern up front, not on first use, so a bad pattern fails
 * when the plugin is created instead of when an unrelated route is added.
 */
export function createExcludeMatcher(patterns: unknown): (path: string) => boolean {
  if (patterns === undefined) return () => false;
  if (!Array.isArray(patterns) || patterns.some((pattern) => typeof pattern !== "string")) {
    throw new TypeError("sitemap() exclude must be an array of path patterns.");
  }
  for (const pattern of patterns as string[]) {
    // An empty entry would match "/" and quietly drop the homepage.
    if (pattern === "") {
      throw new TypeError(
        'Invalid sitemap() exclude pattern: empty string. Remove it, or use "/" to exclude the homepage.',
      );
    }
    if (!pattern.startsWith("/") && pattern !== "**") {
      throw new TypeError(
        `Invalid sitemap() exclude pattern ${JSON.stringify(pattern)}: patterns are absolute and must ` +
          'start with "/" (or be "**" to match everything).',
      );
    }
    const segments = splitSegments(pattern);
    const wildcardIndex = segments.indexOf("**");
    if (wildcardIndex !== -1 && wildcardIndex !== segments.length - 1) {
      throw new TypeError(
        `Invalid sitemap() exclude pattern ${JSON.stringify(pattern)}: "**" is only supported as ` +
          'the final segment. "*" matches exactly one segment and a trailing "**" matches the rest.',
      );
    }
  }
  return (path) => (patterns as string[]).some((pattern) => matchesPattern(pattern, path));
}

function isDynamicRoute(route: ResolvedRoute): boolean {
  return route.segments.some((segment) => segment.type === "param" || segment.type === "catchall");
}

async function loadRouteModule(
  registry: ModuleRegistry | undefined,
  file: string,
): Promise<RouteModule | undefined> {
  try {
    return await resolveRegistryModule<RouteModule>(registry?.routeModules, file);
  } catch {
    return undefined;
  }
}

/** Every concrete page path: static routes plus `getStaticPaths()` instances of SSG/ISG routes. */
async function collectPagePaths(
  routes: readonly ResolvedRoute[],
  registry: ModuleRegistry | undefined,
  isExcluded: (path: string) => boolean,
  included: readonly string[],
): Promise<string[]> {
  const paths = new Set<string>();
  const add = (path: string) => {
    if (!isReservedPath(path) && !isExcluded(path)) paths.add(path);
  };
  // `include` is explicit, so it skips the reserved-path filter.
  for (const path of included) if (!isExcluded(path)) paths.add(path);

  for (const route of routes) {
    if (!isDynamicRoute(route)) {
      add(route.path);
      continue;
    }

    // SSR/SPA routes with params have no enumerable URLs.
    if (route.render !== "ssg" && route.render !== "isg") continue;
    const routeModule = await loadRouteModule(registry, route.file);
    if (typeof routeModule?.getStaticPaths !== "function") continue;

    let paramSets: RouteParams[];
    try {
      paramSets = await routeModule.getStaticPaths();
    } catch {
      continue;
    }
    for (const params of paramSets) add(buildPathFromSegments(route.segments, params));
  }

  // Locale-independent ordering keeps the file byte-stable across machines.
  return [...paths].sort((left, right) => (left === right ? 0 : left < right ? -1 : 1));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Serialize absolute URLs, in the order given, as a sitemaps.org `<urlset>`. */
export function serializeSitemapXml(urls: readonly string[]): string {
  const blocks = urls.map((url) => `  <url>\n    <loc>${escapeXml(url)}</loc>\n  </url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${blocks.length > 0 ? `${blocks.join("\n")}\n` : ""}</urlset>\n`;
}

/**
 * Every file the sitemap needs: one `sitemap.xml` urlset, or above the limit a
 * `sitemap.xml` index followed by `sitemap-N.xml` chunks.
 */
export async function buildSitemapFiles(options: BuildSitemapXmlOptions): Promise<SitemapFile[]> {
  const origin = normalizeOrigin(options.origin);
  const limit = normalizeMaxUrlsPerFile(options.maxUrlsPerFile);
  const isExcluded = createExcludeMatcher(options.exclude);
  const included = await resolveIncludePaths(options);
  const paths = await collectPagePaths(options.routes, options.registry, isExcluded, included);
  // Paths come from the route table, so they carry no deploy base. URLs take
  // the trailing-slash spelling the pages are served with.
  const urls = paths.map((path) => `${origin}${withBase(applyTrailingSlash(path))}`);
  if (urls.length <= limit)
    return [{ fileName: "sitemap.xml", content: serializeSitemapXml(urls) }];

  const chunks: SitemapFile[] = [];
  for (let start = 0; start < urls.length; start += limit) {
    chunks.push({
      fileName: `sitemap-${chunks.length + 1}.xml`,
      content: serializeSitemapXml(urls.slice(start, start + limit)),
    });
  }
  // File URLs are not pages, so the trailing-slash policy does not apply.
  const locs = chunks.map((chunk) => `${origin}${withBase(`/${chunk.fileName}`)}`);
  const blocks = locs.map((loc) => `  <sitemap>\n    <loc>${escapeXml(loc)}</loc>\n  </sitemap>`);
  const index = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${blocks.join("\n")}\n</sitemapindex>\n`;
  return [{ fileName: "sitemap.xml", content: index }, ...chunks];
}

/** The `sitemap.xml` file alone: the urlset, or the index when the sitemap is split. */
export async function buildSitemapXml(options: BuildSitemapXmlOptions): Promise<string> {
  return (await buildSitemapFiles(options))[0].content;
}
