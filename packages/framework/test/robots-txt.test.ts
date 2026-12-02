import { describe, expect, it } from "vitest";

import { buildRobotsTxt } from "../src/robots-txt.ts";

describe("buildRobotsTxt", () => {
  it("allows every crawler everything when no rules are given", () => {
    expect(buildRobotsTxt()).toBe("User-Agent: *\nAllow: /\n");
    expect(buildRobotsTxt({})).toBe("User-Agent: *\nAllow: /\n");
  });

  it("renders groups in order, then Host and Sitemap lines", () => {
    expect(
      buildRobotsTxt({
        rules: [
          { userAgent: ["Googlebot", "Bingbot"], allow: "/", disallow: ["/admin", "/private"] },
          { userAgent: "BadBot", disallow: "/", crawlDelay: 10 },
          { disallow: "/tmp" },
        ],
        host: "example.com",
        sitemap: ["https://example.com/sitemap.xml", "https://example.com/news.xml"],
      }),
    ).toBe(`User-Agent: Googlebot
User-Agent: Bingbot
Allow: /
Disallow: /admin
Disallow: /private

User-Agent: BadBot
Disallow: /
Crawl-delay: 10

User-Agent: *
Disallow: /tmp

Host: example.com
Sitemap: https://example.com/sitemap.xml
Sitemap: https://example.com/news.xml
`);
  });

  it("accepts a single rule object", () => {
    expect(buildRobotsTxt({ rules: { userAgent: "*", disallow: "/" } })).toBe(
      "User-Agent: *\nDisallow: /\n",
    );
  });

  it("rejects values that could inject directives", () => {
    expect(() => buildRobotsTxt({ rules: { disallow: "/a\nAllow: /" } })).toThrow(
      /cannot contain line breaks/,
    );
    expect(() => buildRobotsTxt({ rules: { userAgent: "bot\r\nDisallow:" } })).toThrow(
      /cannot contain line breaks/,
    );
    expect(() => buildRobotsTxt({ host: "example.com\nSitemap: x" })).toThrow(
      /cannot contain line breaks/,
    );
  });

  it("rejects a negative or non-numeric crawlDelay", () => {
    expect(() => buildRobotsTxt({ rules: { crawlDelay: -1 } })).toThrow(/non-negative number/);
    expect(() => buildRobotsTxt({ rules: { crawlDelay: "5" as unknown as number } })).toThrow(
      /non-negative number/,
    );
  });

  it("rejects sitemap URLs that are not absolute http(s)", () => {
    expect(() => buildRobotsTxt({ sitemap: "/sitemap.xml" })).toThrow(/absolute http\(s\) URL/);
    expect(() => buildRobotsTxt({ sitemap: "ftp://example.com/s.xml" })).toThrow(
      /absolute http\(s\) URL/,
    );
  });
});
