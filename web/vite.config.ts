import { copyFileSync, cpSync, createReadStream, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, extname, relative, resolve } from "node:path";

const projectDir = dirname(fileURLToPath(import.meta.url));
const repoDir = resolve(projectDir, "..");
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from "vite";

const REPO_BASE = "/bookshelves/";
const RELEASE_ORIGIN = "https://github.com";
const RELEASE_PATH = "/Patruxs/bookshelves/releases/download/storage-v1";
const LOCAL_BOOK_PROXY = `${REPO_BASE}release-assets`;
const pdfjsDir = resolve(projectDir, "node_modules/pdfjs-dist");

const STATIC_FILES = [
  { source: resolve(repoDir, "data/data.json"), urlPath: "data.json" },
  { source: resolve(repoDir, "assets/covers"), urlPath: "assets/covers" },
  { source: resolve(pdfjsDir, "cmaps"), urlPath: "pdfjs/cmaps" },
  { source: resolve(pdfjsDir, "standard_fonts"), urlPath: "pdfjs/standard_fonts" },
  { source: resolve(pdfjsDir, "wasm"), urlPath: "pdfjs/wasm" },
  { source: resolve(pdfjsDir, "iccs"), urlPath: "pdfjs/iccs" },
  { source: resolve(pdfjsDir, "web/images"), urlPath: "pdfjs/images" }
];

const localBookProxy: Record<string, ProxyOptions> = {
  [LOCAL_BOOK_PROXY]: {
    target: RELEASE_ORIGIN,
    changeOrigin: true,
    followRedirects: true,
    rewrite: path => RELEASE_PATH + path.slice(LOCAL_BOOK_PROXY.length)
  }
};

const CONTENT_TYPES: Record<string, string> = {
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm"
};

function resolveStaticFile(requestPath: string): string | null {
  for (const { source, urlPath } of STATIC_FILES) {
    if (requestPath !== urlPath && !requestPath.startsWith(`${urlPath}/`)) continue;
    const filePath = resolve(source, `.${requestPath.slice(urlPath.length)}`);
    const insideSource = relative(source, filePath);
    if (insideSource.startsWith("..")) return null;
    try {
      return statSync(filePath).isFile() ? filePath : null;
    } catch {
      return null;
    }
  }
  return null;
}

function staticFiles(): Plugin {
  return {
    name: "static-files",
    configureServer(server) {
      server.middlewares.use(REPO_BASE, (request, response, next) => {
        let requestPath: string;
        try {
          requestPath = decodeURIComponent((request.url ?? "").split("?")[0]).replace(/^\/+/, "");
        } catch {
          return next();
        }
        const filePath = resolveStaticFile(requestPath);
        if (!filePath) return next();
        response.setHeader("Content-Type", CONTENT_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream");
        response.setHeader("Cache-Control", "no-cache");
        createReadStream(filePath).pipe(response);
      });
    },
    writeBundle(options) {
      const outDir = options.dir ?? resolve(projectDir, "dist");
      for (const { source, urlPath } of STATIC_FILES) {
        cpSync(source, resolve(outDir, urlPath), { recursive: true });
      }
    }
  };
}

function spaFallbackPage(): Plugin {
  return {
    name: "spa-fallback-page",
    closeBundle() {
      const outDir = resolve(projectDir, "dist");
      copyFileSync(resolve(outDir, "index.html"), resolve(outDir, "404.html"));
    }
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, projectDir, "VITE_");
  const bookProxyUrl = env.VITE_BOOK_PROXY_URL || (command === "serve" ? LOCAL_BOOK_PROXY : "");
  return {
    base: REPO_BASE,
    publicDir: false as const,
    plugins: [react(), staticFiles(), spaFallbackPage()],
    define: {
      "import.meta.env.VITE_BOOK_PROXY_URL": JSON.stringify(bookProxyUrl)
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      sourcemap: false
    },
    server: {
      port: 5173,
      open: false,
      proxy: localBookProxy
    },
    preview: {
      proxy: localBookProxy
    }
  };
});
