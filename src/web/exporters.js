/* Outils d'export autonomes : ZIP (sans compression), PDF (images sans perte),
   enregistrement de fichiers (navigateur ou application Windows). */
(function (global) {
  "use strict";

  /* ---------- Octets ---------- */
  function asciiBytes(s) {
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  }
  function utf8(s) { return new TextEncoder().encode(s); }
  function concat(chunks) {
    var len = 0, i;
    for (i = 0; i < chunks.length; i++) len += chunks[i].length;
    var out = new Uint8Array(len), pos = 0;
    for (i = 0; i < chunks.length; i++) { out.set(chunks[i], pos); pos += chunks[i].length; }
    return out;
  }
  function bytesToBase64(bytes) {
    var s = "", CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  function dataUrlToBytes(url) {
    var b = atob(url.slice(url.indexOf(",") + 1)), out = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  function canvasToPngBytes(canvas) { return dataUrlToBytes(canvas.toDataURL("image/png")); }

  /* ---------- CRC32 ---------- */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /* ---------- ZIP (méthode « stockée ») ---------- */
  function makeZip(files) { // files: [{name, data: Uint8Array}]
    var local = [], central = [], offset = 0;
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    var used = {};
    files.forEach(function (f) {
      var name = f.name, n = 2;
      while (used[name.toLowerCase()]) {
        var dot = f.name.lastIndexOf(".");
        name = f.name.slice(0, dot) + " (" + (n++) + ")" + f.name.slice(dot);
      }
      used[name.toLowerCase()] = true;
      var nameBytes = utf8(name), crc = crc32(f.data), size = f.data.length;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint16(8, 0, true); h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true);
      h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true);
      h.setUint16(26, nameBytes.length, true); h.setUint16(28, 0, true);
      local.push(new Uint8Array(h.buffer), nameBytes, f.data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dosTime, true);
      c.setUint16(14, dosDate, true); c.setUint32(16, crc, true); c.setUint32(20, size, true);
      c.setUint32(24, size, true); c.setUint16(28, nameBytes.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), nameBytes);
      offset += 30 + nameBytes.length + size;
    });
    var centralBytes = concat(central);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, centralBytes.length, true); e.setUint32(16, offset, true);
    return concat(local.concat([centralBytes, new Uint8Array(e.buffer)]));
  }

  /* ---------- Compression zlib (pour le PDF) ---------- */
  function deflate(bytes) {
    if (typeof CompressionStream === "undefined") return Promise.resolve(null);
    var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  /* ---------- PDF ---------- */
  function num(v) { return (Math.round(v * 1000) / 1000).toString(); }

  function PdfDoc() {
    this.images = [];   // {canvas}
    this.imageKeys = {};
    this.pages = [];    // {w, h, items:[{img,x,y,w,h}], rects:[{x,y,w,h}]}
  }
  /* Ajoute une image (canvas) et renvoie son numéro. key permet de réutiliser une image identique. */
  PdfDoc.prototype.addImage = function (canvas, key) {
    if (key != null && this.imageKeys.hasOwnProperty(key)) return this.imageKeys[key];
    this.images.push(canvas);
    var idx = this.images.length - 1;
    if (key != null) this.imageKeys[key] = idx;
    return idx;
  };
  /* Dimensions en points (1 pt = 1/72 pouce), origine en haut à gauche. */
  PdfDoc.prototype.addPage = function (w, h) {
    var p = { w: w, h: h, items: [], rects: [] };
    this.pages.push(p);
    return p;
  };
  PdfDoc.prototype.build = function () {
    var self = this;
    var imgData = this.images.map(function (cv) {
      var ctx = cv.getContext("2d"), d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      var rgb = new Uint8Array(cv.width * cv.height * 3);
      for (var i = 0, j = 0; i < d.length; i += 4, j += 3) {
        var a = d[i + 3] / 255; // transparence -> fond blanc
        rgb[j] = d[i] * a + 255 * (1 - a);
        rgb[j + 1] = d[i + 1] * a + 255 * (1 - a);
        rgb[j + 2] = d[i + 2] * a + 255 * (1 - a);
      }
      return { w: cv.width, h: cv.height, rgb: rgb };
    });
    return Promise.all(imgData.map(function (im) { return deflate(im.rgb); })).then(function (compressed) {
      var objs = []; // contenu de chaque objet (index 0 = objet 1)
      function add(content) { objs.push(content); return objs.length; }
      var catalogId = add(null), pagesId = add(null);
      var imgIds = imgData.map(function (im, i) {
        var data = compressed[i] || im.rgb;
        var dict = "<< /Type /XObject /Subtype /Image /Width " + im.w + " /Height " + im.h +
          " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length " + data.length +
          (compressed[i] ? " /Filter /FlateDecode" : "") + " >>\nstream\n";
        return add(concat([asciiBytes(dict), data, asciiBytes("\nendstream")]));
      });
      var pageIds = self.pages.map(function (p) {
        var ops = [];
        p.items.forEach(function (it) {
          ops.push("q " + num(it.w) + " 0 0 " + num(it.h) + " " + num(it.x) + " " + num(p.h - it.y - it.h) + " cm /Im" + it.img + " Do Q");
        });
        if (p.rects.length) {
          ops.push("q 0.6 G 0.4 w [2 2] 0 d");
          p.rects.forEach(function (r) { ops.push(num(r.x) + " " + num(p.h - r.y - r.h) + " " + num(r.w) + " " + num(r.h) + " re S"); });
          ops.push("Q");
        }
        var stream = ops.join("\n");
        var contentId = add(asciiBytes("<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream"));
        var used = {};
        p.items.forEach(function (it) { used[it.img] = true; });
        var xo = Object.keys(used).map(function (k) { return "/Im" + k + " " + imgIds[k] + " 0 R"; }).join(" ");
        return add(asciiBytes("<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + num(p.w) + " " + num(p.h) +
          "] /Resources << /XObject << " + xo + " >> >> /Contents " + contentId + " 0 R >>"));
      });
      objs[catalogId - 1] = asciiBytes("<< /Type /Catalog /Pages " + pagesId + " 0 R >>");
      objs[pagesId - 1] = asciiBytes("<< /Type /Pages /Kids [" + pageIds.map(function (id) { return id + " 0 R"; }).join(" ") +
        "] /Count " + pageIds.length + " >>");
      var chunks = [asciiBytes("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")], pos = chunks[0].length, offsets = [];
      objs.forEach(function (o, i) {
        offsets.push(pos);
        var head = asciiBytes((i + 1) + " 0 obj\n"), tail = asciiBytes("\nendobj\n");
        chunks.push(head, o, tail);
        pos += head.length + o.length + tail.length;
      });
      var xref = "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" +
        offsets.map(function (o) { return ("0000000000" + o).slice(-10) + " 00000 n \n"; }).join("") +
        "trailer\n<< /Size " + (objs.length + 1) + " /Root " + catalogId + " 0 R /Info << /Producer (Generateur de codes-barres) >> >>\nstartxref\n" + pos + "\n%%EOF\n";
      chunks.push(asciiBytes(xref));
      return concat(chunks);
    });
  };

  /* ---------- Enregistrement ---------- */
  function isDesktopApp() { return !!(global.chrome && global.chrome.webview); }

  var pendingSaves = {}, saveSeq = 0;
  if (isDesktopApp()) {
    global.chrome.webview.addEventListener("message", function (ev) {
      var m = ev.data;
      if (m && m.type === "saveResult" && pendingSaves[m.id]) {
        pendingSaves[m.id](m);
        delete pendingSaves[m.id];
      }
    });
  }

  /* Enregistre des octets dans un fichier. Renvoie une promesse : {ok, path?, cancelled?} */
  function saveBytes(bytes, filename, mime) {
    if (isDesktopApp()) {
      return new Promise(function (resolve) {
        var id = ++saveSeq;
        pendingSaves[id] = resolve;
        global.chrome.webview.postMessage({ type: "save", id: id, name: filename, mime: mime, data: bytesToBase64(bytes) });
      });
    }
    var blob = new Blob([bytes], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    return Promise.resolve({ ok: true });
  }

  global.Exporters = {
    utf8: utf8, concat: concat, makeZip: makeZip, PdfDoc: PdfDoc, saveBytes: saveBytes,
    canvasToPngBytes: canvasToPngBytes, dataUrlToBytes: dataUrlToBytes, isDesktopApp: isDesktopApp,
    bytesToBase64: bytesToBase64, crc32: crc32, asciiBytes: asciiBytes
  };
})(window);
