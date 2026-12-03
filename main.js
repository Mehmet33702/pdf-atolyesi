// PDF Atölyesi – Electron kabuğu (tamamen internetsiz / portable)
const { app, BrowserWindow, session, shell, net, Menu } = require("electron");
const path = require("path");
const fs = require("fs/promises");

const NM = path.join(__dirname, "node_modules");
const ALLOWED_NPM = new Set([
  "tesseract.js",
  "tesseract.js-core",
  "@pdf-lib/fontkit",
  "@tesseract.js-data/tur",
]);

const MIME = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".gz": "application/octet-stream",
  ".css": "text/css",
};

function inside(base, target) {
  const rel = path.relative(base, target);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

// CDN URL'sini paket içindeki yerel dosya yoluna çevirir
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
    // Versiyonlu (@5.1.1) veya versiyonsuz (@tesseract.js-data/tur/...) istekleri yakala
    m = u.pathname.match(/^\/npm\/((?:@[^/]+\/)?[^/@]+)(?:@[^/]+)?\/(.+)$/);
    if (m && ALLOWED_NPM.has(m[1])) {
      let sub = decodeURIComponent(m[2]);
      // 4.0.0_fast veya 4.0.0_best istenirse paketteki 4.0.0 sürümüne yönlendir
      if (m[1] === "@tesseract.js-data/tur") {
        sub = sub.replace(/^4\.0\.0[^/]*/, "4.0.0");
      }
      p = path.join(NM, ...m[1].split("/"), sub);
    }
  } else if (u.hostname === "tessdata.projectnaptha.com") {
    m = u.pathname.match(/^\/4\.0\.0[^/]*\/(tur\.traineddata\.gz)$/);
    if (m) p = path.join(NM, "@tesseract.js-data", "tur", "4.0.0", m[1]);
  }

  return p && inside(NM, p) ? p : null;
}

function setupOfflineLibs() {
  const blockOrServe = async (request) => {
    const u = new URL(request.url);

    // Google Fonts isteklerini sessizce boş dön (arayüz sistem fontunu kullanır)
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

    // Kütüphane ve Türkçe OCR modeli isteklerini sadece paket içindeki node_modules'tan ver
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

    // Yerelde karşılığı olmayan TÜM dış istekleri engelle (internete çıkma)
    return new Response("", { status: 403, statusText: "Offline Mode" });
  };

  session.defaultSession.protocol.handle("https", blockOrServe);
  session.defaultSession.protocol.handle("http", blockOrServe);
}

function createWindow() {
  const iconPath = path.join(__dirname, "build", "icon.png");
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 480,
    minHeight: 600,
    backgroundColor: "#e8ebf1",
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.loadFile(path.join(__dirname, "index.html"));

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) {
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

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    setupOfflineLibs();
    createWindow();
    app.on("activate", () => {
      if (!BrowserWindow.getAllWindows().length) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
