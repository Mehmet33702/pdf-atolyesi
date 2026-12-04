// PDF Atölyesi – Electron kabuğu (%100 İnternetsiz / Portable)
const { app, BrowserWindow, session, shell, Menu } = require("electron");
const http = require("http");
const path = require("path");
const fs = require("fs/promises");

const ROOT = __dirname;
const NM = path.join(ROOT, "node_modules");
const ALLOWED_NPM = new Set([
  "tesseract.js",
  "tesseract.js-core",
  "@pdf-lib/fontkit",
  "@tesseract.js-data/tur",
]);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".gz": "application/octet-stream",
};

function inside(base, target) {
  const rel = path.relative(base, target);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function mapToLocal(u) {
  let p = null,
    m;
  if (u.hostname === "cdnjs.cloudflare.com") {
    if (
      (m = u.pathname.match(
        /^\/ajax\/libs\/pdf\.js\/[^/]+\/(pdf(?:\.worker)?\.min\.js)$/,
      ))
    ) {
      p = path.join(NM, "pdfjs-dist", "build", m[1]);
    } else if (
      /^\/ajax\/libs\/pdf-lib\/[^/]+\/pdf-lib\.min\.js$/.test(u.pathname)
    ) {
      p = path.join(NM, "pdf-lib", "dist", "pdf-lib.min.js");
    }
  } else if (u.hostname === "cdn.jsdelivr.net") {
    m = u.pathname.match(/^\/npm\/((?:@[^/]+\/)?[^/@]+)(?:@[^/]+)?\/(.+)$/);
    if (m && ALLOWED_NPM.has(m[1])) {
      let sub = decodeURIComponent(m[2]);
      if (m[1] === "@tesseract.js-data/tur")
        sub = sub.replace(/^4\.0\.0[^/]*/, "4.0.0");
      p = path.join(NM, ...m[1].split("/"), sub);
    }
  } else if (u.hostname === "tessdata.projectnaptha.com") {
    m = u.pathname.match(/^\/4\.0\.0[^/]*\/(tur\.traineddata\.gz)$/);
    if (m) p = path.join(NM, "@tesseract.js-data", "tur", "4.0.0", m[1]);
  }
  return p && inside(NM, p) ? p : null;
}

// Uygulama ve node_modules dosyalarını yerelde 127.0.0.1 üzerinden sunar
function startLocalServer() {
  const BLOCKED = new Set(["main.js", "package.json", "package-lock.json"]);
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      try {
        const cleanPath = decodeURIComponent((req.url || "/").split("?")[0]);
        const rel =
          cleanPath === "/" ? "index.html" : cleanPath.replace(/^\/+/, "");
        if (BLOCKED.has(rel.toLowerCase())) {
          res.writeHead(403);
          return res.end();
        }
        const target = path.join(ROOT, rel);
        if (!inside(ROOT, target)) {
          res.writeHead(403);
          return res.end();
        }
        const buf = await fs.readFile(target);
        res.writeHead(200, {
          "Content-Type":
            MIME[path.extname(target)] || "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(buf);
      } catch (_) {
        res.writeHead(404);
        res.end();
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function setupOfflineLibs() {
  session.defaultSession.protocol.handle("https", async (request) => {
    const u = new URL(request.url);
    if (
      u.hostname === "fonts.googleapis.com" ||
      u.hostname === "fonts.gstatic.com"
    ) {
      return new Response("", {
        status: 200,
        headers: {
          "Content-Type":
            u.hostname === "fonts.googleapis.com" ? "text/css" : "font/woff2",
        },
      });
    }
    try {
      const local = mapToLocal(u);
      if (local) {
        const buf = await fs.readFile(local);
        return new Response(buf, {
          status: 200,
          headers: {
            "Content-Type":
              MIME[path.extname(local)] || "application/octet-stream",
            "Access-Control-Allow-Origin": "*",
            "Cross-Origin-Resource-Policy": "cross-origin",
          },
        });
      }
    } catch (_) {}
    return new Response("", { status: 403, statusText: "Offline Mode" });
  });
}

async function createWindow(port) {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 480,
    minHeight: 600,
    backgroundColor: "#e8ebf1",
    icon: path.join(ROOT, "build", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.loadURL(`http://127.0.0.1:${port}/index.html`);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}`)) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [w] = BrowserWindow.getAllWindows();
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    setupOfflineLibs();
    const port = await startLocalServer();
    createWindow(port);
    app.on("activate", () => {
      if (!BrowserWindow.getAllWindows().length) createWindow(port);
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
