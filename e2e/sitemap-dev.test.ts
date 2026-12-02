import { expect, test, type APIRequestContext } from "@playwright/test";

// Runs against the pages-router example dev server, which enables
// `sitemap()` from @pracht/sitemap/vite with `maxUrlsPerFile: 5`, so the
// sitemap is split (see examples/pages-router/vite.config.ts).

const locsOf = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);

/** Every page URL, read through the index the way a crawler does. */
async function readPageLocs(request: APIRequestContext): Promise<string[]> {
  const index = await request.get("/sitemap.xml");
  expect(index.status()).toBe(200);
  const fileUrls = locsOf(await index.text());
  expect(fileUrls.length).toBeGreaterThan(1);
  const pages: string[] = [];
  for (const [position, fileUrl] of fileUrls.entries()) {
    expect(fileUrl).toBe(`https://example.com/sitemap-${position + 1}.xml`);
    const chunk = await request.get(new URL(fileUrl).pathname);
    expect(chunk.status()).toBe(200);
    expect(chunk.headers()["content-type"]).toContain("application/xml");
    const urls = locsOf(await chunk.text());
    expect(urls.length).toBeLessThanOrEqual(5);
    pages.push(...urls);
  }
  return pages;
}

test("GET /sitemap.xml is an index of consecutive, sorted chunks", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/xml");
  expect(response.headers()["cache-control"]).toBe("no-store");

  const body = await response.text();
  expect(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex')).toBe(true);

  const locs = await readPageLocs(request);
  expect(locs).toContain("https://example.com/");
  expect(locs).toContain("https://example.com/blog/hello-world");
  expect(locs.join("\n")).not.toContain("/blog/:slug");
  expect(locs.join("\n")).not.toContain("/api/");
  expect(locs).toEqual([...locs].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)));
});

test("paths from the include module are listed", async ({ request }) => {
  expect(await readPageLocs(request)).toContain("https://example.com/extra/from-module");
});

test("a chunk number that does not exist falls through to the app", async ({ request }) => {
  expect((await request.get("/sitemap-999.xml")).status()).toBe(404);
});

test("the sitemap endpoints allow only safe read methods", async ({ request }) => {
  for (const path of ["/sitemap.xml", "/sitemap-1.xml"]) {
    const head = await request.head(path);
    expect(head.status()).toBe(200);
    expect(await head.body()).toEqual(Buffer.from([]));

    const post = await request.post(path);
    expect(post.status()).toBe(405);
    expect(post.headers().allow).toBe("GET, HEAD");
  }
});
