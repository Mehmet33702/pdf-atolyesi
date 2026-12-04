/* ---------- Gelişmiş Görsel Tarama ve Dönüştürme Motoru (image-ocr-pro.js v2) ----------
   Harici kütüphane gerektirmez, web'de ve yerelde tamamen internetsiz çalışır.
   Özellikler:
   - Fotoğraf / Ekran Görüntüsü otomatik ayrımı
   - Çizgili, zebra satırlı ve çizgisiz tablo + paragraf hibrit ayrımı
   - Türkçe karakter (Ğ, Ş, İ, ı, Ç, Ö, Ü) nokta/çengel korumalı Sauvola ön işleme
   - Çift geçişli (metin + rakam whitelist) hücre OCR ve sütun bazlı sayı düzeltme
   - export.js (root.PdfExport) ile %100 uyumlu
------------------------------------------------------------------------------------------ */
(function (root) {
  "use strict";

  const median = (a) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const normTr = (s) =>
    String(s == null ? "" : s)
      .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, "")
      .normalize("NFC");

  /* ======================================================================
     1) Görüntü Kaynağı Sınıflandırma (Ekran Görüntüsü vs. Fotoğraf)
     ====================================================================== */
  function classifyImageSource(rgba, cw, ch) {
    const stepX = Math.max(2, Math.floor(cw / 160));
    const stepY = Math.max(2, Math.floor(ch / 160));
    let flatPairs = 0,
      totalPairs = 0,
      pureWhite = 0,
      samples = 0;

    for (let y = 1; y < ch - 1; y += stepY) {
      const row = y * cw;
      for (let x = 1; x < cw - 2; x += stepX) {
        const p1 = (row + x) * 4;
        const p2 = (row + x + 1) * 4;
        const l1 =
          (rgba[p1] * 299 + rgba[p1 + 1] * 587 + rgba[p1 + 2] * 114) / 1000;
        const l2 =
          (rgba[p2] * 299 + rgba[p2 + 1] * 587 + rgba[p2 + 2] * 114) / 1000;
        totalPairs++;
        if (Math.abs(l1 - l2) < 1.2) flatPairs++;
        if (l1 > 248) pureWhite++;
        samples++;
      }
    }

    const flatRatio = flatPairs / Math.max(1, totalPairs);
    const whiteRatio = pureWhite / Math.max(1, samples);
    // Ekran görüntülerinde komşu piksellerde yüksek oranda tam düz alan bulunur
    const isScreenshot = flatRatio > 0.58 || whiteRatio > 0.45;
    return { isScreenshot, flatRatio, whiteRatio };
  }

  /* ======================================================================
     2) Yerel Tesseract Kelime Çıkarıcı (Türkçe ve Küçük İşaret Korumalı)
     ====================================================================== */
  function localWordsFromTesseract(data, refH, invScale = 1) {
    const lines = [];
    for (const ln of data.lines || []) {
      const ws = [];
      for (const wd of ln.words || []) {
        const t = normTr(wd.text || "").trim();
        if (!t) continue;
        const conf = typeof wd.confidence === "number" ? wd.confidence : 100;
        const x0 = wd.bbox.x0 * invScale;
        const y0 = wd.bbox.y0 * invScale;
        const x1 = wd.bbox.x1 * invScale;
        const y1 = wd.bbox.y1 * invScale;
        const hRatio = (y1 - y0) / refH;

        if (conf < 26) continue;
        if (hRatio > 0.11) continue;
        if (
          t.length === 1 &&
          conf < 45 &&
          !/^[\d\-–:.,;()/%₺$€a-zçğıöşü]$/i.test(t)
        ) {
          continue;
        }
        ws.push({ t, x0, y0, x1, y1, c: conf });
      }
      if (ws.length) lines.push({ words: ws });
    }
    return lines;
  }

  /* ======================================================================
     3) Görüntü Ön İşleme (Koyu Çerçeve, Perspektif, Eğim, Sauvola)
     ====================================================================== */
  function stripDarkUiFrame(ctx, cw, ch) {
    const data = ctx.getImageData(0, 0, cw, ch).data;
    const lumAt = (x, y) => {
      const p = (y * cw + x) * 4;
      return (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
    };
    let edgeTotal = 0,
      edgeDark = 0;
    const stepX = Math.max(1, Math.floor(cw / 120));
    const stepY = Math.max(1, Math.floor(ch / 120));
    for (let x = 0; x < cw; x += stepX) {
      for (const y of [0, 4, ch - 5, ch - 1]) {
        if (y < 0 || y >= ch) continue;
        edgeTotal++;
        if (lumAt(x, y) < 100) edgeDark++;
      }
    }
    for (let y = 0; y < ch; y += stepY) {
      for (const x of [0, 4, cw - 5, cw - 1]) {
        if (x < 0 || x >= cw) continue;
        edgeTotal++;
        if (lumAt(x, y) < 100) edgeDark++;
      }
    }
    if (!edgeTotal || edgeDark / edgeTotal < 0.3) return null;

    let y0 = -1,
      y1 = -1,
      x0 = -1,
      x1 = -1;
    for (let y = 0; y < ch; y += 2) {
      let light = 0,
        cnt = 0;
      for (let x = 0; x < cw; x += stepX) {
        cnt++;
        if (lumAt(x, y) > 115) light++;
      }
      if (cnt && light / cnt > 0.28) {
        if (y0 < 0) y0 = y;
        y1 = y;
      }
    }
    for (let x = 0; x < cw; x += 2) {
      let light = 0,
        cnt = 0;
      for (let y = 0; y < ch; y += stepY) {
        cnt++;
        if (lumAt(x, y) > 115) light++;
      }
      if (cnt && light / cnt > 0.28) {
        if (x0 < 0) x0 = x;
        x1 = x;
      }
    }
    if (y0 < 0 || x0 < 0 || x1 - x0 < cw * 0.3 || y1 - y0 < ch * 0.3)
      return null;

    const padX = Math.round((x1 - x0) * 0.012);
    const padY = Math.round((y1 - y0) * 0.01);
    x0 = clamp(x0 + padX, 0, cw - 1);
    x1 = clamp(x1 - padX, 0, cw - 1);
    y0 = clamp(y0 + padY, 0, ch - 1);
    y1 = clamp(y1 - padY, 0, ch - 1);

    ctx.save();
    ctx.fillStyle = "#ffffff";
    if (y0 > 0) ctx.fillRect(0, 0, cw, y0);
    if (y1 < ch - 1) ctx.fillRect(0, y1 + 1, cw, ch - y1 - 1);
    if (x0 > 0) ctx.fillRect(0, 0, x0, ch);
    if (x1 < cw - 1) ctx.fillRect(x1 + 1, 0, cw - x1 - 1, ch);
    ctx.restore();
    return { x0, y0, x1, y1 };
  }

  function otsuThreshold(grayArr) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < grayArr.length; i++) hist[grayArr[i]]++;
    const total = grayArr.length;
    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sumB = 0,
      wB = 0,
      maxVar = -1,
      bestT = 160;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB,
        mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) {
        maxVar = between;
        bestT = t;
      }
    }
    return bestT;
  }

  function sharpenGrayscale(imgData, amount = 0.35) {
    const w = imgData.width,
      h = imgData.height,
      d = imgData.data;
    const src = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < src.length; i++, p += 4) src[i] = d[p];
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const blur =
          (src[idx - w - 1] +
            src[idx - w] * 2 +
            src[idx - w + 1] +
            src[idx - 1] * 2 +
            src[idx] * 4 +
            src[idx + 1] * 2 +
            src[idx + w - 1] +
            src[idx + w] * 2 +
            src[idx + w + 1]) >>
          4;
        const v = clamp(
          Math.round(src[idx] + (src[idx] - blur) * amount),
          0,
          255,
        );
        const p = idx * 4;
        d[p] = d[p + 1] = d[p + 2] = v;
      }
    }
  }

  // Fotoğraf perspektif düzeltme
  function findPaperQuad(rgba, w, h) {
    const tw = Math.min(320, w);
    const th = Math.max(8, Math.round((h * tw) / w));
    const sx = w / tw,
      sy = h / th;
    const stX = Math.max(1, Math.floor(sx / 2));
    const stY = Math.max(1, Math.floor(sy / 2));
    const lum = new Uint8Array(tw * th);
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        let sum = 0,
          n = 0;
        const xa = Math.floor(x * sx),
          ya = Math.floor(y * sy);
        const xb = Math.min(w, Math.floor((x + 1) * sx));
        const yb = Math.min(h, Math.floor((y + 1) * sy));
        for (let yy = ya; yy < yb; yy += stY) {
          for (let xx = xa; xx < xb; xx += stX) {
            const p = (yy * w + xx) * 4;
            sum +=
              (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
            n++;
          }
        }
        lum[y * tw + x] = n ? sum / n : 0;
      }
    }
    const T = clamp(otsuThreshold(lum), 70, 200);
    const mask = new Uint8Array(tw * th);
    let paperCnt = 0,
      darkSum = 0;
    for (let i = 0; i < mask.length; i++) {
      if (lum[i] > T) {
        mask[i] = 1;
        paperCnt++;
      } else darkSum += lum[i];
    }
    const paperFrac = paperCnt / mask.length;
    if (paperFrac < 0.3 || paperFrac > 0.93) return null;
    if (darkSum / Math.max(1, mask.length - paperCnt) > 125) return null;

    let bTot = 0,
      bDark = 0;
    for (let x = 0; x < tw; x++) {
      bTot += 2;
      if (!mask[x]) bDark++;
      if (!mask[(th - 1) * tw + x]) bDark++;
    }
    for (let y = 0; y < th; y++) {
      bTot += 2;
      if (!mask[y * tw]) bDark++;
      if (!mask[y * tw + tw - 1]) bDark++;
    }
    if (bDark / bTot < 0.35) return null;

    const seen = new Uint8Array(tw * th);
    const queue = new Int32Array(tw * th);
    let best = null;
    for (let i0 = 0; i0 < mask.length; i0++) {
      if (!mask[i0] || seen[i0]) continue;
      let qh = 0,
        qt = 0;
      queue[qt++] = i0;
      seen[i0] = 1;
      const pts = [];
      while (qh < qt) {
        const i = queue[qh++];
        pts.push(i);
        const x = i % tw,
          y = (i - x) / tw;
        if (x > 0 && mask[i - 1] && !seen[i - 1]) {
          seen[i - 1] = 1;
          queue[qt++] = i - 1;
        }
        if (x < tw - 1 && mask[i + 1] && !seen[i + 1]) {
          seen[i + 1] = 1;
          queue[qt++] = i + 1;
        }
        if (y > 0 && mask[i - tw] && !seen[i - tw]) {
          seen[i - tw] = 1;
          queue[qt++] = i - tw;
        }
        if (y < th - 1 && mask[i + tw] && !seen[i + tw]) {
          seen[i + tw] = 1;
          queue[qt++] = i + tw;
        }
      }
      if (!best || pts.length > best.length) best = pts;
    }
    if (!best || best.length < tw * th * 0.3) return null;

    let tl = null,
      tr = null,
      br = null,
      bl = null;
    let sTL = Infinity,
      sBR = -Infinity,
      sTR = -Infinity,
      sBL = Infinity;
    for (const i of best) {
      const x = i % tw,
        y = (i - x) / tw;
      if (x + y < sTL) {
        sTL = x + y;
        tl = [x, y];
      }
      if (x + y > sBR) {
        sBR = x + y;
        br = [x, y];
      }
      if (x - y > sTR) {
        sTR = x - y;
        tr = [x, y];
      }
      if (x - y < sBL) {
        sBL = x - y;
        bl = [x, y];
      }
    }
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const lenT = dist(tl, tr),
      lenB = dist(bl, br),
      lenL = dist(tl, bl),
      lenR = dist(tr, br);
    if (Math.min(lenT, lenB, lenL, lenR) < Math.min(tw, th) * 0.25) return null;

    const deg = (r) => Math.abs((r * 180) / Math.PI);
    const dev = Math.max(
      deg(Math.atan2(tr[1] - tl[1], tr[0] - tl[0])),
      deg(Math.atan2(br[1] - bl[1], br[0] - bl[0])),
      deg(Math.atan2(bl[0] - tl[0], bl[1] - tl[1])),
      deg(Math.atan2(br[0] - tr[0], br[1] - tr[1])),
    );
    const ratio = Math.max(
      Math.max(lenT, lenB) / Math.min(lenT, lenB),
      Math.max(lenL, lenR) / Math.min(lenL, lenR),
    );
    if (dev < 1.5 && ratio < 1.04) return null;

    const cx = (tl[0] + tr[0] + br[0] + bl[0]) / 4;
    const cy = (tl[1] + tr[1] + br[1] + bl[1]) / 4;
    const toFull = (pt) => [
      (pt[0] + (cx - pt[0]) * 0.01 + 0.5) * sx,
      (pt[1] + (cy - pt[1]) * 0.01 + 0.5) * sy,
    ];
    return { tl: toFull(tl), tr: toFull(tr), br: toFull(br), bl: toFull(bl) };
  }

  function solveHomography(dst, src) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = dst[i],
        [x, y] = src[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
    }
    for (let c = 0; c < 8; c++) {
      let piv = c;
      for (let r = c + 1; r < 8; r++)
        if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-12) return null;
      [A[c], A[piv]] = [A[piv], A[c]];
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
      }
    }
    return A.slice(0, 8).map((row, i) => row[8] / row[i]);
  }

  function warpQuadToBBox(rgba, w, h, quad) {
    const xs = [quad.tl[0], quad.tr[0], quad.br[0], quad.bl[0]];
    const ys = [quad.tl[1], quad.tr[1], quad.br[1], quad.bl[1]];
    const bx0 = clamp(Math.round(Math.min(...xs)), 0, w - 1);
    const bx1 = clamp(Math.round(Math.max(...xs)), 1, w);
    const by0 = clamp(Math.round(Math.min(...ys)), 0, h - 1);
    const by1 = clamp(Math.round(Math.max(...ys)), 1, h);
    const dw = bx1 - bx0,
      dh = by1 - by0;
    if (dw < 8 || dh < 8) return null;
    const H = solveHomography(
      [
        [0, 0],
        [dw, 0],
        [dw, dh],
        [0, dh],
      ],
      [quad.tl, quad.tr, quad.br, quad.bl],
    );
    if (!H) return null;
    const out = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let v = 0; v < dh; v++) {
      for (let u = 0; u < dw; u++) {
        const den = H[6] * (u + 0.5) + H[7] * (v + 0.5) + 1;
        const x = (H[0] * (u + 0.5) + H[1] * (v + 0.5) + H[2]) / den - 0.5;
        const y = (H[3] * (u + 0.5) + H[4] * (v + 0.5) + H[5]) / den - 0.5;
        const x0 = Math.floor(x),
          y0 = Math.floor(y);
        const fx = x - x0,
          fy = y - y0;
        const xa = clamp(x0, 0, w - 1),
          xb = clamp(x0 + 1, 0, w - 1);
        const ya = clamp(y0, 0, h - 1),
          yb = clamp(y0 + 1, 0, h - 1);
        const o = ((by0 + v) * w + bx0 + u) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const a = rgba[(ya * w + xa) * 4 + ch];
          const b = rgba[(ya * w + xb) * 4 + ch];
          const c2 = rgba[(yb * w + xa) * 4 + ch];
          const d = rgba[(yb * w + xb) * 4 + ch];
          out[o + ch] =
            (a * (1 - fx) + b * fx) * (1 - fy) + (c2 * (1 - fx) + d * fx) * fy;
        }
        out[o + 3] = 255;
      }
    }
    return out;
  }

  function rectifyPhotoPage(ctx, cw, ch) {
    const img = ctx.getImageData(0, 0, cw, ch);
    const quad = findPaperQuad(img.data, cw, ch);
    if (!quad) return null;
    const out = warpQuadToBBox(img.data, cw, ch, quad);
    if (!out) return null;
    ctx.putImageData(new ImageData(out, cw, ch), 0, 0);
    return quad;
  }

  function deskewCanvas(srcCanvas) {
    const sw = srcCanvas.width,
      sh = srcCanvas.height;
    const probeW = Math.min(480, sw);
    const scale = probeW / sw;
    const probeH = Math.max(60, Math.round(sh * scale));
    const pCanvas = document.createElement("canvas");
    pCanvas.width = probeW;
    pCanvas.height = probeH;
    const pCtx = pCanvas.getContext("2d", { willReadFrequently: true });
    pCtx.drawImage(srcCanvas, 0, 0, sw, sh, 0, 0, probeW, probeH);
    const d = pCtx.getImageData(0, 0, probeW, probeH).data;
    const pts = [];
    for (let y = 4; y < probeH - 4; y += 2) {
      const row = y * probeW;
      for (let x = 4; x < probeW - 4; x += 2) {
        const p = (row + x) * 4;
        const l = (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000;
        const pR = (row + x + 2) * 4;
        const lR = (d[pR] * 299 + d[pR + 1] * 587 + d[pR + 2] * 114) / 1000;
        if (Math.abs(l - lR) > 28) pts.push([x - probeW / 2, y - probeH / 2]);
      }
    }
    pCanvas.width = pCanvas.height = 0;
    if (pts.length < 150) return srcCanvas;

    const scoreAngle = (deg) => {
      const rad = (deg * Math.PI) / 180;
      const sin = Math.sin(rad),
        cos = Math.cos(rad);
      const bins = new Int32Array(probeH);
      const halfH = probeH / 2;
      for (let i = 0; i < pts.length; i++) {
        const ry = Math.round(pts[i][0] * sin + pts[i][1] * cos + halfH);
        if (ry >= 0 && ry < probeH) bins[ry]++;
      }
      let energy = 0;
      for (let i = 0; i < probeH; i++) energy += bins[i] * bins[i];
      return energy;
    };

    let bestDeg = 0,
      bestScore = -1;
    for (let a = -6; a <= 6; a += 0.5) {
      const sc = scoreAngle(a);
      if (sc > bestScore) {
        bestScore = sc;
        bestDeg = a;
      }
    }
    for (let a = bestDeg - 0.5; a <= bestDeg + 0.5; a += 0.15) {
      const sc = scoreAngle(a);
      if (sc > bestScore) {
        bestScore = sc;
        bestDeg = a;
      }
    }
    if (Math.abs(bestDeg) < 0.35) return srcCanvas;

    const out = document.createElement("canvas");
    out.width = sw;
    out.height = sh;
    const octx = out.getContext("2d", { willReadFrequently: true });
    octx.fillStyle = "#ffffff";
    octx.fillRect(0, 0, sw, sh);
    octx.translate(sw / 2, sh / 2);
    octx.rotate((bestDeg * Math.PI) / 180);
    octx.drawImage(srcCanvas, -sw / 2, -sh / 2);
    return out;
  }

  // Sauvola tabanlı gölge giderici ve Türkçe noktalama koruyucu temizleyici
  function prepareCleanDocumentCanvas(srcCanvas, isScreenshot = false) {
    const sw = srcCanvas.width,
      sh = srcCanvas.height;
    const targetW = isScreenshot ? 2200 : 2500;
    const upScale =
      sw < targetW ? Math.min(2.6, targetW / Math.max(1, sw)) : 1.0;
    const cw = Math.round(sw * upScale),
      ch = Math.round(sh * upScale);

    const out = document.createElement("canvas");
    out.width = cw;
    out.height = ch;
    const ctx = out.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(srcCanvas, 0, 0, sw, sh, 0, 0, cw, ch);

    const img = ctx.getImageData(0, 0, cw, ch);
    const d = img.data;
    const n = cw * ch;

    if (isScreenshot) {
      // Ekran görüntüsünde noktalı harfleri korumak için yumuşak gri ölçek + hafif keskinleştirme
      for (let i = 0, p = 0; i < n; i++, p += 4) {
        const g = Math.round(
          (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000,
        );
        const v = g > 235 ? 255 : g < 25 ? 0 : g;
        d[p] = d[p + 1] = d[p + 2] = v;
        d[p + 3] = 255;
      }
      sharpenGrayscale(img, 0.2);
      ctx.putImageData(img, 0, 0);
      return { canvas: out, scale: upScale };
    }

    // Fotoğraf: Yerel ortalama + standart sapma (Sauvola benzeri yumuşak normalizasyon)
    const lum = new Uint8Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      lum[i] = (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000;
    }

    const W1 = cw + 1;
    const integ = new Float64Array(W1 * (ch + 1));
    for (let y = 0; y < ch; y++) {
      let rowSum = 0;
      const rOff = y * cw,
        iCur = (y + 1) * W1,
        iPrv = y * W1;
      for (let x = 0; x < cw; x++) {
        rowSum += lum[rOff + x];
        integ[iCur + x + 1] = integ[iPrv + x + 1] + rowSum;
      }
    }

    const win = clamp(Math.round(Math.min(cw, ch) * 0.018), 16, 34);
    for (let y = 0; y < ch; y++) {
      const y0 = Math.max(0, y - win),
        y1 = Math.min(ch - 1, y + win);
      const row = y * cw,
        iY0 = y0 * W1,
        iY1 = (y1 + 1) * W1;
      for (let x = 0; x < cw; x++) {
        const i = row + x;
        const x0 = Math.max(0, x - win),
          x1 = Math.min(cw - 1, x + win);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const bg =
          (integ[iY1 + x1 + 1] -
            integ[iY0 + x1 + 1] -
            integ[iY1 + x0] +
            integ[iY0 + x0]) /
          area;
        // Arka planı beyaza çek, koyu pikselleri (Türkçe noktalar dahil) koru
        const norm = bg > 15 ? (lum[i] / bg) * 255 : lum[i];
        const v =
          norm > 224 ? 255 : clamp(Math.round((norm - 35) * 1.25), 0, 255);
        const p = i * 4;
        d[p] = d[p + 1] = d[p + 2] = v;
        d[p + 3] = 255;
      }
    }
    sharpenGrayscale(img, 0.3);
    ctx.putImageData(img, 0, 0);
    return { canvas: out, scale: upScale };
  }

  /* ======================================================================
     4) Tablo Izgarası Tespiti (Çizgili + Kenar Gradyanlı + Zebra Satırlı)
     ====================================================================== */
  function buildEdgeGridMasks(rgba, cw, ch) {
    const lum = new Uint8Array(cw * ch);
    for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
      lum[i] = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
    }
    const hMask = new Uint8Array(cw * ch);
    const vMask = new Uint8Array(cw * ch);
    for (let y = 2; y < ch - 2; y++) {
      const row = y * cw;
      const up1 = (y - 1) * cw,
        up2 = (y - 2) * cw,
        dn2 = (y + 2) * cw;
      for (let x = 2; x < cw - 2; x++) {
        const i = row + x;
        const v = lum[i];
        const u2 = lum[up2 + x],
          d2 = lum[dn2 + x];
        if (
          (u2 - v >= 7 && d2 - v >= 7) ||
          (Math.abs(v - lum[up1 + x]) >= 24 &&
            Math.abs(lum[up1 + x] - u2) <= 10)
        ) {
          hMask[i] = 1;
        }
        const l1 = lum[i - 1],
          l2 = lum[i - 2],
          r2 = lum[i + 2];
        if (
          (l2 - v >= 7 && r2 - v >= 7) ||
          (v - l2 >= 14 && v - r2 >= 14) ||
          (Math.abs(v - l1) >= 24 && Math.abs(l1 - l2) <= 10)
        ) {
          vMask[i] = 1;
        }
      }
    }
    return { hMask, vMask };
  }

  function filterNestedTables(tables) {
    if (!tables || tables.length < 2) return tables;
    const boxOf = (t) => ({
      x0: t.xs[0],
      x1: t.xs[t.xs.length - 1],
      y0: t.ys[0],
      y1: t.ys[t.ys.length - 1],
    });
    const contains = (outer, inner) =>
      outer.x0 <= inner.x0 + 8 &&
      outer.x1 >= inner.x1 - 8 &&
      outer.y0 <= inner.y0 + 8 &&
      outer.y1 >= inner.y1 - 8;
    return tables.filter((t, i) => {
      const b = boxOf(t);
      const cells = t.R * t.C;
      for (let j = 0; j < tables.length; j++) {
        if (i === j) continue;
        const other = tables[j];
        if (contains(b, boxOf(other)) && other.R * other.C >= cells)
          return false;
      }
      return true;
    });
  }

  function cellHasAlignedGrid(rgba, cw, ch, rect) {
    const x0 = Math.max(0, Math.round(rect.x0) + 3);
    const x1 = Math.min(cw, Math.round(rect.x1) - 3);
    const y0 = Math.max(0, Math.round(rect.y0) + 3);
    const y1 = Math.min(ch, Math.round(rect.y1) - 3);
    const w = x1 - x0,
      h = y1 - y0;
    if (w < 120 || h < 90) return false;
    const dark = (x, y) => {
      const p = (y * cw + x) * 4;
      return (
        (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000 < 150
      );
    };
    const bands = [];
    let cur = null;
    for (let y = y0; y < y1; y++) {
      let n = 0;
      for (let x = x0; x < x1; x++) if (dark(x, y)) n++;
      const isInk = n >= Math.max(2, w * 0.004) && n < w * 0.6;
      if (isInk) {
        if (!cur) cur = { a: y, b: y };
        else cur.b = y;
      } else if (cur) {
        bands.push(cur);
        cur = null;
      }
    }
    if (cur) bands.push(cur);
    const textBands = bands.filter((b) => b.b - b.a + 1 >= 3);
    if (textBands.length < 5) return false;
    const medBandH = median(textBands.map((b) => b.b - b.a + 1)) || 8;
    const minGap = Math.max(6, Math.round(medBandH * 0.6));
    let gaps = 0,
      run = 0,
      seenInk = false;
    for (let x = x0; x < x1; x++) {
      let ink = false;
      for (const b of textBands) {
        for (let y = b.a; y <= b.b; y++) {
          if (dark(x, y)) {
            ink = true;
            break;
          }
        }
        if (ink) break;
      }
      if (ink) {
        if (seenInk && run >= minGap) gaps++;
        seenInk = true;
        run = 0;
      } else run++;
    }
    return gaps >= 3 && textBands.length >= 6;
  }

  // Çizgisiz tablo için yalnızca çok sütunlu düzenli blokları yakalayan izdüşüm motoru
  function detectTableByProjection(rgba, cw, ch, roi = null) {
    const rx0 = roi ? Math.max(0, Math.floor(roi.x0)) : 0;
    const rx1 = roi ? Math.min(cw, Math.ceil(roi.x1)) : cw;
    const ry0 = roi ? Math.max(0, Math.floor(roi.y0)) : 0;
    const ry1 = roi ? Math.min(ch, Math.ceil(roi.y1)) : ch;
    const rw = rx1 - rx0,
      rh = ry1 - ry0;
    if (rw < 80 || rh < 60) return null;

    const dark = (x, y) => {
      const p = (y * cw + x) * 4;
      return (
        (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000 < 160
      );
    };

    // 1) Yatay izdüşüm: metin satırlarını bul
    const rowInk = new Uint32Array(rh);
    for (let y = 0; y < rh; y++) {
      let n = 0;
      for (let x = rx0; x < rx1; x++) if (dark(x, ry0 + y)) n++;
      rowInk[y] = n;
    }

    const rowThr = Math.max(3, rw * 0.012);
    const rowBands = [];
    let cur = null;
    for (let y = 0; y < rh; y++) {
      const on = rowInk[y] >= rowThr && rowInk[y] < rw * 0.7;
      if (on) {
        if (!cur) cur = { a: ry0 + y, b: ry0 + y };
        else cur.b = ry0 + y;
      } else if (cur) {
        if (cur.b - cur.a >= 3) rowBands.push(cur);
        cur = null;
      }
    }
    if (cur && cur.b - cur.a >= 3) rowBands.push(cur);
    if (rowBands.length < 3) return null;

    // Ortalama satır yüksekliği (karakter yüksekliği referansı)
    const medRowH = median(rowBands.map((b) => b.b - b.a + 1)) || 14;

    // 2) Dikey izdüşüm: sadece metin satırları içinde sütun yoğunluğu
    const colInk = new Uint32Array(rw);
    for (const rb of rowBands) {
      for (let y = rb.a; y <= rb.b; y++) {
        for (let x = 0; x < rw; x++) if (dark(rx0 + x, y)) colInk[x]++;
      }
    }

    const nonZeroCols = Array.from(colInk)
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    const colP90 = nonZeroCols.length
      ? nonZeroCols[Math.floor(nonZeroCols.length * 0.9)]
      : rowBands.length * 2;
    const colThr = Math.max(2, Math.round(colP90 * 0.12));

    const rawColBands = [];
    cur = null;
    for (let x = 0; x < rw; x++) {
      const on = colInk[x] >= colThr;
      if (on) {
        if (!cur) cur = { a: rx0 + x, b: rx0 + x };
        else cur.b = rx0 + x;
      } else if (cur) {
        if (cur.b - cur.a >= 2) rawColBands.push(cur);
        cur = null;
      }
    }
    if (cur && cur.b - cur.a >= 2) rawColBands.push(cur);
    if (rawColBands.length < 2) return null;

    // 3) KRİTİK DÜZELTME: Aynı sayı/kelime içindeki rakam bantlarını birleştir.
    // Karakter içi boşluk genelde satır yüksekliğinin %80'inden küçüktür;
    // gerçek sütun boşluğu (gutter) daha geniştir.
    const minColGap = Math.max(8, Math.round(medRowH * 0.85));
    const colBands = [rawColBands[0]];
    for (let i = 1; i < rawColBands.length; i++) {
      const prev = colBands[colBands.length - 1];
      const next = rawColBands[i];
      if (next.a - prev.b < minColGap) {
        prev.b = next.b;
      } else {
        colBands.push(next);
      }
    }

    if (colBands.length < 2) return null;

    const toMidBounds = (bands, minVal, maxVal, pad) => {
      const out = [Math.max(minVal, bands[0].a - pad)];
      for (let i = 0; i < bands.length - 1; i++) {
        out.push(Math.round((bands[i].b + bands[i + 1].a) / 2));
      }
      out.push(Math.min(maxVal - 1, bands[bands.length - 1].b + pad));
      return out;
    };

    const sx = toMidBounds(colBands, rx0, rx1, 6);
    const sy = toMidBounds(rowBands, ry0, ry1, 3);
    const R = sy.length - 1,
      C = sx.length - 1;
    const cells = [];
    const owner = Array.from({ length: R }, () => Array(C).fill(-1));
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const idx = cells.length;
        cells.push({ r, c, rs: 1, cs: 1 });
        owner[r][c] = idx;
      }
    }
    return { xs: sx, ys: sy, cells, owner, R, C, bordered: false };
  }

  /* ======================================================================
     5) Hücre OCR (Türkçe Karakter + Rakam Modu Çift Geçiş)
     ====================================================================== */
  function analyzeCellStats(data, sw, sh) {
    const borderLums = [];
    const stepX = Math.max(1, Math.floor(sw / 12));
    const stepY = Math.max(1, Math.floor(sh / 8));
    const pushBorder = (x, y) => {
      const p = (y * sw + x) * 4;
      borderLums.push(
        (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000,
      );
    };
    for (let x = 0; x < sw; x += stepX) {
      pushBorder(x, 0);
      pushBorder(x, sh - 1);
    }
    for (let y = 0; y < sh; y += stepY) {
      pushBorder(0, y);
      pushBorder(sw - 1, y);
    }
    const bgLum = median(borderLums);
    const isDarkBg = bgLum < 145;
    let fgCount = 0,
      colorFgCount = 0,
      minLum = 255,
      maxLum = 0;
    const step = Math.max(1, Math.floor((sw * sh) / 800));
    for (let i = 0; i < data.length; i += 4 * step) {
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      const l = (r * 299 + g * 587 + b * 114) / 1000;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (l < minLum) minLum = l;
      if (l > maxLum) maxLum = l;
      const isFg = isDarkBg ? l > bgLum + 32 : l < bgLum - 32;
      if (isFg) {
        fgCount++;
        if (sat > 65) colorFgCount++;
      }
    }
    const isIconOnly =
      !isDarkBg &&
      fgCount >= 10 &&
      colorFgCount / fgCount > 0.82 &&
      sw < sh * 1.9;
    return {
      bgLum,
      isDarkBg,
      hasInk: fgCount >= 1,
      isIconOnly,
      minLum,
      maxLum,
    };
  }

  function renderCellCanvas(
    srcCanvas,
    sx,
    sy,
    sw,
    sh,
    stats,
    zoom,
    pad,
    binarize,
  ) {
    const cw = Math.ceil(sw * zoom) + pad * 2;
    const ch = Math.ceil(sh * zoom) + pad * 2;
    const cellCanvas = document.createElement("canvas");
    cellCanvas.width = cw;
    cellCanvas.height = ch;
    const cctx = cellCanvas.getContext("2d", { willReadFrequently: true });
    cctx.fillStyle = stats.isDarkBg
      ? `rgb(${Math.round(stats.bgLum)},${Math.round(stats.bgLum)},${Math.round(stats.bgLum)})`
      : "#ffffff";
    cctx.fillRect(0, 0, cw, ch);
    cctx.imageSmoothingEnabled = true;
    cctx.imageSmoothingQuality = "high";
    cctx.drawImage(srcCanvas, sx, sy, sw, sh, pad, pad, sw * zoom, sh * zoom);

    const img = cctx.getImageData(0, 0, cw, ch);
    const d = img.data;
    const gray = new Uint8Array(cw * ch);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      let g = (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000;
      if (stats.isDarkBg) {
        const hi = Math.max(stats.maxLum, stats.bgLum + 70);
        const norm = clamp((hi - g) / Math.max(35, hi - stats.bgLum), 0, 1);
        g = Math.round(norm * 255);
      } else {
        const hi = Math.max(210, stats.bgLum - 4);
        const lo = Math.min(80, stats.minLum);
        let norm = clamp((g - lo) / Math.max(30, hi - lo), 0, 1);
        norm = Math.pow(norm, 0.88); // Ondalık nokta/virgül ve Türkçe harf noktalarını korur
        g = Math.round(norm * 255);
      }
      gray[i] = g;
      d[p] = d[p + 1] = d[p + 2] = g;
      d[p + 3] = 255;
    }

    if (binarize) {
      const thr = clamp(otsuThreshold(gray), 95, 215);
      for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
        const v = gray[i] < thr ? 0 : 255;
        d[p] = d[p + 1] = d[p + 2] = v;
      }
    } else {
      const contrast = Math.max(1, stats.maxLum - stats.minLum);
      sharpenGrayscale(img, contrast < 120 || sh < 22 ? 0.35 : 0.14);
    }
    cctx.putImageData(img, 0, 0);
    return cellCanvas;
  }

  function extractCellWords(data, rect, sx, sy, sw, sh, zoom, pad, isDarkBg) {
    const outLines = [];
    for (const ln of data.lines || []) {
      const ws = [];
      for (const wd of ln.words || []) {
        const t = normTr(wd.text || "")
          .replace(/^[|¦]+|[|¦]+$/g, "")
          .trim();
        if (!t) continue;
        const conf = typeof wd.confidence === "number" ? wd.confidence : 100;
        if (!isDarkBg && t.length <= 2 && conf < 28 && !/^\d+$/.test(t))
          continue;
        const x0 = sx + Math.max(0, (wd.bbox.x0 - pad) / zoom);
        const y0 = sy + Math.max(0, (wd.bbox.y0 - pad) / zoom);
        const x1 = sx + Math.min(sw, (wd.bbox.x1 - pad) / zoom);
        const y1 = sy + Math.min(sh, (wd.bbox.y1 - pad) / zoom);
        ws.push({
          t,
          x0: Math.min(x0, rect.x1 - 1),
          y0: Math.min(y0, rect.y1 - 1),
          x1: Math.max(x0 + 1, Math.min(x1, rect.x1 - 1)),
          y1: Math.max(y0 + 1, Math.min(y1, rect.y1 - 1)),
          c: conf,
        });
      }
      if (ws.length) outLines.push({ words: ws });
    }
    return outLines;
  }

  function normalizeCellLines(rawLines) {
    const words = [];
    for (const ln of rawLines) for (const w of ln.words) words.push(w);
    if (words.length < 2) return rawLines;
    const medH = median(words.map((w) => w.y1 - w.y0)) || 10;
    words.sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1) || a.x0 - b.x0);
    const groups = [];
    for (const w of words) {
      const cy = (w.y0 + w.y1) / 2;
      let hit = null,
        best = Infinity;
      for (const g of groups) {
        const d = Math.abs(cy - g.cy);
        if (d <= medH * 0.58 && d < best) {
          best = d;
          hit = g;
        }
      }
      if (hit) {
        hit.words.push(w);
        hit.cy = (hit.cy * (hit.words.length - 1) + cy) / hit.words.length;
      } else groups.push({ cy, words: [w] });
    }
    groups.sort((a, b) => a.cy - b.cy);
    return groups.map((g) => {
      g.words.sort((a, b) => a.x0 - b.x0);
      return { words: g.words };
    });
  }

  async function recognizeCellPro(
    worker,
    srcCanvas,
    srcCtx,
    rect,
    isBordered = true,
    forceNumeric = false,
  ) {
    const rw = rect.x1 - rect.x0,
      rh = rect.y1 - rect.y0;
    const insX = isBordered
      ? Math.max(2, Math.min(5, Math.round(rw * 0.035)))
      : 0;
    const insY = isBordered
      ? Math.max(2, Math.min(4, Math.round(rh * 0.06)))
      : 0;
    const sx = Math.max(0, Math.floor(rect.x0 + insX));
    const sy = Math.max(0, Math.floor(rect.y0 + insY));
    const sw = Math.floor(rect.x1 - insX) - sx;
    const sh = Math.floor(rect.y1 - insY) - sy;
    if (sw < 4 || sh < 4) return [];

    const srcData = srcCtx.getImageData(sx, sy, sw, sh).data;
    const stats = analyzeCellStats(srcData, sw, sh);
    if (!stats.hasInk || stats.isIconOnly) return [];

    const zoom1 = clamp(64 / Math.max(10, sh), 1.8, 5.0);
    const pad1 = 28;
    const psm = forceNumeric ? "7" : sh < 48 ? "7" : "6";

    await worker.setParameters({
      tessedit_pageseg_mode: psm,
      tessedit_char_whitelist: forceNumeric ? "0123456789.,-%+₺$€/" : "",
      load_system_dawg: forceNumeric ? "0" : "1",
      load_freq_dawg: forceNumeric ? "0" : "1",
    });

    const avgConf = (lines) => {
      const ws = lines.flatMap((l) => l.words);
      return ws.length ? mean(ws.map((w) => w.c || 0)) : 0;
    };

    const c1 = renderCellCanvas(
      srcCanvas,
      sx,
      sy,
      sw,
      sh,
      stats,
      zoom1,
      pad1,
      false,
    );
    const { data: d1 } = await worker.recognize(c1);
    c1.width = c1.height = 0;
    let out = extractCellWords(
      d1,
      rect,
      sx,
      sy,
      sw,
      sh,
      zoom1,
      pad1,
      stats.isDarkBg,
    );
    const conf1 = avgConf(out);

    if (out.length === 0 || conf1 < 74) {
      const zoom2 = clamp(zoom1 * 1.2, 3.5, 6.0);
      const pad2 = 34;
      const c2 = renderCellCanvas(
        srcCanvas,
        sx,
        sy,
        sw,
        sh,
        stats,
        zoom2,
        pad2,
        true,
      );
      const { data: d2 } = await worker.recognize(c2);
      c2.width = c2.height = 0;
      const out2 = extractCellWords(
        d2,
        rect,
        sx,
        sy,
        sw,
        sh,
        zoom2,
        pad2,
        stats.isDarkBg,
      );
      if (out2.length && (out.length === 0 || avgConf(out2) >= conf1))
        out = out2;
    }

    return normalizeCellLines(out);
  }

  /* ======================================================================
     6) Türkçe Metin ve Rakam Bağlamsal Düzeltme
     ====================================================================== */
  function fixTurkishOcrWord(t) {
    let s = normTr(t);
    if (/^İl[s5]i$/i.test(s)) return "İlgi";
    if (/^Say[ıi1l]$/i.test(s) && /^S/.test(s)) return "Sayı";
    if (/^K[o0]nu$/i.test(s) && /^K/.test(s)) return "Konu";
    if (/^T\.?C\.?$/.test(s) && s.length <= 4) return "T.C.";
    // Kelime içinde sık yapılan rakam-harf karışıklıkları (yalnızca harf ağırlıklı kelimelerde)
    if (/[A-Za-zÇĞİÖŞÜçğıöşü]{3,}/.test(s) && !/\d{2,}/.test(s)) {
      s = s.replace(/([a-zçğıöşü])0([a-zçğıöşü])/g, "$1o$2");
      s = s.replace(/([A-ZÇĞİÖŞÜ])0([A-ZÇĞİÖŞÜ])/g, "$1O$2");
    }
    return s;
  }

  function normalizeDocumentLines(rawLines) {
    const allWords = [];
    (rawLines || []).forEach((ln, li) => {
      for (const w of ln.words || []) {
        const h = w.y1 - w.y0,
          ww = w.x1 - w.x0;
        if (h <= 0 || ww <= 0 || w.c < 22) continue;
        if (
          w.t.length <= 2 &&
          w.c < 45 &&
          !/^([a-zçğıöşü]\)|[0-9]{1,2}\.?|ve|de|da|bu|şu|o)$/i.test(w.t)
        )
          continue;
        if (/^[|¦_~`^•·]+$/.test(w.t)) continue;
        allWords.push({ ...w, t: fixTurkishOcrWord(w.t), h, li });
      }
    });
    if (allWords.length < 4) return rawLines;

    const medH = median(allWords.map((w) => w.h)) || 12;
    const filtered = allWords.filter(
      (w) => w.h <= medH * 2.8 && w.h >= medH * 0.4,
    );
    if (!filtered.length) return rawLines;

    const byLine = new Map();
    for (const w of filtered) {
      if (!byLine.has(w.li)) byLine.set(w.li, []);
      byLine.get(w.li).push(w);
    }

    const mkGroup = (ws) => ({
      words: ws,
      cy: mean(ws.map((w) => (w.y0 + w.y1) / 2)),
      h: median(ws.map((w) => w.h)),
      x0: Math.min(...ws.map((w) => w.x0)),
      x1: Math.max(...ws.map((w) => w.x1)),
    });

    const groups = [...byLine.values()]
      .map(mkGroup)
      .sort((a, b) => a.cy - b.cy);
    const merged = [];
    for (const g of groups) {
      let target = null;
      for (let i = merged.length - 1; i >= 0 && i >= merged.length - 6; i--) {
        const m = merged[i];
        if (g.cy - m.cy > medH * 2) break;
        if (Math.abs(m.cy - g.cy) > 0.5 * Math.max(m.h, g.h)) continue;
        const overlapX = Math.min(g.x1, m.x1) - Math.max(g.x0, m.x0);
        const minW = Math.min(g.x1 - g.x0, m.x1 - m.x0);
        const gapX = Math.max(g.x0 - m.x1, m.x0 - g.x1);
        if (
          overlapX <= Math.max(medH * 0.5, minW * 0.1) &&
          gapX <= medH * 4.5
        ) {
          target = m;
          break;
        }
      }
      if (target) {
        const n1 = target.words.length,
          n2 = g.words.length;
        target.cy = (target.cy * n1 + g.cy * n2) / (n1 + n2);
        target.words.push(...g.words);
        target.h = median(target.words.map((w) => w.h));
        target.x0 = Math.min(target.x0, g.x0);
        target.x1 = Math.max(target.x1, g.x1);
      } else merged.push(g);
    }

    merged.sort((a, b) => a.cy - b.cy);
    const cleanLines = [];
    for (const g of merged) {
      g.words.sort((a, b) => a.x0 - b.x0);
      const lineH = clamp(g.h, medH * 0.85, medH * 1.6);
      const y0 = g.cy - lineH / 2,
        y1 = g.cy + lineH / 2;
      cleanLines.push({ words: g.words.map((w) => ({ ...w, y0, y1 })) });
    }
    return cleanLines;
  }

  const looksNumeric = (s) => /^[\d.,+\-%₺$€\s/]+$/.test(s) && /\d/.test(s);
  const looksDigitConfusion = (s) =>
    /^[0-9OoQqIl|!iZzAaSsTtBb.,+\-%₺$€\s]{1,12}$/.test(s);

  function cleanNumericCell(raw, hasZeroDotCol, decLen, isDotDecimalTable) {
    let s = normTr(raw).trim();
    if (!s || s.includes("\n")) return s;
    s = s.replace(/^['"`“”.,:;?]+|['"`“”.,:;?]+$/g, "");
    if (/^[\d\s.,]+$/.test(s)) s = s.replace(/\s+/g, "");
    if (/[A-Za-z|!]/.test(s) && s.length <= 12) {
      const mapped = s
        .replace(/[OoQq]/g, "0")
        .replace(/[Iil|!]/g, "1")
        .replace(/[Zz]/g, "2")
        .replace(/[Aa]/g, "4")
        .replace(/[Ss]/g, "5")
        .replace(/[Tt]/g, "7")
        .replace(/[Bb]/g, "8")
        .replace(/[g]/g, "9");
      if (/^[\d.,+\-%₺$€]+$/.test(mapped)) s = mapped;
    }
    if (hasZeroDotCol && /^0\d{2,5}$/.test(s)) s = "0." + s.slice(1);
    else if (decLen > 0 && /^\d+$/.test(s) && s.length === decLen + 1) {
      s = s.slice(0, 1) + "." + s.slice(1);
    }
    if (isDotDecimalTable && /^[+-]?\d+\.\d+$/.test(s)) s = s.replace(".", ",");
    return s;
  }

  function refineModelTables(model) {
    if (!model || !model.blocks) return;
    for (const b of model.blocks) {
      if (b.type === "para" || !b.cells || !b.C) continue;
      let zeroDotCnt = 0,
        non3DotCnt = 0,
        commaDecCnt = 0;
      for (const cell of b.cells) {
        const t = (cell.text || "").trim();
        if (!t || t.includes("\n")) continue;
        if (/^[+-]?0\.\d+$/.test(t)) zeroDotCnt++;
        if (/^[+-]?\d+\.(\d{1,2}|\d{4,})$/.test(t)) non3DotCnt++;
        if (/^[+-]?\d+(?:\.\d{3})*,\d+$/.test(t)) commaDecCnt++;
      }
      const isDotDecimalTable =
        (zeroDotCnt >= 1 || non3DotCnt >= 2) && commaDecCnt === 0;

      for (let c = 0; c < b.C; c++) {
        const colCells = b.cells.filter(
          (cell) => cell.c === c && cell.text && cell.text.trim(),
        );
        const dataCells = colCells.filter(
          (cell) => cell.r > 0 || /\d/.test(cell.text),
        );
        if (dataCells.length < 2) continue;

        const texts = dataCells.map((cell) => cell.text.trim());
        const numOrConf = texts.filter(
          (s) => looksNumeric(s) || looksDigitConfusion(s),
        );
        const pureNums = texts.filter(looksNumeric);
        if (pureNums.length < 2 || numOrConf.length < dataCells.length * 0.4)
          continue;

        const hasZeroDotCol =
          pureNums.filter((s) => /^0[.,]\d+$/.test(s)).length >=
          pureNums.length * 0.35;
        const decLens = pureNums
          .map((s) => (s.match(/[.,](\d+)$/) || [])[1])
          .filter(Boolean)
          .map((d) => d.length);
        const decLen =
          decLens.length >= pureNums.length * 0.45
            ? Math.round(median(decLens))
            : 0;

        for (const cell of dataCells) {
          const orig = cell.text.trim();
          const fixed = cleanNumericCell(
            orig,
            hasZeroDotCol,
            decLen,
            isDotDecimalTable,
          );
          if (fixed && fixed !== orig) {
            cell.text = fixed;
            if (
              cell.linesRuns &&
              cell.linesRuns.length === 1 &&
              cell.linesRuns[0].length
            ) {
              cell.linesRuns = [[{ ...cell.linesRuns[0][0], text: fixed }]];
            }
          }
        }
      }
    }
  }

  function fallbackModel(cw, ch, scale, lines, font, mode) {
    const baseW = cw / scale,
      baseH = ch / scale;
    const allH = [];
    lines.forEach((l) => l.words.forEach((w) => allH.push(w.y1 - w.y0)));
    const refH = median(allH) || 10;
    const baseSize =
      font && font.size ? font.size : clamp(refH / scale / 0.72, 6, 24);
    const blocks = [];
    for (const ln of lines) {
      if (!ln.words.length) continue;
      const x0 = Math.min(...ln.words.map((w) => w.x0));
      const x1 = Math.max(...ln.words.map((w) => w.x1));
      const y0 = Math.min(...ln.words.map((w) => w.y0));
      const y1 = Math.max(...ln.words.map((w) => w.y1));
      blocks.push({
        type: "para",
        x0: x0 / scale,
        x1: x1 / scale,
        top: y0 / scale,
        bottom: y1 / scale,
        text: ln.words.map((w) => w.t).join(" "),
        runs: null,
        bold: false,
        italic: false,
        align: "left",
        firstLine: 0,
        pitch: ((y1 - y0) * 1.3) / scale,
        size: baseSize,
        color: null,
      });
    }
    blocks.sort((a, b) => a.top - b.top || a.x0 - b.x0);
    return {
      wPt: baseW,
      hPt: baseH,
      family: font && font.family ? font.family : "Arial",
      bold: false,
      italic: false,
      baseSize,
      blocks,
      mode,
    };
  }

  /* ======================================================================
     7) ANA GİRİŞ: scanImagePage (export.js entegrasyonu)
     ====================================================================== */
  async function scanImagePage(pg, opts, onStep) {
    const pe = root.PdfExport;
    if (!pe) throw new Error("PdfExport modülü bulunamadı.");
    if (typeof initSystemFonts === "function") {
      try {
        await initSystemFonts();
      } catch (_) {}
    }

    const page = await S.doc.getPage(pg.n);
    const rot = typeof rotOf === "function" ? rotOf(pg) : 0;
    const sc = ocrScale(pg, false);
    const vp = page.getViewport({ scale: sc, rotation: rot });

    const c = document.createElement("canvas");
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const cw = c.width,
      ch = c.height;
    const baseW = rot % 180 ? pg.h : pg.w;
    const k = cw / baseW;

    // 0) Kaynak analizi (Ekran görüntüsü mü, fotoğraf mı?)
    const srcInfo = classifyImageSource(
      ctx.getImageData(0, 0, cw, ch).data,
      cw,
      ch,
    );

    if (!srcInfo.isScreenshot) {
      if (!opts || opts.rectifyPhoto !== false) {
        try {
          const q = rectifyPhotoPage(ctx, cw, ch);
          if (q) onStep("Fotoğraf perspektifi düzeltildi");
        } catch (_) {}
      }
      stripDarkUiFrame(ctx, cw, ch);
      try {
        const leveled = deskewCanvas(c);
        if (leveled !== c) {
          ctx.drawImage(leveled, 0, 0);
          leveled.width = leveled.height = 0;
        }
      } catch (_) {}
    } else {
      stripDarkUiFrame(ctx, cw, ch);
    }

    // 1) Tablo ve metin alanlarını ayır
    onStep("Tablo ve metin bölgeleri ayrıştırılıyor");
    const img = ctx.getImageData(0, 0, cw, ch);
    const rulingOpts = {
      minH: Math.max(38, Math.round(cw * 0.055)),
      minV: Math.max(32, Math.round(ch * 0.055)),
      maxTh: Math.max(12, Math.round(Math.min(cw, ch) * 0.015)),
    };
    const tol = Math.max(5, Math.round(cw * 0.005));
    const gridOpts = {
      tol,
      minGapX: Math.max(22, Math.round(cw * 0.018)),
      minGapY: Math.max(15, Math.round(ch * 0.016)),
    };

    const tablesNormal = pe.findGridTables(
      pe.detectRuling(pe.buildDark(img.data, cw, ch, 212), cw, ch, rulingOpts),
      gridOpts,
    );
    const { hMask, vMask } = buildEdgeGridMasks(img.data, cw, ch);
    const edgeRuling = {
      h: pe.detectRuling(hMask, cw, ch, rulingOpts).h,
      v: pe.detectRuling(vMask, cw, ch, rulingOpts).v,
    };
    const tablesEdge = pe.findGridTables(edgeRuling, gridOpts);
    const scoreTables = (list) =>
      list.reduce((s, t) => s + (t.R >= 2 && t.C >= 2 ? t.R * t.C : 0), 0);
    const picked =
      scoreTables(tablesEdge) >= scoreTables(tablesNormal)
        ? tablesEdge
        : tablesNormal;
    let tables = filterNestedTables(picked).filter((t) => t.R >= 2 && t.C >= 2);

    let linelessGrid = false;
    let linelessRoi = null;
    if (tables.length && !(opts && opts.keepGiantCells)) {
      const kept = [];
      for (const t of tables) {
        let pseudo = false;
        for (const cell of t.cells) {
          const rect = {
            x0: t.xs[cell.c],
            x1: t.xs[cell.c + cell.cs],
            y0: t.ys[cell.r],
            y1: t.ys[cell.r + cell.rs],
          };
          if (cellHasAlignedGrid(img.data, cw, ch, rect)) {
            pseudo = true;
            linelessRoi = {
              x0: t.xs[0],
              x1: t.xs[t.xs.length - 1],
              y0: t.ys[0],
              y1: t.ys[t.ys.length - 1],
            };
            break;
          }
        }
        if (pseudo) linelessGrid = true;
        else kept.push(t);
      }
      tables = kept;
    }

    const worker = await getOcrWorker();
    const lines = [];

    if (!tables.length && linelessRoi) {
      const projTable = detectTableByProjection(img.data, cw, ch, linelessRoi);
      if (projTable) {
        tables = [projTable];
        onStep(`Çizgisiz tablo bulundu: ${projTable.R}×${projTable.C}`);
      }
    }

    if (tables.length) {
      const totalCells = tables.reduce((s, t) => s + t.cells.length, 0);
      let done = 0;
      for (const t of tables) {
        const cellMap = new Map();
        for (const cell of t.cells) {
          done++;
          if (done === 1 || done % 8 === 0 || done === totalCells) {
            onStep(`Tablo hücreleri okunuyor (${done}/${totalCells})`);
          }
          const rect = {
            x0: t.xs[cell.c],
            x1: t.xs[cell.c + cell.cs],
            y0: t.ys[cell.r],
            y1: t.ys[cell.r + cell.rs],
          };
          const cellLines = await recognizeCellPro(
            worker,
            c,
            ctx,
            rect,
            t.bordered !== false,
            false,
          );
          cellMap.set(cell, { rect, cellLines });
        }

        // Sayısal sütunlarda düşük güvenli veya harf karışmış hücreleri rakam moduyla yeniden oku
        for (let col = 0; col < t.C; col++) {
          const colCells = t.cells.filter(
            (cell) => cell.c === col && cell.r > 0,
          );
          let nonEmpty = 0,
            hasDigit = 0;
          for (const cell of colCells) {
            const txt = cellMap
              .get(cell)
              .cellLines.map((l) => l.words.map((w) => w.t).join(""))
              .join("")
              .trim();
            if (!txt) continue;
            nonEmpty++;
            if (/\d/.test(txt)) hasDigit++;
          }
          if (nonEmpty >= 2 && hasDigit / nonEmpty >= 0.55) {
            for (const cell of colCells) {
              const entry = cellMap.get(cell);
              const words = entry.cellLines.flatMap((l) => l.words);
              const txt = words
                .map((w) => w.t)
                .join("")
                .trim();
              const cellConf = words.length
                ? mean(words.map((w) => w.c || 0))
                : 0;
              if (
                !txt ||
                /[A-Za-zÇĞİÖŞÜçğıöşü]/.test(txt) ||
                cellConf < 80 ||
                /^0\d{4,}$/.test(txt)
              ) {
                const retry = await recognizeCellPro(
                  worker,
                  c,
                  ctx,
                  entry.rect,
                  t.bordered !== false,
                  true,
                );
                if (retry.length) entry.cellLines = retry;
              }
            }
          }
        }
        for (const entry of cellMap.values()) lines.push(...entry.cellLines);
      }

      await worker.setParameters({
        tessedit_pageseg_mode: "3",
        tessedit_char_whitelist: "",
        load_system_dawg: "1",
        load_freq_dawg: "1",
      });

      // Tablo dışındaki metinleri oku
      const outside = document.createElement("canvas");
      outside.width = cw;
      outside.height = ch;
      const octx = outside.getContext("2d", { willReadFrequently: true });
      octx.drawImage(c, 0, 0);
      octx.fillStyle = "#ffffff";
      for (const t of tables) {
        octx.fillRect(
          t.xs[0] - tol,
          t.ys[0] - tol,
          t.xs[t.xs.length - 1] - t.xs[0] + tol * 2,
          t.ys[t.ys.length - 1] - t.ys[0] + tol * 2,
        );
      }
      const oStats = analyzeCellStats(
        octx.getImageData(0, 0, cw, ch).data,
        cw,
        ch,
      );
      if (oStats.hasInk) {
        onStep("Tablo dışı metinler okunuyor");
        const { canvas: cleanOut, scale: outScale } =
          prepareCleanDocumentCanvas(outside, srcInfo.isScreenshot);
        const { data } = await worker.recognize(cleanOut);
        const outH = cleanOut.height;
        cleanOut.width = cleanOut.height = 0;
        lines.push(
          ...normalizeDocumentLines(
            localWordsFromTesseract(data, outH, 1 / outScale),
          ),
        );
      }
      outside.width = outside.height = 0;
    } else {
      // Tablo çizgisi yok: Tüm sayfayı oku, çizgisiz tabloları export.js'in detectBorderless motoru ayırsın
      onStep("Metin ve çizgisiz tablolar okunuyor (OCR)");
      const { canvas: cleanDoc, scale: upScale } = prepareCleanDocumentCanvas(
        c,
        srcInfo.isScreenshot,
      );
      const cleanH = cleanDoc.height;
      const { data } = await worker.recognize(cleanDoc);
      cleanDoc.width = cleanDoc.height = 0;
      const rawDocLines = localWordsFromTesseract(data, cleanH, 1 / upScale);
      lines.push(...normalizeDocumentLines(rawDocLines));
    }

    // 2) Font ve renk eşleme
    onStep("Yazı tipi ve yerleşim çözümleniyor");
    let font = null;
    try {
      const sample = [];
      lines.forEach((l) =>
        l.words.forEach((w) =>
          sample.push({ t: w.t, w: (w.x1 - w.x0) / cw, c: w.c }),
        ),
      );
      const m = await matchFontByWidths(sample, baseW);
      if (m) {
        const fam = pe.pickSafeTurkishFont
          ? pe.pickSafeTurkishFont(m.family)
          : m.family;
        font = { family: fam, size: m.size, bold: m.bold, italic: m.italic };
      }
    } catch (_) {}

    const inkAt = (x0, y0, x1, y1) => {
      try {
        const [r, g, b] = sampleInkRgbFromCtx(ctx, cw, ch, x0, y0, x1, y1);
        return 0.299 * r + 0.587 * g + 0.114 * b < 85
          ? null
          : rgbToHex([r, g, b]);
      } catch (_) {
        return null;
      }
    };
    const fillAt = (x0, y0, x1, y1) => {
      try {
        const w = x1 - x0,
          h = y1 - y0;
        const insX = Math.max(6, Math.min(14, Math.floor(w * 0.15)));
        const insY = Math.max(5, Math.min(12, Math.floor(h * 0.2)));
        if (w < insX * 2.5 || h < insY * 2.5) return null;
        const pts = [
          [x0 + insX, y0 + insY],
          [x1 - insX, y0 + insY],
          [x0 + insX, y1 - insY],
          [x1 - insX, y1 - insY],
        ];
        const rs = [],
          gs = [],
          bs = [];
        for (const [x, y] of pts) {
          const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
          rs.push(d[0]);
          gs.push(d[1]);
          bs.push(d[2]);
        }
        const spread = Math.max(
          Math.max(...rs) - Math.min(...rs),
          Math.max(...gs) - Math.min(...gs),
          Math.max(...bs) - Math.min(...bs),
        );
        if (spread > 28) return null;
        const r = median(rs),
          g = median(gs),
          b = median(bs);
        if (r > 235 && g > 235 && b > 235) return null;
        return rgbToHex([r, g, b]);
      } catch (_) {
        return null;
      }
    };

    const analyzeOpts = tables.length
      ? opts
      : { ...opts, borderless: opts.borderless !== false, singleColumn: false };

    let model = null;
    try {
      model = pe.analyzePage({
        cw,
        ch,
        scale: k,
        lines,
        tables,
        opts: analyzeOpts,
        font,
        inkAt,
        fillAt,
        mode: srcInfo.isScreenshot ? "screenshot-ocr-pro" : "photo-ocr-pro",
      });
    } catch (e) {
      console.warn("analyzePage başarısız, fallback kullanılıyor:", e);
      model = null;
    }

    if (!model || !model.blocks || !model.blocks.length) {
      model = fallbackModel(cw, ch, k, lines, font, "image-ocr-pro");
    }

    // 3) DÜZELTİLMİŞ 2. GEÇİŞ: export.js'in b.cols / b.rows koordinatları üzerinden sayısal sütun düzeltme
    if (model && model.blocks) {
      for (const b of model.blocks) {
        if (b.type === "para" || !b.cells || !b.C || !b.cols || !b.rows)
          continue;
        for (let col = 0; col < b.C; col++) {
          const colCells = b.cells.filter(
            (cell) => cell.c === col && cell.r > 0,
          );
          const withText = colCells.filter((cell) => (cell.text || "").trim());
          const withDigit = withText.filter((cell) => /\d/.test(cell.text));
          if (withText.length < 2 || withDigit.length / withText.length < 0.45)
            continue;

          for (const cell of colCells) {
            const orig = (cell.text || "").trim();
            if (orig && !/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(orig)) continue;
            const rect = {
              x0: b.cols[cell.c] * k,
              x1: b.cols[cell.c + (cell.cs || 1)] * k,
              y0: b.rows[cell.r] * k,
              y1: b.rows[cell.r + (cell.rs || 1)] * k,
            };
            const retry = await recognizeCellPro(
              worker,
              c,
              ctx,
              rect,
              false,
              true,
            );
            const fixed = retry
              .map((l) => l.words.map((w) => w.t).join(""))
              .join("")
              .trim();
            if (fixed) {
              cell.text = fixed;
              if (
                cell.linesRuns &&
                cell.linesRuns.length === 1 &&
                cell.linesRuns[0].length
              ) {
                cell.linesRuns = [[{ ...cell.linesRuns[0][0], text: fixed }]];
              }
            }
          }
        }
      }
      await worker.setParameters({
        tessedit_pageseg_mode: "3",
        tessedit_char_whitelist: "",
        load_system_dawg: "1",
        load_freq_dawg: "1",
      });
    }

    if (!opts || opts.fixNumbers !== false) refineModelTables(model);

    model.n = pg.n;
    c.width = c.height = 0;
    return model;
  }

  const api = {
    scanImagePage,
    classifyImageSource,
    prepareCleanDocumentCanvas,
    normalizeDocumentLines,
    filterNestedTables,
    findPaperQuad,
    warpQuadToBBox,
    cellHasAlignedGrid,
    refineModelTables,
    fallbackModel,
    detectTableByProjection,
    localWordsFromTesseract,
  };

  root.ImageOcrPro = api;
  root.ImageExport = { scanImagePage };
})(typeof globalThis !== "undefined" ? globalThis : this);
