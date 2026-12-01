/* ---------- Gelişmiş Görsel Tarama ve Dönüştürme Motoru (image-ocr-pro.js) ----------
   Ayrı modül: Resmi yazılar (filigran + renkli logo temizleme, çekirdek korumalı kontrast,
   keskinleştirme, satır/punto normalizasyonu) ve web/ekran görüntüsü tabloları (koyu başlık
   ters çevirme, ikon eleme, silik kenarlık tespiti, tek karakter yeniden deneme, sütun düzeltme)
   için optimize edilmiştir.
   export.js ile tam uyumludur (root.ImageExport.scanImagePage olarak otomatik bağlanır).
------------------------------------------------------------------------------------------ */
(function (root) {
  "use strict";

  const median = (a) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  const normTr = (s) =>
    String(s == null ? "" : s)
      .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, "")
      .normalize("NFC");

  /* ======================================================================
     1) Görüntü Ön İşleme Yardımcıları
     ====================================================================== */

  /* Koyu ekran görüntüsü çerçevesini / masa-tarayıcı kenarlarını temizle */
  function stripDarkUiFrame(ctx, cw, ch) {
    const data = ctx.getImageData(0, 0, cw, ch).data;
    const lumAt = (x, y) => {
      const p = (y * cw + x) * 4;
      return (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
    };

    let edgeTotal = 0;
    let edgeDark = 0;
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

    // Gölgeli kağıt piksellerini (lum > 115) yakala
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

    // Kağıt kenarındaki gölge/kıvrım şeridini temizlemek için küçük iç pay ekle
    const padX = Math.round((x1 - x0) * 0.015);
    const padY = Math.round((y1 - y0) * 0.012);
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

  /* Hafif 3x3 keskinleştirme (Unsharp Mask) — düşük çözünürlüklü ekran görüntüleri için */
  function sharpenGrayscale(imgData, amount = 0.45) {
    const w = imgData.width;
    const h = imgData.height;
    const d = imgData.data;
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

  /* Otsu eşik değeri (tek karakter / zorlu hücre yeniden denemesi için) */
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
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) {
        maxVar = between;
        bestT = t;
      }
    }
    return bestT;
  }

  /* ---------- Fotoğraf Eğikliğini (-6° ile +6° arası) Otomatik Tespit Et ve Düzelt ---------- */
  function deskewCanvas(srcCanvas) {
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;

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
      const sin = Math.sin(rad);
      const cos = Math.cos(rad);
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

    let bestDeg = 0;
    let bestScore = -1;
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

  /* ======================================================================
     2) Düz Belge (Fotoğraf + Ekran Görüntüsü) İçin Yerel Zemin Normalizasyonu
     ====================================================================== */
  function prepareCleanDocumentCanvas(srcCanvas) {
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;

    const upScale = sw < 1600 ? Math.min(1.8, 1900 / Math.max(1, sw)) : 1.0;
    const cw = Math.round(sw * upScale);
    const ch = Math.round(sh * upScale);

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

    const lum = new Uint8Array(n);
    const sat = new Uint8Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r = d[p],
        g = d[p + 1],
        b = d[p + 2];
      lum[i] = (r * 299 + g * 587 + b * 114) / 1000;
      sat[i] = Math.max(r, g, b) - Math.min(r, g, b);
    }

    // Integral Image (Toplam Alan Tablosu) ile hızlı yerel ortalama arka plan hesabı
    const W1 = cw + 1;
    const integ = new Float64Array(W1 * (ch + 1));
    for (let y = 0; y < ch; y++) {
      let rowSum = 0;
      const rOff = y * cw;
      const iCur = (y + 1) * W1;
      const iPrv = y * W1;
      for (let x = 0; x < cw; x++) {
        rowSum += lum[rOff + x];
        integ[iCur + x + 1] = integ[iPrv + x + 1] + rowSum;
      }
    }

    // Pencere yarıçapı: ince metni öne çıkarır, kalın filigranı yerel zemine yedirir
    const win = Math.max(
      14,
      Math.min(28, Math.round(Math.min(cw, ch) * 0.016)),
    );

    // 1. Geçiş: diff dağılımını örnekle ve filigran üst sınırını dinamik tahmin et
    const diffs = new Float32Array(n);
    const sampleDiffs = [];
    for (let y = 0; y < ch; y++) {
      const y0 = Math.max(0, y - win);
      const y1 = Math.min(ch - 1, y + win);
      const row = y * cw;
      const iY0 = y0 * W1;
      const iY1 = (y1 + 1) * W1;

      for (let x = 0; x < cw; x++) {
        const i = row + x;
        const x0 = Math.max(0, x - win);
        const x1 = Math.min(cw - 1, x + win);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          integ[iY1 + x1 + 1] -
          integ[iY0 + x1 + 1] -
          integ[iY1 + x0] +
          integ[iY0 + x0];
        const diff = sum / area - lum[i];
        diffs[i] = diff;
        if ((i & 15) === 0 && diff > 12) sampleDiffs.push(diff);
      }
    }

    sampleDiffs.sort((a, b) => a - b);
    const p90 = sampleDiffs.length
      ? sampleDiffs[Math.floor(sampleDiffs.length * 0.9)]
      : 45;
    const cutDiff = clamp(Math.round(p90 * 0.42), 18, 34);
    const gain = 255 / Math.max(18, p90 - cutDiff);

    // 2. Geçiş: Gölge ve filigranı beyaza çek, gerçek metni net bırak
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      if (sat[i] > 50 && lum[i] > 45) {
        d[p] = d[p + 1] = d[p + 2] = 255;
        d[p + 3] = 255;
        continue;
      }

      const diff = diffs[i];
      let v;
      if (diff <= cutDiff) {
        v = 255;
      } else {
        v = clamp(Math.round(255 - (diff - cutDiff) * gain), 0, 255);
      }
      d[p] = d[p + 1] = d[p + 2] = v;
      d[p + 3] = 255;
    }

    sharpenGrayscale(img, 0.35);
    ctx.putImageData(img, 0, 0);
    return { canvas: out, scale: upScale };
  }

  /* ======================================================================
     3) Tablo Izgarası Tespiti (Silik Web Çizgileri + Dış Çerçeve Eleme)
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
      const up1 = (y - 1) * cw;
      const up2 = (y - 2) * cw;
      const dn2 = (y + 2) * cw;

      for (let x = 2; x < cw - 2; x++) {
        const i = row + x;
        const v = lum[i];

        const u2 = lum[up2 + x];
        const d2 = lum[dn2 + x];
        if (
          (u2 - v >= 7 && d2 - v >= 7) ||
          (Math.abs(v - lum[up1 + x]) >= 30 &&
            Math.abs(lum[up1 + x] - u2) <= 10)
        ) {
          hMask[i] = 1;
        }

        const l1 = lum[i - 1];
        const l2 = lum[i - 2];
        const r2 = lum[i + 2];
        if (
          (l2 - v >= 7 && r2 - v >= 7) ||
          (v - l2 >= 15 && v - r2 >= 15) ||
          (Math.abs(v - l1) >= 30 && Math.abs(l1 - l2) <= 10)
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

  /* ======================================================================
     4) Gelişmiş Hücre OCR (Koyu Başlık Ters Çevirme + İkon Eleme + Yeniden Deneme)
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

    let fgCount = 0;
    let colorFgCount = 0;
    let minLum = 255;
    let maxLum = 0;
    const step = Math.max(1, Math.floor((sw * sh) / 800));

    for (let i = 0; i < data.length; i += 4 * step) {
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      const l = (r * 299 + g * 587 + b * 114) / 1000;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (l < minLum) minLum = l;
      if (l > maxLum) maxLum = l;

      const isFg = isDarkBg ? l > bgLum + 35 : l < bgLum - 35;
      if (isFg) {
        fgCount++;
        if (sat > 65) colorFgCount++;
      }
    }

    const isIconOnly =
      !isDarkBg &&
      fgCount >= 4 &&
      colorFgCount / fgCount > 0.72 &&
      sw < sh * 1.9;
    return {
      bgLum,
      isDarkBg,
      hasInk: fgCount >= 3,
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
        const hi = Math.max(200, stats.bgLum - 8);
        const lo = Math.min(90, stats.minLum);
        const norm = clamp((g - lo) / Math.max(40, hi - lo), 0, 1);
        g = Math.round(norm * 255);
      }
      gray[i] = g;
      d[p] = d[p + 1] = d[p + 2] = g;
      d[p + 3] = 255;
    }

    if (binarize) {
      const thr = clamp(otsuThreshold(gray), 100, 210);
      for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
        const v = gray[i] < thr ? 0 : 255;
        d[p] = d[p + 1] = d[p + 2] = v;
      }
    } else {
      sharpenGrayscale(img, 0.45);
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
        if (!isDarkBg && t.length <= 2 && conf < 30 && !/^\d+$/.test(t))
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

  async function recognizeCellPro(worker, srcCanvas, srcCtx, rect) {
    const rw = rect.x1 - rect.x0;
    const rh = rect.y1 - rect.y0;
    const insX = Math.max(2, Math.min(5, Math.round(rw * 0.04)));
    const insY = Math.max(2, Math.min(4, Math.round(rh * 0.07)));
    const sx = Math.max(0, Math.floor(rect.x0 + insX));
    const sy = Math.max(0, Math.floor(rect.y0 + insY));
    const sw = Math.floor(rect.x1 - insX) - sx;
    const sh = Math.floor(rect.y1 - insY) - sy;
    if (sw < 4 || sh < 4) return [];

    const srcData = srcCtx.getImageData(sx, sy, sw, sh).data;
    const stats = analyzeCellStats(srcData, sw, sh);
    if (!stats.hasInk || stats.isIconOnly) return [];

    const zoom1 = sh < 42 ? 3.0 : 2.2;
    const pad1 = 22;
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

    if (!out.length) {
      const zoom2 = sh < 42 ? 4.0 : 3.0;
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
      out = extractCellWords(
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
    }

    return normalizeCellLines(out);
  }

  function normalizeCellLines(rawLines) {
    const words = [];
    for (const ln of rawLines) {
      for (const w of ln.words) words.push(w);
    }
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
      } else {
        groups.push({ cy, words: [w] });
      }
    }
    groups.sort((a, b) => a.cy - b.cy);
    return groups.map((g) => {
      g.words.sort((a, b) => a.x0 - b.x0);
      return { words: g.words };
    });
  }

  /* ======================================================================
     5) Düz Belge Satır & Punto Normalizasyonu ve Türkçe OCR Düzeltmeleri
     ====================================================================== */
  function wordsFromTesseract(data, ch, invScale = 1) {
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
        const hRatio = (y1 - y0) / ch;

        if (conf < 32) continue;
        if (hRatio > 0.06) continue;
        if (
          t.length === 1 &&
          conf < 50 &&
          !/^[\d\-–:.,;()/%a-zçğıöşü]$/i.test(t)
        )
          continue;

        ws.push({ t, x0, y0, x1, y1, c: conf });
      }
      if (ws.length) lines.push({ words: ws });
    }
    return lines;
  }

  function fixCommonTurkishWord(t) {
    if (/^İl[s5]i$/i.test(t)) return "İlgi";
    if (/^Say[ıi1l]$/i.test(t) && /^S/.test(t)) return "Sayı";
    if (/^K[o0]nu$/i.test(t) && /^K/.test(t)) return "Konu";
    if (/^T\.?C\.?$/.test(t) && t.length <= 4) return "T.C.";
    return t;
  }

  function normalizeDocumentLines(rawLines) {
    const allWords = [];
    for (const ln of rawLines || []) {
      for (const w of ln.words || []) {
        const h = w.y1 - w.y0;
        const ww = w.x1 - w.x0;
        if (h <= 0 || ww <= 0) continue;

        if (w.c < 38) continue;
        if (
          w.t.length <= 2 &&
          w.c < 68 &&
          !/^([a-e]\)|[0-9]{1,2}\.?|ve|de|da|bu|şu|o)$/i.test(w.t)
        ) {
          continue;
        }
        if (/^[|¦_~`^•·]+$/.test(w.t)) continue;

        allWords.push({ ...w, t: fixCommonTurkishWord(w.t), h });
      }
    }
    if (allWords.length < 4) return rawLines;

    const medH = median(allWords.map((w) => w.h)) || 12;

    // Anormal büyük (filigran/logo) veya aşırı küçük blokları ele
    const filtered = allWords.filter(
      (w) => w.h <= medH * 2.1 && w.h >= medH * 0.45,
    );
    if (!filtered.length) return rawLines;

    // Dikey merkeze göre satır gruplama (hafif kıvrım/perspektif toleransı: 0.75 * medH)
    filtered.sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1) || a.x0 - b.x0);
    const grouped = [];
    for (const w of filtered) {
      const cy = (w.y0 + w.y1) / 2;
      let hit = null,
        bestDist = Infinity;
      for (const g of grouped) {
        const dist = Math.abs(cy - g.cy);
        if (dist <= medH * 0.75 && dist < bestDist) {
          bestDist = dist;
          hit = g;
        }
      }
      if (hit) {
        hit.words.push(w);
        hit.cy = (hit.cy * (hit.words.length - 1) + cy) / hit.words.length;
      } else {
        grouped.push({ cy, words: [w] });
      }
    }

    grouped.sort((a, b) => a.cy - b.cy);

    const cleanLines = [];
    for (const g of grouped) {
      g.words.sort((a, b) => a.x0 - b.x0);

      // Tek kelimelik, çok kısa ve düşük güvenli satırları (filigran parçası) at
      if (
        g.words.length === 1 &&
        g.words[0].t.length <= 3 &&
        g.words[0].c < 78 &&
        !/^(Hk\.?|T\.C\.?|İlgi|Sayı|Konu)$/i.test(g.words[0].t)
      ) {
        continue;
      }

      // Satır içi tüm kelimelerin dikey hizasını ve yüksekliğini tek tip yap
      const lineH = clamp(
        median(g.words.map((w) => w.h)),
        medH * 0.85,
        medH * 1.25,
      );
      const y0 = g.cy - lineH / 2;
      const y1 = g.cy + lineH / 2;

      const alignedWords = g.words.map((w) => ({
        ...w,
        y0,
        y1,
      }));

      cleanLines.push({ words: alignedWords });
    }

    return cleanLines;
  }

  /* ======================================================================
     6) Sütun Bazlı Tablo Veri Temizleme (Sayı, Tek Rakam, Kesir Ayracı)
     ====================================================================== */
  const looksNumeric = (s) => /^[\d.,+\-%₺$€\s]+$/.test(s) && /\d/.test(s);
  const looksDigitConfusion = (s) =>
    /^[0-9OoQqIl|!iZzAaSsTtBb.,+\-\s]{1,10}$/.test(s);

  function cleanNumericCell(raw, hasZeroDotCol, decLen, isDotDecimalTable) {
    let s = String(raw || "").trim();
    if (!s || s.includes("\n")) return s;
    s = s.replace(/^['"`“”.,:;?]+|['"`“”.,:;?]+$/g, "");
    if (/^[\d\s.,]+$/.test(s)) s = s.replace(/\s+/g, "");

    if (/[A-Za-z|!]/.test(s) && s.length <= 10) {
      const mapped = s
        .replace(/[OoQq]/g, "0")
        .replace(/[Iil|!]/g, "1")
        .replace(/[Zz]/g, "2")
        .replace(/[Aa]/g, "4")
        .replace(/[Ss]/g, "5")
        .replace(/[Tt]/g, "7")
        .replace(/[Bb]/g, "8")
        .replace(/[g]/g, "9");
      if (/^[\d.,+\-]+$/.test(mapped)) s = mapped;
    }

    if (hasZeroDotCol && /^0\d{2,5}$/.test(s)) {
      s = "0." + s.slice(1);
    } else if (decLen > 0 && /^\d+$/.test(s) && s.length === decLen + 1) {
      s = s.slice(0, 1) + "." + s.slice(1);
    }

    if (isDotDecimalTable && /^[+-]?\d+\.\d+$/.test(s)) {
      s = s.replace(".", ",");
    }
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
        if (pureNums.length < 2 || numOrConf.length < dataCells.length * 0.6)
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

  /* ======================================================================
     7) Ana Giriş Noktası: scanImagePage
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

    const cw = c.width;
    const ch = c.height;
    const baseW = rot % 180 ? pg.h : pg.w;
    const k = cw / baseW;

    // 1) Koyu ekran görüntüsü / masa çerçevesini temizle
    stripDarkUiFrame(ctx, cw, ch);

    // 2) Tablo çizgilerini hem normal hem silik-kenar maskesiyle tara
    onStep("Görselde tablo ve metin alanları ayrıştırılıyor");
    const img = ctx.getImageData(0, 0, cw, ch);
    const rulingOpts = {
      minH: Math.max(40, Math.round(cw * 0.06)),
      minV: Math.max(36, Math.round(ch * 0.06)),
      maxTh: Math.max(12, Math.round(Math.min(cw, ch) * 0.015)),
    };
    const tol = Math.max(5, Math.round(cw * 0.005));
    const gridOpts = {
      tol,
      minGapX: Math.max(24, Math.round(cw * 0.02)),
      minGapY: Math.max(16, Math.round(ch * 0.018)),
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
    const tables = filterNestedTables(picked);

    const worker = await getOcrWorker();
    const lines = [];

    if (tables.length) {
      const totalCells = tables.reduce((s, t) => s + t.cells.length, 0);
      let done = 0;
      for (const t of tables) {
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
          const cellLines = await recognizeCellPro(worker, c, ctx, rect);
          lines.push(...cellLines);
        }
      }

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
        const oImg = octx.getImageData(0, 0, cw, ch);
        const od = oImg.data;
        for (let y = 0; y < ch; y++) {
          let darkCnt = 0;
          const row = y * cw;
          for (let x = 0; x < cw; x += 4) {
            const p = (row + x) * 4;
            if ((od[p] * 299 + od[p + 1] * 587 + od[p + 2] * 114) / 1000 < 135)
              darkCnt++;
          }
          if (darkCnt > (cw / 4) * 0.42) {
            for (let x = 0; x < cw; x++) {
              const p = (row + x) * 4;
              od[p] = 255 - od[p];
              od[p + 1] = 255 - od[p + 1];
              od[p + 2] = 255 - od[p + 2];
            }
          }
        }
        octx.putImageData(oImg, 0, 0);
        const { data } = await worker.recognize(outside);
        lines.push(...wordsFromTesseract(data, ch, 1));
      }
      outside.width = outside.height = 0;
    } else {
      // Tablosuz düz belge: önce eğimi düzelt, sonra zemin temizle ve OCR uygula
      onStep("Sayfa hizalanıyor ve metin okunuyor (OCR)");
      const leveled = deskewCanvas(c);
      const { canvas: cleanDoc, scale: upScale } =
        prepareCleanDocumentCanvas(leveled);
      if (leveled !== c) leveled.width = leveled.height = 0;
      const { data } = await worker.recognize(cleanDoc);
      cleanDoc.width = cleanDoc.height = 0;
      const rawDocLines = wordsFromTesseract(data, ch, 1 / upScale);
      lines.push(...normalizeDocumentLines(rawDocLines));
    }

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
        const w = x1 - x0;
        const h = y1 - y0;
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

    // Tablosuz düz belgelerde çizgisiz tablo algılamasını ve satır içi sütun bölmeyi kapat
    const analyzeOpts = tables.length
      ? opts
      : { ...opts, borderless: false, singleColumn: true };

    const model = pe.analyzePage({
      cw,
      ch,
      scale: k,
      lines,
      tables,
      opts: analyzeOpts,
      font,
      inkAt,
      fillAt,
      mode: "image-ocr-pro",
    });
    refineModelTables(model);
    model.n = pg.n;
    c.width = c.height = 0;
    return model;
  }

  const api = {
    scanImagePage,
    prepareCleanDocumentCanvas,
    normalizeDocumentLines,
    filterNestedTables,
  };

  root.ImageOcrPro = api;
  root.ImageExport = { scanImagePage };
})(typeof globalThis !== "undefined" ? globalThis : this);
