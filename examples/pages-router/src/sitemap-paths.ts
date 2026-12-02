// Pages no route can enumerate; read by the sitemap plugin (see vite.config.ts).
export default async function sitemapPaths(): Promise<string[]> {
  return ["/extra/from-module"];
}
