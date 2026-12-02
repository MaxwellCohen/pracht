import { expect, test } from "@playwright/test";

// Runs against the pages-router example dev server, which enables
// `sitemap()` from @pracht/sitemap/vite (see examples/pages-router/vite.config.ts).

test("GET /sitemap.xml lists every concrete page in stable order", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/xml");
  expect(response.headers()["cache-control"]).toBe("no-store");

  const body = await response.text();
  expect(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset')).toBe(true);
  expect(body).toContain("<loc>https://example.com/</loc>");
  expect(body).toContain("<loc>https://example.com/blog/hello-world</loc>");
  expect(body).not.toContain("/blog/:slug");
  expect(body).not.toContain("/api/");

  const locs = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(locs.length).toBeGreaterThan(3);
  expect(locs).toEqual([...locs].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)));
});

test("paths from the include module are listed", async ({ request }) => {
  const body = await (await request.get("/sitemap.xml")).text();
  expect(body).toContain("<loc>https://example.com/extra/from-module</loc>");
});

test("the sitemap endpoint allows only safe read methods", async ({ request }) => {
  const head = await request.head("/sitemap.xml");
  expect(head.status()).toBe(200);
  expect(await head.body()).toEqual(Buffer.from([]));

  const post = await request.post("/sitemap.xml");
  expect(post.status()).toBe(405);
  expect(post.headers().allow).toBe("GET, HEAD");
});
