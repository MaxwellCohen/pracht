import { afterEach, describe, expect, it, vi } from "vitest";

import { defineApp, resolveApp, route, timeRevalidate } from "../src/app.ts";
import { buildSitemapXml, serializeSitemapXml } from "../src/sitemap-xml.ts";
import type { ModuleRegistry } from "../src/types.ts";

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
        getStaticPaths: () => [{ slug: "hello-world" }, { slug: "a&b" }],
      }),
      "/src/routes/user.tsx": async () => ({}),
      "/src/routes/dashboard.tsx": async () => ({}),
      "/src/routes/tab.tsx": async () => ({ getStaticPaths: () => [{ tab: "billing" }] }),
    },
  };
}

describe("buildSitemapXml", () => {
  it("lists every concrete page path, sorted, with absolute URLs", async () => {
    const xml = await buildSitemapXml({
      app: createApp(),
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
        ],
      }),
    );
    const xml = await buildSitemapXml({
      app,
      origin: "https://example.com",
      exclude: ["/admin/**"],
    });
    expect(xml).toContain("<loc>https://example.com/</loc>");
    expect(xml).not.toContain("admin");
    expect(xml).not.toContain("pracht");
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
      app: createApp(),
      registry,
      origin: "https://example.com",
      exclude: ["/blog/post-1", "/dashboard/**"],
    });
    expect(xml.match(/<url>/g)).toHaveLength(2 + 119);
    expect(xml).not.toContain("/blog/post-1<");
    expect(xml).not.toContain("billing");
  });

  it("writes uniform changefreq and priority", async () => {
    const xml = await buildSitemapXml({
      app: resolveApp(defineApp({ routes: [route("/", "./routes/home.tsx", { render: "ssg" })] })),
      origin: "https://example.com",
      changeFrequency: "weekly",
      priority: 0.5,
    });
    expect(xml).toContain("<changefreq>weekly</changefreq>");
    expect(xml).toContain("<priority>0.5</priority>");
  });

  it("serves URLs under the deploy base", async () => {
    vi.stubEnv("BASE_URL", "/my-project/");
    vi.resetModules();
    const { buildSitemapXml: build } = await import("../src/sitemap-xml.ts");
    const xml = await build({
      app: createApp(),
      registry: createRegistry(),
      origin: "https://example.com",
    });
    expect(xml).toContain("<loc>https://example.com/my-project/about</loc>");
  });

  it("rejects invalid options", async () => {
    const app = createApp();
    await expect(buildSitemapXml({ app, origin: "/relative" })).rejects.toThrow(
      /Invalid sitemap origin/,
    );
    await expect(
      buildSitemapXml({ app, origin: "https://example.com", priority: 2 }),
    ).rejects.toThrow(/priority/);
    await expect(
      buildSitemapXml({
        app,
        origin: "https://example.com",
        changeFrequency: "sometimes" as never,
      }),
    ).rejects.toThrow(/changeFrequency/);
    await expect(
      buildSitemapXml({ app, origin: "https://example.com", exclude: ["/a/**/b"] }),
    ).rejects.toThrow(/Invalid sitemap\.exclude pattern/);
  });
});

describe("serializeSitemapXml", () => {
  it("escapes XML and adds the xhtml namespace only for alternates", () => {
    const plain = serializeSitemapXml([{ url: "https://example.com/?a=1&b=<2>" }]);
    expect(plain).toContain("<loc>https://example.com/?a=1&amp;b=&lt;2&gt;</loc>");
    expect(plain).not.toContain("xmlns:xhtml");

    const localized = serializeSitemapXml([
      {
        url: "https://example.com/guide",
        lastModified: "2026-01-02",
        alternates: { en: "https://example.com/guide", fr: "https://example.com/fr/guide" },
      },
    ]);
    expect(localized).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(localized).toContain("<lastmod>2026-01-02</lastmod>");
    expect(localized).toContain(
      '<xhtml:link rel="alternate" hreflang="fr" href="https://example.com/fr/guide" />',
    );
  });

  it("renders an empty urlset and rejects relative URLs", () => {
    expect(serializeSitemapXml([])).toBe(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset ${NS}>\n</urlset>\n`,
    );
    expect(() => serializeSitemapXml([{ url: "/about" }])).toThrow(/absolute http\(s\) URL/);
  });
});
