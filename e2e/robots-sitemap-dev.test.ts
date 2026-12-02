import { expect, test } from "@playwright/test";

// Runs against the pages-router example dev server, which enables the vite
// plugin's `robots` and `sitemap` options (see examples/pages-router/vite.config.ts).

test("GET /robots.txt serves the generated robots.txt in dev", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");
  expect(await response.text()).toBe(
    "User-Agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n",
  );
});

test("GET /sitemap.xml lists every concrete page in stable order", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/xml");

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
