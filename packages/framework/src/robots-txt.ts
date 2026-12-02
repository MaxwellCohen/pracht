/**
 * robots.txt generation (https://www.rfc-editor.org/rfc/rfc9309) for the vite
 * plugin's `robots` option.
 *
 * `pracht build` writes the result to `dist/client/robots.txt` and the dev SSR
 * middleware serves it live at `/robots.txt`. Output is deterministic: groups
 * keep the order they were given, and directives inside a group are emitted as
 * User-Agent, Allow, Disallow, Crawl-delay.
 */

export interface RobotsRule {
  /** Crawlers the group applies to. Defaults to `"*"`. */
  userAgent?: string | string[];
  allow?: string | string[];
  disallow?: string | string[];
  /** Seconds between requests; not honoured by every crawler. */
  crawlDelay?: number;
}

export interface BuildRobotsTxtOptions {
  /** Defaults to one group that allows every crawler everything. */
  rules?: RobotsRule | RobotsRule[];
  /** Absolute sitemap URL(s), emitted as `Sitemap:` lines. */
  sitemap?: string | string[];
  /** Preferred host, emitted as a `Host:` line. */
  host?: string;
}

const DEFAULT_RULES: RobotsRule[] = [{ userAgent: "*", allow: "/" }];

function toList(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function line(name: string, value: unknown): string {
  if (typeof value !== "string" || value === "") {
    throw new Error(
      `Invalid robots.txt ${name} value ${JSON.stringify(value)}: expected a non-empty string.`,
    );
  }
  if (/[\r\n]/.test(value)) {
    throw new Error(
      `Invalid robots.txt ${name} value ${JSON.stringify(value)}: values cannot contain line breaks.`,
    );
  }
  return `${name}: ${value}`;
}

export function isAbsoluteHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const protocol = new URL(value).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export function buildRobotsTxt(options: BuildRobotsTxtOptions = {}): string {
  const rules = options.rules === undefined ? DEFAULT_RULES : toRuleList(options.rules);

  const groups: string[] = [];
  for (const rule of rules) {
    if (!rule || typeof rule !== "object") {
      throw new Error(
        `Invalid robots.txt rule ${JSON.stringify(rule)}: expected an object such as { userAgent: "*", disallow: "/admin" }.`,
      );
    }
    if (
      rule.crawlDelay !== undefined &&
      (typeof rule.crawlDelay !== "number" ||
        !Number.isFinite(rule.crawlDelay) ||
        rule.crawlDelay < 0)
    ) {
      throw new Error(
        `Invalid robots.txt crawlDelay ${JSON.stringify(rule.crawlDelay)}: expected a non-negative number.`,
      );
    }
    const lines: string[] = [];
    for (const agent of toList(rule.userAgent ?? "*")) lines.push(line("User-Agent", agent));
    for (const path of toList(rule.allow)) lines.push(line("Allow", path));
    for (const path of toList(rule.disallow)) lines.push(line("Disallow", path));
    if (rule.crawlDelay !== undefined) lines.push(`Crawl-delay: ${rule.crawlDelay}`);
    groups.push(lines.join("\n"));
  }

  const trailer: string[] = [];
  if (options.host !== undefined) trailer.push(line("Host", options.host));
  for (const sitemap of toList(options.sitemap)) {
    if (!isAbsoluteHttpUrl(sitemap)) {
      throw new Error(
        `Invalid robots.txt sitemap ${JSON.stringify(sitemap)}: expected an absolute http(s) URL such as "https://example.com/sitemap.xml".`,
      );
    }
    trailer.push(line("Sitemap", sitemap));
  }
  if (trailer.length > 0) groups.push(trailer.join("\n"));

  return `${groups.join("\n\n")}\n`;
}

function toRuleList(rules: RobotsRule | RobotsRule[]): RobotsRule[] {
  return Array.isArray(rules) ? rules : [rules];
}
