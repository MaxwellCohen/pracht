import { artifactFileName, normalizeRoutePath } from "./path.ts";
import type {
  ContentArtifact,
  ContentArtifactGenerator,
  ContentDocument,
  ContentLocaleOptions,
  ContentPathContext,
} from "./types.ts";

export interface RawContentArtifactsOptions<
  TFrontmatter extends Record<string, unknown>,
  TCompiled,
> {
  path: (document: ContentDocument<TFrontmatter, TCompiled>) => string | false;
  /** Emit the full source (default) or the frontmatter-free body. */
  representation?: "raw" | "body";
  contentType?: string;
}

/** Emit selected source documents as ordinary static assets. */
export function rawContentArtifacts<TFrontmatter extends Record<string, unknown>, TCompiled>(
  options: RawContentArtifactsOptions<TFrontmatter, TCompiled>,
): ContentArtifactGenerator<TFrontmatter, TCompiled> {
  // Validate at definition time rather than when the generator runs: a bad
  // option would otherwise surface as a bare TypeError from inside a Vite
  // build hook, naming neither this helper nor the collection that used it.
  assertOptionsObject(options, "rawContentArtifacts");
  if (typeof options.path !== "function") {
    throw new TypeError(
      "rawContentArtifacts() requires a `path` function that maps a document to its artifact path, for example `{ path: (document) => `${document.path}.md` }`.",
    );
  }
  if (options.representation !== undefined && !["raw", "body"].includes(options.representation)) {
    throw new TypeError(
      `rawContentArtifacts() \`representation\` must be "raw" or "body", received ${JSON.stringify(options.representation)}.`,
    );
  }

  return ({ documents }) =>
    documents.flatMap((document) => {
      const path = options.path(document);
      if (path === false) return [];
      return [
        {
          path,
          source: options.representation === "body" ? document.body : document.raw,
          contentType: options.contentType ?? "text/markdown; charset=utf-8",
        },
      ];
    });
}

export interface LlmsTxtSection<
  TFrontmatter extends Record<string, unknown> = Record<string, unknown>,
  TCompiled = unknown,
> {
  /** `##` heading in the summary, also the label of the section's full-text file. */
  heading: string;
  match: string | ((document: ContentDocument<TFrontmatter, TCompiled>) => boolean);
  /** List the section's entries under the summary's single trailing `## Optional` heading. */
  optional?: boolean;
  /**
   * Emit a companion file at this path that inlines only this section's
   * documents, for example `/llms-guides.txt`. The summary lists it under
   * `## Optional`. Not emitted when the section matches no document.
   */
  fullPath?: string;
  /**
   * Order of this section's entries, in the summary and in its full-text
   * file. Defaults to collection order.
   */
  sort?: (
    a: ContentDocument<TFrontmatter, TCompiled>,
    b: ContentDocument<TFrontmatter, TCompiled>,
  ) => number;
}

export interface LlmsTxtArtifactsOptions<
  TFrontmatter extends Record<string, unknown> = Record<string, unknown>,
  TCompiled = unknown,
> {
  title: string;
  description?: string;
  /**
   * Absolute site origin, optionally with a base path, prefixed to every link.
   * An empty string is treated as unset.
   */
  origin?: string;
  /** Free-form Markdown lines placed between the description and the first section. */
  details?: readonly string[];
  sections?: readonly LlmsTxtSection<TFrontmatter, TCompiled>[];
  summaryPath?: string;
  /** Set false to skip the full-source companion. Defaults to `/llms-full.txt`. */
  fullPath?: string | false;
  /**
   * Root-relative URL each summary entry links to, joined to `origin`.
   * Defaults to the document's route, `document.path`.
   */
  link?: (document: ContentDocument<TFrontmatter, TCompiled>) => string;
  titleField?: string;
  descriptionField?: string;
}

const MARKDOWN = "text/markdown; charset=utf-8";

/**
 * Opt-in frontmatter-driven llms.txt and llms-full.txt artifacts. This is
 * deliberately a collection helper, not framework policy: the core Pracht
 * generator remains app-graph driven.
 */
export function llmsTxtArtifacts<TFrontmatter extends Record<string, unknown>, TCompiled>(
  options: LlmsTxtArtifactsOptions<TFrontmatter, TCompiled>,
): ContentArtifactGenerator<TFrontmatter, TCompiled> {
  assertOptionsObject(options, "llmsTxtArtifacts");
  if (typeof options.title !== "string" || !options.title.trim()) {
    throw new TypeError("llmsTxtArtifacts() requires a non-empty `title` string.");
  }
  if (options.link !== undefined && typeof options.link !== "function") {
    throw new TypeError(
      "llmsTxtArtifacts() `link` must be a function that maps a document to a root-relative URL, for example `(document) => `${document.path}.md``.",
    );
  }
  const origin = normalizeOrigin(options.origin);
  const sections = normalizeSections<TFrontmatter, TCompiled>(options.sections);
  const summaryPath = options.summaryPath ?? "/llms.txt";
  const fullPath = options.fullPath === undefined ? "/llms-full.txt" : options.fullPath;
  if (fullPath !== false && typeof fullPath !== "string") {
    throw new TypeError(
      "llmsTxtArtifacts() `fullPath` must be an artifact path string, or false to skip the full-text file.",
    );
  }
  assertDistinctArtifactPaths([
    ["summaryPath", summaryPath],
    ...(fullPath === false ? [] : [["fullPath", fullPath] as const]),
    ...sections.flatMap((section, index) =>
      section.fullPath === undefined
        ? []
        : [[`sections[${index}].fullPath`, section.fullPath] as const],
    ),
  ]);
  const titleField = options.titleField ?? "title";
  const descriptionField = options.descriptionField ?? "lead";
  const title = singleLineText(options.title);
  const description = options.description ? singleLineText(options.description) : undefined;

  return ({ collection, documents }) => {
    const entryFor = (document: ContentDocument<TFrontmatter, TCompiled>) => {
      const titleValue = stringField(document.frontmatter, titleField);
      const descriptionValue = stringField(document.frontmatter, descriptionField);
      return {
        document,
        title: singleLineText(titleValue ?? document.path),
        description: descriptionValue ? singleLineText(descriptionValue) : undefined,
        url: joinOrigin(origin, linkFor(document, options.link)),
        // The human page, cited in full-text files. Without an origin there is
        // no absolute URL to cite, so the line is left out.
        source: origin === undefined ? undefined : joinOrigin(origin, document.path),
      };
    };
    type Entry = ReturnType<typeof entryFor>;

    const header = [`# ${title}`];
    if (description) header.push("", `> ${description}`);

    const summary = [...header];
    if (options.details?.length) summary.push("", ...options.details);

    const optionalLines: string[] = [];
    const bundles: { label: string; path: string; entries: Entry[] }[] = [];
    const everything: Entry[] = [];
    const inlined = new Set<string>();

    for (const section of sections) {
      const matched = documents
        .filter((document) => matchesSection(document, section.match, collection.locales))
        .sort(section.sort ?? (() => 0))
        .map(entryFor);
      if (!matched.length) continue;
      const lines = matched.map(
        (entry) =>
          `- [${escapeMarkdownLinkLabel(entry.title)}](${escapeMarkdownLinkDestination(entry.url)})${entry.description ? `: ${entry.description}` : ""}`,
      );
      if (section.optional) optionalLines.push(...lines);
      else summary.push("", `## ${section.heading}`, "", ...lines);

      if (section.fullPath !== undefined) {
        bundles.push({
          label: section.heading,
          path: normalizeRoutePath(section.fullPath, "content artifact path"),
          entries: matched,
        });
      }
      for (const entry of matched) {
        const key = `${entry.document.locale ?? ""}\0${entry.document.id}`;
        if (inlined.has(key)) continue;
        inlined.add(key);
        everything.push(entry);
      }
    }

    const fullText = (heading: string | undefined, entries: readonly Entry[]) => {
      const lines = heading ? [`# ${title}: ${heading}`] : [`# ${title}`];
      if (description) lines.push("", `> ${description}`);
      lines.push("");
      for (const entry of entries) {
        lines.push("---", "", `# ${entry.title}`, "");
        if (entry.source) lines.push(`Source: ${encodeUnsafeUrlCharacters(entry.source)}`, "");
        if (entry.description) lines.push(`> ${entry.description}`, "");
        lines.push(entry.document.body.trim(), "");
      }
      return `${lines.join("\n")}\n`;
    };

    const companions: ContentArtifact[] = bundles.map((bundle) => ({
      path: bundle.path,
      source: fullText(bundle.label, bundle.entries),
      contentType: MARKDOWN,
    }));
    const full =
      fullPath === false
        ? undefined
        : {
            path: normalizeRoutePath(fullPath, "content artifact path"),
            source: fullText(undefined, everything),
            contentType: MARKDOWN,
          };

    // Section bundles repeat pages the summary already links, so they are
    // listed as skippable `## Optional` entries: a tool that expands every
    // required link into a context window should not read each page twice.
    if (companions.length) {
      const describe = (count: number, source: string, scope: string) =>
        `${count} ${count === 1 ? "page" : "pages"} ${scope} in one file, ${wordCount(source)} words`;
      for (const [index, bundle] of bundles.entries()) {
        optionalLines.push(
          `- [${escapeMarkdownLinkLabel(`${bundle.label} (full text)`)}](${escapeMarkdownLinkDestination(joinOrigin(origin, bundle.path))}): ${describe(bundle.entries.length, String(companions[index].source), `from ${bundle.label}`)}`,
        );
      }
      if (full) {
        optionalLines.push(
          `- [All pages (full text)](${escapeMarkdownLinkDestination(joinOrigin(origin, full.path))}): ${describe(everything.length, full.source, "from every section")}`,
        );
      }
    }
    if (optionalLines.length) summary.push("", "## Optional", "", ...optionalLines);

    return [
      { path: summaryPath, source: `${summary.join("\n")}\n`, contentType: MARKDOWN },
      ...(full ? [full] : []),
      ...companions,
    ];
  };
}

export type SitemapChangeFrequency =
  | "always"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "never";

export interface SitemapArtifactsOptions<
  TFrontmatter extends Record<string, unknown> = Record<string, unknown>,
  TCompiled = unknown,
> {
  /** Absolute http(s) site origin, optionally with a base path, prefixed to every document path. */
  origin: string;
  /** Artifact path of the sitemap. Defaults to `/sitemap.xml`. */
  path?: string;
  /**
   * Frontmatter field read as each URL's `lastmod`, as a date string or a
   * `Date`. Omitted from a URL whose field is absent or not a valid date.
   */
  lastModifiedField?: string;
  /** Written to every URL. */
  changeFrequency?: SitemapChangeFrequency;
  /** Written to every URL; a number from 0 to 1. */
  priority?: number;
  /** Return false to leave a document out. */
  filter?: (document: ContentDocument<TFrontmatter, TCompiled>) => boolean;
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

/**
 * Opt-in sitemap.xml artifact with one `<url>` per document. Documents of a
 * localized collection are grouped by `id`, and each URL lists every locale
 * variant as an `xhtml:link rel="alternate"`. Pair it with the core
 * `pracht({ sitemap })` option only when they emit different paths: both
 * writing `/sitemap.xml` fails the build.
 */
export function sitemapArtifacts<TFrontmatter extends Record<string, unknown>, TCompiled>(
  options: SitemapArtifactsOptions<TFrontmatter, TCompiled>,
): ContentArtifactGenerator<TFrontmatter, TCompiled> {
  assertOptionsObject(options, "sitemapArtifacts");
  if (options.origin === undefined || options.origin === "") {
    throw new TypeError(
      'sitemapArtifacts() requires an `origin`, for example `{ origin: "https://example.com" }`.',
    );
  }
  const origin = normalizeOrigin(options.origin, "sitemapArtifacts") as string;
  const path = options.path ?? "/sitemap.xml";
  if (typeof path !== "string") {
    throw new TypeError(
      'sitemapArtifacts() `path` must be an artifact path string such as "/sitemap.xml".',
    );
  }
  assertDistinctArtifactPaths([["path", path]], "sitemapArtifacts");
  if (
    options.lastModifiedField !== undefined &&
    (typeof options.lastModifiedField !== "string" || !options.lastModifiedField)
  ) {
    throw new TypeError("sitemapArtifacts() `lastModifiedField` must be a frontmatter field name.");
  }
  if (
    options.changeFrequency !== undefined &&
    !SITEMAP_CHANGE_FREQUENCIES.has(options.changeFrequency)
  ) {
    throw new TypeError(
      `sitemapArtifacts() \`changeFrequency\` must be one of ${[...SITEMAP_CHANGE_FREQUENCIES].join(", ")}, received ${JSON.stringify(options.changeFrequency)}.`,
    );
  }
  if (
    options.priority !== undefined &&
    (typeof options.priority !== "number" ||
      !Number.isFinite(options.priority) ||
      options.priority < 0 ||
      options.priority > 1)
  ) {
    throw new TypeError(
      `sitemapArtifacts() \`priority\` must be a number from 0 to 1, received ${JSON.stringify(options.priority)}.`,
    );
  }
  if (options.filter !== undefined && typeof options.filter !== "function") {
    throw new TypeError(
      "sitemapArtifacts() `filter` must be a function that returns false to leave a document out.",
    );
  }

  return ({ documents }) => {
    const included = options.filter
      ? documents.filter((document) => options.filter!(document))
      : documents;

    // Variants of one document share an `id` across locales. A document without
    // a locale is its own group, so a collection without `locales` never emits
    // alternates.
    const groups = new Map<string, ContentDocument<TFrontmatter, TCompiled>[]>();
    for (const document of included) {
      const key = document.locale === undefined ? `\0${document.path}` : document.id;
      const group = groups.get(key);
      if (group) group.push(document);
      else groups.set(key, [document]);
    }

    const entries: SitemapEntry[] = [];
    for (const group of groups.values()) {
      const alternates =
        group.length > 1 && group.every((document) => document.locale !== undefined)
          ? Object.fromEntries(
              [...group]
                .sort((a, b) => compareStrings(a.locale as string, b.locale as string))
                .map((document) => [document.locale as string, `${origin}${document.path}`]),
            )
          : undefined;
      for (const document of group) {
        const lastModified = options.lastModifiedField
          ? lastModifiedValue(document.frontmatter[options.lastModifiedField])
          : undefined;
        entries.push({
          url: `${origin}${document.path}`,
          ...(lastModified === undefined ? {} : { lastModified }),
          ...(options.changeFrequency === undefined
            ? {}
            : { changeFrequency: options.changeFrequency }),
          ...(options.priority === undefined ? {} : { priority: options.priority }),
          ...(alternates ? { alternates } : {}),
        });
      }
    }
    entries.sort((a, b) => compareStrings(a.url, b.url));

    return {
      path,
      source: serializeSitemap(entries),
      contentType: "application/xml; charset=utf-8",
    };
  };
}

interface SitemapEntry {
  url: string;
  lastModified?: string;
  changeFrequency?: string;
  priority?: number;
  alternates?: Record<string, string>;
}

/** Locale-independent ordering so output is byte-stable across machines. */
function compareStrings(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** A W3C date or date-time, or undefined when the value is not a valid date. */
function lastModifiedValue(value: unknown): string | undefined {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  }
  if (typeof value !== "string" || !value.trim()) return undefined;
  const trimmed = value.trim();
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : date.toISOString();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function serializeSitemap(entries: readonly SitemapEntry[]): string {
  const hasAlternates = entries.some((entry) => entry.alternates);
  const blocks = entries.map((entry) => {
    const lines = [`    <loc>${escapeXml(entry.url)}</loc>`];
    if (entry.lastModified) lines.push(`    <lastmod>${escapeXml(entry.lastModified)}</lastmod>`);
    if (entry.changeFrequency) lines.push(`    <changefreq>${entry.changeFrequency}</changefreq>`);
    if (entry.priority !== undefined) lines.push(`    <priority>${entry.priority}</priority>`);
    for (const [language, href] of Object.entries(entry.alternates ?? {})) {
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

function matchesSection<TFrontmatter extends Record<string, unknown>, TCompiled>(
  document: ContentDocument<TFrontmatter, TCompiled>,
  match: LlmsTxtSection<TFrontmatter, TCompiled>["match"],
  locales: ContentLocaleOptions | undefined,
): boolean {
  if (typeof match === "function") {
    return match(document);
  }
  // Match the locale-neutral route, not the published one. The default locale
  // strategy prefixes translations (`/fr/docs/guide`), so a section written as
  // the natural `match: "/docs"` would otherwise select the default locale and
  // silently drop every translation from an artifact that claims to index the
  // collection. Use a `match` function to index one locale deliberately.
  const path = localeNeutralPath(document.path, document.locale, locales);
  const prefix = match.endsWith("/") && match !== "/" ? match.slice(0, -1) : match;
  return prefix === "/" || path === prefix || path.startsWith(`${prefix}/`);
}

/** Inverse of the collection's generated locale route prefix. */
function localeNeutralPath(
  path: string,
  locale: string | undefined,
  locales: ContentLocaleOptions | undefined,
): string {
  if (!locale || !locales) return path;
  const strategy = locales.routePrefix ?? "non-default";
  if (strategy === "never") return path;
  if (strategy !== "always" && locale === locales.default) return path;
  const prefix = `/${locale}`;
  if (path === prefix) return "/";
  return path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path;
}

function normalizeOrigin(origin: unknown, helper = "llmsTxtArtifacts"): string | undefined {
  // `process.env.SITE_URL ?? ""` is a common way to make the origin optional.
  if (origin === undefined || origin === "") return undefined;
  let url: URL | undefined;
  try {
    url = typeof origin === "string" ? new URL(origin) : undefined;
  } catch {
    url = undefined;
  }
  if (
    !url ||
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new TypeError(
      `${helper}() \`origin\` must be an absolute http(s) URL without a query or fragment, for example "https://example.com", received ${JSON.stringify(origin)}.`,
    );
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

function normalizeSections<TFrontmatter extends Record<string, unknown>, TCompiled>(
  sections: unknown,
): readonly LlmsTxtSection<TFrontmatter, TCompiled>[] {
  if (sections === undefined) return [{ heading: "Pages", match: () => true }];
  if (!Array.isArray(sections)) {
    throw new TypeError("llmsTxtArtifacts() `sections` must be an array of section objects.");
  }
  return sections.map((section: unknown, index): LlmsTxtSection<TFrontmatter, TCompiled> => {
    const label = `llmsTxtArtifacts() \`sections[${index}]\``;
    if (!section || typeof section !== "object" || Array.isArray(section)) {
      throw new TypeError(`${label} must be an object with \`heading\` and \`match\`.`);
    }
    const { heading, match, optional, fullPath, sort } = section as Record<string, unknown>;
    if (typeof heading !== "string" || !heading.trim() || /[\r\n]/.test(heading)) {
      throw new TypeError(`${label}.heading must be a non-empty single-line string.`);
    }
    // The spec gives `## Optional` a meaning, and the helper already emits one
    // trailing Optional section; a second heading of that name is dropped by
    // parsers.
    if (heading.trim().toLowerCase() === "optional" && optional !== true) {
      throw new TypeError(
        `${label}.heading "Optional" is reserved for skippable entries; set \`optional: true\` or choose another heading.`,
      );
    }
    if (typeof match !== "function" && (typeof match !== "string" || !match.startsWith("/"))) {
      throw new TypeError(
        `${label}.match must be a route prefix starting with "/" or a function that selects documents.`,
      );
    }
    if (optional !== undefined && typeof optional !== "boolean") {
      throw new TypeError(`${label}.optional must be a boolean.`);
    }
    if (fullPath !== undefined && typeof fullPath !== "string") {
      throw new TypeError(
        `${label}.fullPath must be an artifact path string such as "/llms-guides.txt".`,
      );
    }
    if (sort !== undefined && typeof sort !== "function") {
      throw new TypeError(`${label}.sort must be a comparator function \`(a, b) => number\`.`);
    }
    return {
      heading: heading.trim(),
      match: match as LlmsTxtSection<TFrontmatter, TCompiled>["match"],
      ...(optional === undefined ? {} : { optional }),
      ...(fullPath === undefined ? {} : { fullPath }),
      ...(sort === undefined
        ? {}
        : { sort: sort as LlmsTxtSection<TFrontmatter, TCompiled>["sort"] }),
    };
  });
}

/**
 * Every file this helper emits must have its own path. The collection would
 * reject a duplicate anyway, but only once the generator runs, naming neither
 * option involved.
 */
function assertDistinctArtifactPaths(
  paths: readonly (readonly [string, string])[],
  helper = "llmsTxtArtifacts",
): void {
  const seen: { option: string; key: string }[] = [];
  for (const [option, path] of paths) {
    try {
      artifactFileName(path);
    } catch (error) {
      throw new TypeError(
        `${helper}() \`${option}\` is not a valid artifact path: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    // Case-folded, like the build's own preflight: case-insensitive
    // filesystems would write both files to one name.
    const key = normalizeRoutePath(path, "content artifact path").toLowerCase();
    for (const other of seen) {
      if (other.key === key) {
        throw new TypeError(
          `${helper}() \`${other.option}\` and \`${option}\` both emit ${JSON.stringify(path)}; give each file its own path.`,
        );
      }
      if (key.startsWith(`${other.key}/`) || other.key.startsWith(`${key}/`)) {
        throw new TypeError(
          `${helper}() \`${other.option}\` and \`${option}\` would need ${JSON.stringify(path)} to be both a file and a directory.`,
        );
      }
    }
    seen.push({ option, key });
  }
}

function linkFor<TFrontmatter extends Record<string, unknown>, TCompiled>(
  document: ContentDocument<TFrontmatter, TCompiled>,
  link: LlmsTxtArtifactsOptions<TFrontmatter, TCompiled>["link"],
): string {
  if (!link) return document.path;
  const value: unknown = link(document);
  // `/\host` is a protocol-relative URL to browsers, as `//host` is.
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\p{Cc}]/u.test(value)
  ) {
    throw new TypeError(
      `llmsTxtArtifacts() \`link\` must return a root-relative URL starting with "/", without backslashes or control characters; received ${JSON.stringify(value)} for document ${JSON.stringify(document.path)}.`,
    );
  }
  return value;
}

/** Whitespace-separated tokens containing a letter or digit, so Markdown syntax is not counted. */
function wordCount(source: string): number {
  return source.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

function assertOptionsObject(options: unknown, helper: string): void {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError(`${helper}() expects an options object.`);
  }
}

function stringField(frontmatter: Record<string, unknown>, field: string): string | undefined {
  const value = frontmatter[field];
  return typeof value === "string" && value ? value : undefined;
}

function singleLineText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function escapeMarkdownLinkLabel(value: string): string {
  return value.replace(/([\\[\]])/g, "\\$1");
}

/**
 * A space, control character, or angle bracket would end or corrupt a Markdown
 * link destination or a bare URL; percent-encoding them keeps the same URL.
 */
function encodeUnsafeUrlCharacters(value: string): string {
  return value.replace(/[\s\p{Cc}<>]/gu, (character) => encodeURIComponent(character));
}

function escapeMarkdownLinkDestination(value: string): string {
  return encodeUnsafeUrlCharacters(value).replace(/([\\()])/g, "\\$1");
}

/** `origin` is already normalized without a trailing slash. */
function joinOrigin(origin: string | undefined, path: string): string {
  return `${origin ?? ""}${path}`;
}

/** Type-only convenience for authoring custom route functions. */
export type ContentRoute = (context: ContentPathContext) => string | false;
