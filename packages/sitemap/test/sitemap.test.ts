import { defineApp, resolveApp, route, timeRevalidate } from "@pracht/core";
import type { ModuleRegistry } from "@pracht/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildSitemapFiles, buildSitemapXml, serializeSitemapXml } from "../src/index.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

const NS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

function createApp() {
  return resolveApp(
    defineApp({
      routes: [
        route("/", "./routes/home.tsx", { render: "ssg" }),
        route("/about", "./routes/about.tsx", { render: "ssr" }),
        route("/blog/:slug", "./routes/blog.tsx", { render: "ssg" }),
        route("/users/:id", "./routes/user.tsx", { render: "ssr" }),
        route("/dashboard", "./routes/dashboard.tsx", { render: "spa" }),
        route("/dashboard/:tab", "./routes/tab.tsx", {
          render: "isg",
          revalidate: timeRevalidate(60),
        }),
      ],
    }),
  );
}

function createRegistry(): ModuleRegistry {
  return {
    routeModules: {
      "/src/routes/home.tsx": async () => ({}),
      "/src/routes/about.tsx": async () => ({}),
      "/src/routes/blog.tsx": async () => ({
        // Deliberately unsorted to prove output ordering is stable.
        getStaticPaths: () => [{ slug: "hello-world" }, { slug: "a&b" }, { slug: "hello-world" }],
      }),
      "/src/routes/user.tsx": async () => ({}),
      "/src/routes/dashboard.tsx": async () => ({}),
      "/src/routes/tab.tsx": async () => ({ getStaticPaths: () => [{ tab: "billing" }] }),
    },
  };
}

describe("buildSitemapXml", () => {
  it("lists every concrete page path, sorted and deduped, with absolute URLs", async () => {
    const xml = await buildSitemapXml({
      routes: createApp().routes,
      registry: createRegistry(),
      origin: "https://example.com/",
    });

    expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<urlset ${NS}>
  <url>
    <loc>https://example.com/</loc>
  </url>
  <url>
    <loc>https://example.com/about</loc>
  </url>
  <url>
    <loc>https://example.com/blog/a%26b</loc>
  </url>
  <url>
    <loc>https://example.com/blog/hello-world</loc>
  </url>
  <url>
    <loc>https://example.com/dashboard</loc>
  </url>
  <url>
    <loc>https://example.com/dashboard/billing</loc>
  </url>
</urlset>
`);
  });

  it("skips exclusions and reserved framework paths", async () => {
    const app = resolveApp(
      defineApp({
        routes: [
          route("/", "./routes/home.tsx", { render: "ssg" }),
          route("/__pracht/secret", "./routes/secret.tsx", { render: "ssr" }),
          route("/admin/users", "./routes/users.tsx", { render: "ssr" }),
          route("/docs/:slug", "./routes/doc.tsx", { render: "ssg" }),
        ],
      }),
    );
    const xml = await buildSitemapXml({
      routes: app.routes,
      registry: {
        routeModules: {
          "/src/routes/doc.tsx": async () => ({
            getStaticPaths: () => [{ slug: "a" }, { slug: "_pracht" }],
          }),
        },
      },
      origin: "https://example.com",
      exclude: ["/admin/**", "/docs/a"],
    });
    expect(xml).toContain("<loc>https://example.com/</loc>");
    expect(xml).not.toContain("admin");
    expect(xml).not.toContain("pracht");
    expect(xml).not.toContain("/docs");
  });

  it("applies exclude to prerendered instances and has no instance cap", async () => {
    const registry: ModuleRegistry = {
      routeModules: {
        ...createRegistry().routeModules,
        "/src/routes/blog.tsx": async () => ({
          getStaticPaths: () => Array.from({ length: 120 }, (_, i) => ({ slug: `post-${i}` })),
        }),
      },
    };
    const xml = await buildSitemapXml({
      routes: createApp().routes,
      registry,
      origin: "https://example.com",
      exclude: ["/blog/post-1", "/dashboard/*"],
    });
    expect(xml.match(/<url>/g)).toHaveLength(3 + 119);
    expect(xml).not.toContain("/blog/post-1<");
    expect(xml).not.toContain("billing");
  });

  it("skips dynamic routes whose getStaticPaths is missing or throws", async () => {
    const xml = await buildSitemapXml({
      routes: createApp().routes,
      registry: {
        routeModules: {
          ...createRegistry().routeModules,
          "/src/routes/blog.tsx": async () => ({
            getStaticPaths: () => {
              throw new Error("boom");
            },
          }),
          "/src/routes/tab.tsx": async () => ({}),
        },
      },
      origin: "https://example.com",
    });
    expect(xml.match(/<url>/g)).toHaveLength(3);
  });

  it("serves URLs under the deploy base", async () => {
    vi.stubEnv("BASE_URL", "/my-project/");
    vi.resetModules();
    const { buildSitemapXml: build } = await import("../src/index.ts");
    const xml = await build({
      routes: createApp().routes,
      registry: createRegistry(),
      origin: "https://example.com",
    });
    expect(xml).toContain("<loc>https://example.com/my-project/about</loc>");
    expect(xml).toContain("<loc>https://example.com/my-project/</loc>");
  });

  it("rejects invalid options", async () => {
    const routes = createApp().routes;
    await expect(buildSitemapXml({ routes, origin: "/relative" })).rejects.toThrow(
      /Invalid sitemap origin/,
    );
    await expect(
      buildSitemapXml({ routes, origin: "https://example.com", exclude: ["/a/**/b"] }),
    ).rejects.toThrow(/Invalid sitemap\(\) exclude pattern/);
  });
});

describe("include", () => {
  const base = () => ({
    routes: createApp().routes,
    registry: createRegistry(),
    origin: "https://example.com",
  });
  const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

  it("merges literal paths, deduped and sorted with the graph", async () => {
    const xml = await buildSitemapXml({
      ...base(),
      include: ["/users/42", "/about", "/__pracht/extra"],
    });
    expect(locs(xml)).toEqual([
      "https://example.com/",
      "https://example.com/__pracht/extra",
      "https://example.com/about",
      "https://example.com/blog/a%26b",
      "https://example.com/blog/hello-world",
      "https://example.com/dashboard",
      "https://example.com/dashboard/billing",
      "https://example.com/users/42",
    ]);
  });

  it("applies exclude to included paths", async () => {
    const xml = await buildSitemapXml({
      ...base(),
      include: ["/users/42", "/users/43"],
      exclude: ["/users/43"],
    });
    expect(xml).toContain("/users/42<");
    expect(xml).not.toContain("/users/43");
  });

  it("reads a module default export, array or function", async () => {
    const fromArray = await buildSitemapXml({
      ...base(),
      includeModule: { module: { default: ["/a"] }, path: "/src/p.ts" },
    });
    expect(fromArray).toContain("https://example.com/a<");
    const fromFunction = await buildSitemapXml({
      ...base(),
      include: ["/b"],
      includeModule: { module: { default: async () => ["/a"] }, path: "/src/p.ts" },
    });
    expect(fromFunction).toContain("https://example.com/a<");
    expect(fromFunction).toContain("https://example.com/b<");
  });

  it("names the bad value and module in errors", async () => {
    await expect(buildSitemapXml({ ...base(), include: ["no-slash"] })).rejects.toThrow(
      /Invalid sitemap include path "no-slash"/,
    );
    for (const bad of ["https://x.com/a", "/a?b=1", "/a#b", 5]) {
      await expect(
        buildSitemapXml({
          ...base(),
          includeModule: { module: { default: [bad] }, path: "/src/p.ts" },
        }),
      ).rejects.toThrow(/Invalid sitemap include path .* in the include module "\/src\/p\.ts"/);
    }
    await expect(
      buildSitemapXml({ ...base(), includeModule: { module: {}, path: "/src/p.ts" } }),
    ).rejects.toThrow(/"\/src\/p\.ts" has no default export/);
    await expect(
      buildSitemapXml({
        ...base(),
        includeModule: { module: { default: () => "/a" }, path: "/src/p.ts" },
      }),
    ).rejects.toThrow(/must be an array of paths/);
  });
});

describe("splitting", () => {
  const routes = () =>
    resolveApp(
      defineApp({
        routes: [route("/post/:n", "./routes/post.tsx", { render: "ssg" })],
      }),
    ).routes;
  const registry = (count: number): ModuleRegistry => ({
    routeModules: {
      "/src/routes/post.tsx": async () => ({
        getStaticPaths: () => Array.from({ length: count }, (_, i) => ({ n: String(i + 10) })),
      }),
    },
  });
  const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const options = (count: number, maxUrlsPerFile: number) => ({
    routes: routes(),
    registry: registry(count),
    origin: "https://example.com",
    maxUrlsPerFile,
  });

  it("stays a single urlset at exactly the limit", async () => {
    const files = await buildSitemapFiles(options(5, 5));
    expect(files.map((file) => file.fileName)).toEqual(["sitemap.xml"]);
    expect(files[0].content).toContain("<urlset");
  });

  it("splits above the limit into an index and consecutive chunks", async () => {
    const files = await buildSitemapFiles(options(6, 5));
    expect(files.map((file) => file.fileName)).toEqual([
      "sitemap.xml",
      "sitemap-1.xml",
      "sitemap-2.xml",
    ]);
    expect(files[0].content).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex ${NS}>
  <sitemap>
    <loc>https://example.com/sitemap-1.xml</loc>
  </sitemap>
  <sitemap>
    <loc>https://example.com/sitemap-2.xml</loc>
  </sitemap>
</sitemapindex>
`);
    expect(locs(files[1].content)).toEqual(
      [10, 11, 12, 13, 14].map((n) => `https://example.com/post/${n}`),
    );
    expect(locs(files[2].content)).toEqual(["https://example.com/post/15"]);
    expect(await buildSitemapXml(options(6, 5))).toBe(files[0].content);
  });

  it("puts the Vite base on index locs but applies no trailing slash", async () => {
    vi.stubEnv("BASE_URL", "/my-project/");
    vi.resetModules();
    const { buildSitemapFiles: build } = await import("../src/index.ts");
    const files = await build(options(2, 1));
    expect(locs(files[0].content)).toEqual([
      "https://example.com/my-project/sitemap-1.xml",
      "https://example.com/my-project/sitemap-2.xml",
    ]);
  });

  it("rejects an invalid maxUrlsPerFile", async () => {
    for (const bad of [0, 1.5, 50_001, "10", Number.NaN]) {
      await expect(buildSitemapFiles(options(1, bad as never))).rejects.toThrow(
        /Invalid sitemap maxUrlsPerFile/,
      );
    }
  });
});

describe("serializeSitemapXml", () => {
  it("escapes XML in <loc>", () => {
    expect(serializeSitemapXml(["https://example.com/?a=1&b=<2>"])).toContain(
      "<loc>https://example.com/?a=1&amp;b=&lt;2&gt;</loc>",
    );
  });

  it("renders an empty urlset", () => {
    expect(serializeSitemapXml([])).toBe(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset ${NS}>\n</urlset>\n`,
    );
  });
});
