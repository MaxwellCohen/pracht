import { describe, expect, it } from "vitest";

import { resolvePrachtSitemapOptions, sitemap } from "../src/vite.ts";

function hookHandler<T extends (...args: any[]) => any>(hook: T | { handler: T } | undefined): T {
  if (!hook) throw new Error("Expected Vite hook");
  return typeof hook === "function" ? hook : hook.handler;
}

describe("sitemap options", () => {
  it("normalizes the origin and defaults exclude", () => {
    expect(resolvePrachtSitemapOptions({ origin: "https://example.com/" })).toEqual({
      exclude: [],
      include: [],
      includeModule: null,
      maxUrlsPerFile: 50_000,
      origin: "https://example.com",
    });
  });

  it("rejects an invalid origin when the plugin is created", () => {
    for (const origin of ["", "/about", "example.com", "ftp://example.com", "https://a.com/?q=1"]) {
      expect(() => sitemap({ origin })).toThrow(/Invalid sitemap origin/);
    }
    expect(() => sitemap({} as never)).toThrow(/Invalid sitemap origin/);
  });

  it("rejects invalid exclude patterns when the plugin is created", () => {
    const origin = "https://example.com";
    expect(() => sitemap({ origin, exclude: ["/a/**/b"] })).toThrow(/final segment/);
    expect(() => sitemap({ origin, exclude: ["admin"] })).toThrow(/must start with "\/"/);
    expect(() => sitemap({ origin, exclude: [""] })).toThrow(/empty string/);
    expect(() => sitemap({ origin, exclude: "/admin" as never })).toThrow(/array/);
  });
});

describe("sitemap maxUrlsPerFile option", () => {
  it("is validated when the plugin is created", () => {
    const origin = "https://example.com";
    expect(resolvePrachtSitemapOptions({ origin, maxUrlsPerFile: 10 }).maxUrlsPerFile).toBe(10);
    for (const bad of [0, -1, 2.5, 50_001, "5"]) {
      expect(() => sitemap({ origin, maxUrlsPerFile: bad as never })).toThrow(
        /Invalid sitemap maxUrlsPerFile/,
      );
    }
  });
});

describe("sitemap include option", () => {
  const origin = "https://example.com";

  it("accepts literal paths or a module path", () => {
    expect(resolvePrachtSitemapOptions({ origin, include: ["/a"] })).toMatchObject({
      include: ["/a"],
      includeModule: null,
    });
    expect(resolvePrachtSitemapOptions({ origin, include: "/src/sitemap-paths.ts" })).toMatchObject(
      { include: [], includeModule: "/src/sitemap-paths.ts" },
    );
  });

  it("rejects functions, bad paths, and bad module paths at creation", () => {
    expect(() => sitemap({ origin, include: (() => ["/a"]) as never })).toThrow(/functions cannot/);
    expect(() => sitemap({ origin, include: 5 as never })).toThrow(/array of paths or a module/);
    expect(() => sitemap({ origin, include: ["a"] })).toThrow(/Invalid sitemap include path "a"/);
    expect(() => sitemap({ origin, include: ["/a?x=1"] })).toThrow(/Invalid sitemap include/);
    expect(() => sitemap({ origin, include: "src/p.ts" })).toThrow(
      /Invalid sitemap include module/,
    );
  });

  it("imports the module into the server module", async () => {
    const plugin = sitemap({ origin, include: "/src/sitemap-paths.ts" });
    const result = await hookHandler(plugin.transform).call(
      {} as never,
      "const resolvedApp = {}; const registry = {};",
      "\0virtual:pracht/server",
    );
    const code = typeof result === "string" ? result : result?.code;
    expect(code).toContain(
      'import * as __prachtSitemapIncludeModule from "/src/sitemap-paths.ts";',
    );
    expect(code).toContain("includeModule: { module: __prachtSitemapIncludeModule");
  });
});

describe("sitemap Vite integration", () => {
  it("augments only the Pracht server modules with an artifact generator", async () => {
    const plugin = sitemap({ origin: "https://example.com", exclude: ["/admin/**"] });
    const transform = hookHandler(plugin.transform);
    const source = "const resolvedApp = {}; const registry = {};";

    const result = await transform.call({} as never, source, "\0virtual:pracht/server");
    const code = typeof result === "string" ? result : result?.code;
    expect(code).toContain('from "@pracht/sitemap"');
    expect(code).toContain("export async function generatePrachtSitemapArtifacts()");
    expect(code).toContain('"origin":"https://example.com"');
    expect(code).toContain('"exclude":["/admin/**"]');
    const devResult = await transform.call({} as never, source, "\0virtual:pracht/dev-metadata");
    const devCode = typeof devResult === "string" ? devResult : devResult?.code;
    expect(devCode).toContain("generatePrachtSitemapArtifacts");
    expect(await transform.call({} as never, source, "/src/app.ts")).toBeNull();
  });
});
