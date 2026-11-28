import path from "node:path";
import fs from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In development the city data comes from ./data (built by pipeline/update.py, not in git).
// In production pipeline/assemble.py copies it next to the built site.
function localData(): Plugin {
  const root = path.resolve(__dirname, "data");
  return {
    name: "omsp-local-data",
    configureServer(server) {
      server.middlewares.use("/data", (req, res, next) => {
        const rel = decodeURIComponent((req.url || "/").split("?")[0]);
        const file = path.join(root, rel);
        if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return next();
        res.setHeader("Content-Type", file.endsWith(".json") ? "application/json" : "application/octet-stream");
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

// Start downloading the biggest data file with the HTML instead of after the scripts. Added after Vite has
// processed index.html ("post"), so the URL is left alone: data/ is not part of the build.
function preloadData(): Plugin {
  return {
    name: "omsp-preload-data",
    transformIndexHtml: {
      order: "post",
      handler: (html, ctx) => (ctx.filename.endsWith("index.html")
        ? html.replace("</title>", '</title>\n    <link rel="preload" href="data/cells.json.gz" as="fetch" crossorigin="anonymous" />')
        : html),
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), localData(), preloadData()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  build: {
    rollupOptions: {
      input: { main: path.resolve(__dirname, "index.html"), fontes: path.resolve(__dirname, "fontes.html") },
      output: {
        // libraries change less often than the app: separate files stay cached across deploys
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("leaflet")) return "leaflet";
          if (/[\/](react|react-dom|scheduler)[\/]/.test(id)) return "react";
          if (id.includes("radix-ui") || id.includes("@radix-ui") || id.includes("cmdk")) return "ui";
          return "vendor";
        },
      },
    },
  },
});
