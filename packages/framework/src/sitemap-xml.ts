/**
 * sitemap.xml generation (https://www.sitemaps.org/protocol.html) from the
 * resolved app graph.
 *
 * `pracht build` writes the result to `dist/client/sitemap.xml` and the dev SSR
 * middleware serves it live at `/sitemap.xml` when the vite plugin's `sitemap`
 * option is enabled. Entries are every concrete page path — static routes and
 * the `getStaticPaths()` instances of SSG/ISG routes — sorted by path, so the
 * file is byte-stable.
 */

import { applyTrailingSlash, withBase } from "./base.ts";
import { collectPageEntries, createExcludeMatcher, isReservedPath } from "./page-paths.ts";
import type { ModuleRegistry, ResolvedPrachtApp } from "./types.ts";

export type SitemapChangeFrequency =
  | "always"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "never";

export interface BuildSitemapXmlOptions {
  app: ResolvedPrachtApp;
  registry?: ModuleRegistry;
  /** Absolute http(s) origin prepended to every path, e.g. `https://example.com`. */
  origin: string;
  /**
   * Path patterns to leave out, using the same segment globs as
   * `llmsTxt.exclude` (`*` = one segment, trailing `**` = the rest). Reserved
   * `_pracht` / `__pracht` paths are always omitted.
   */
  exclude?: readonly string[];
  /** Written to every entry. */
  changeFrequency?: SitemapChangeFrequency;
  /** Written to every entry; a number from 0 to 1. */
  priority?: number;
}

/** One `<url>` in a serialized sitemap. */
export interface SitemapXmlEntry {
  /** Absolute http(s) URL. */
  url: string;
  /** ISO 8601 date or date-time. */
  lastModified?: string;
  changeFrequency?: SitemapChangeFrequency;
  priority?: number;
  /** `hreflang` → absolute URL, emitted as `xhtml:link rel="alternate"`. */
  alternates?: Readonly<Record<string, string>>;
}

export const SITEMAP_CHANGE_FREQUENCIES: readonly SitemapChangeFrequency[] = [
  "always",
  "hourly",
  "daily",
  "weekly",
  "monthly",
  "yearly",
  "never",
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function assertAbsoluteUrl(url: unknown, label: string): string {
  let valid = false;
  if (typeof url === "string") {
    try {
      const protocol = new URL(url).protocol;
      valid = protocol === "http:" || protocol === "https:";
    } catch {
      valid = false;
    }
  }
  if (!valid) {
    throw new Error(
      `Invalid sitemap ${label} ${JSON.stringify(url)}: expected an absolute http(s) URL such as "https://example.com/about".`,
    );
  }
  return url as string;
}

function assertChangeFrequency(value: unknown, url: string): void {
  if (!SITEMAP_CHANGE_FREQUENCIES.includes(value as SitemapChangeFrequency)) {
    throw new Error(
      `Invalid sitemap changeFrequency ${JSON.stringify(value)} for ${url}: expected one of ${SITEMAP_CHANGE_FREQUENCIES.join(", ")}.`,
    );
  }
}

function assertPriority(value: unknown, url: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(
      `Invalid sitemap priority ${JSON.stringify(value)} for ${url}: expected a number from 0 to 1.`,
    );
  }
}

/** Serialize entries in the order given. */
export function serializeSitemapXml(entries: readonly SitemapXmlEntry[]): string {
  let hasAlternates = false;
  const blocks = entries.map((entry) => {
    const url = assertAbsoluteUrl(entry?.url, "url");
    const lines = [`    <loc>${escapeXml(url)}</loc>`];
    if (entry.lastModified !== undefined) {
      lines.push(`    <lastmod>${escapeXml(entry.lastModified)}</lastmod>`);
    }
    if (entry.changeFrequency !== undefined) {
      assertChangeFrequency(entry.changeFrequency, url);
      lines.push(`    <changefreq>${entry.changeFrequency}</changefreq>`);
    }
    if (entry.priority !== undefined) {
      assertPriority(entry.priority, url);
      lines.push(`    <priority>${entry.priority}</priority>`);
    }
    for (const [language, href] of Object.entries(entry.alternates ?? {})) {
      hasAlternates = true;
      assertAbsoluteUrl(href, `alternate ${language} for ${url}`);
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="${escapeXml(language)}" href="${escapeXml(href)}" />`,
      );
    }
    return `  <url>\n${lines.join("\n")}\n  </url>`;
  });

  const namespaces = hasAlternates
    ? ' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"'
    : ' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset${namespaces}>\n${blocks.length > 0 ? `${blocks.join("\n")}\n` : ""}</urlset>\n`;
}

export async function buildSitemapXml(options: BuildSitemapXmlOptions): Promise<string> {
  const origin = assertAbsoluteUrl(options.origin, "origin").replace(/\/+$/, "");
  if (options.changeFrequency !== undefined) assertChangeFrequency(options.changeFrequency, origin);
  if (options.priority !== undefined) assertPriority(options.priority, origin);

  const excludesPattern = createExcludeMatcher(options.exclude, "sitemap.exclude");
  const collected = await collectPageEntries(options.app.routes, options.registry, {
    isExcluded: (path) => isReservedPath(path) || excludesPattern(path),
    maxPagesPerRoute: 0,
  });

  // Paths come from the route table, so they carry no deploy base. URLs take
  // the `pracht({ trailingSlash })` spelling, as the pages are served.
  return serializeSitemapXml(
    collected.pages.map((page) => ({
      url: `${origin}${withBase(applyTrailingSlash(page.path))}`,
      ...(options.changeFrequency === undefined
        ? {}
        : { changeFrequency: options.changeFrequency }),
      ...(options.priority === undefined ? {} : { priority: options.priority }),
    })),
  );
}
