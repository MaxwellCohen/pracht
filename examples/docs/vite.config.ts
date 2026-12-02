import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { prachtContent } from "@pracht/content/vite";
import { prachtImage } from "@pracht/image/vite";
import { sitemap } from "@pracht/sitemap/vite";
import { pracht } from "@pracht/vite-plugin";
import { cloudflareAdapter } from "@pracht/adapter-cloudflare";
import { docsContent } from "./content";
import { SITE_ORIGIN } from "./src/site";
import { agentSkills } from "./vite-plugin-agent-skills";
import { docsIndex } from "./vite-plugin-docs-index";
import { searchIndex } from "./vite-plugin-search-index";

const skillsDir = fileURLToPath(new URL("../../skills", import.meta.url));

export default defineConfig({
  plugins: [
    prachtContent({ collections: [docsContent] }),
    prachtImage(),
    sitemap({
      origin: SITE_ORIGIN,
      // Retired "Agents" pages kept alive as redirects — see src/routes.ts.
      exclude: [
        "/docs/llms",
        "/docs/agent-workflow",
        "/docs/agent-skills",
        "/docs/mcp",
        "/docs/remote-mcp",
      ],
    }),
    agentSkills({ origin: SITE_ORIGIN, skillsDir }),
    docsIndex({ collection: docsContent }),
    searchIndex({ collection: docsContent }),
    pracht({ adapter: cloudflareAdapter() }),
  ],
});
