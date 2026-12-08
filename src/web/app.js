/* Générateur de codes-barres — logique de l'application. */
(function () {
  "use strict";

  var APP_VERSION = "2.0.0";
  var PT_MM = 25.4 / 72;           // 1 point = 0,3528 mm (unité de référence de bwip-js)
  var MAX_BATCH = 5000;
  var MAX_BATCH_PREVIEW = 150;
  var MAX_SHEETS_PREVIEW = 8;
  var TWO_D_UTF8 = /^(qrcode|microqrcode|datamatrix|datamatrixrectangular|pdf417|micropdf417|azteccode|dotcode|hanxin|codeone|maxicode|ultracode)$/;

  var RETAIL = /^(ean13|ean8|ean5|ean2|upca|upce|isbn|issn|ismn|ean13composite|ean8composite|upcacomposite|upcecomposite)$/;

  var $ = function (id) { return document.getElementById(id); };
  var qsa = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* =====================================================================
     Utilitaires
     ===================================================================== */
  function debounce(fn, ms) {
    var t;
    return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms); };
  }
  function fmtMm(v) { return v.toFixed(1).replace(".", ","); }
  function plural(n, one, many) { return n + " " + (n > 1 ? many : one); }
  function safeName(s) {
    var n = String(s || "").replace(/[\\\/:*?"<>|\r\n\t]+/g, "_").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 80);
    return n || "code";
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function toUtf8Binary(s) { return unescape(encodeURIComponent(s)); }
  function hex(c) { return String(c || "#000000").replace("#", "").toUpperCase(); }

  var toastTimer;
  function toast(msg, isErr) {
    var t = $("toast");
    t.textContent = msg;
    t.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = "toast" + (isErr ? " err" : ""); }, isErr ? 5000 : 2600);
  }

  function translateError(e) {
    var m = String((e && e.message) || e).replace(/^bwipp\.[\w-]+#\d+:\s*/, "").replace(/^bwip-js:\s*/, "");
    var rules = [
      [/must be (\d+) or (\d+) digits/i, "doit comporter $1 ou $2 chiffres"],
      [/must be (\d+) digits/i, "doit comporter $1 chiffres"],
      [/must contain only digits|must be numeric|digits only|non-numeric/i, "ne doit contenir que des chiffres"],
      [/incorrect check(sum| digit)/i, "la clé de contrôle est incorrecte (laissez-la calculer automatiquement)"],
      [/invalid character|characters? not (in|supported)|invalid (data|input)/i, "contient un caractère non autorisé pour ce format"],
      [/too (long|large)|exceeds|maximum/i, "trop longue pour ce format"],
      [/unknown (barcode|symbology|encoder)|not a valid barcode type|bcid/i, "format inconnu"]
    ];
    for (var i = 0; i < rules.length; i++) {
      // ex. « EAN-13 must be 12 or 13 digits » -> « EAN-13 doit comporter 12 ou 13 chiffres »
      if (rules[i][0].test(m)) return "Valeur invalide : " + m.replace(rules[i][0], rules[i][1]);
    }
    return "Valeur invalide : " + m;
  }

  /* =====================================================================
     Réglages
     ===================================================================== */
  var SETTING_IDS = ["bcid", "customBcid", "value", "modulemm", "height", "padding", "rotate", "barcolor", "bgcolor",
    "transparent", "includetext", "textsize", "textpos", "caption", "eclevel", "useLogo", "logoSize", "assistType"];

  function readSettings() {
    var s = {};
    SETTING_IDS.forEach(function (id) {
      var el = $(id);
      s[id] = el.type === "checkbox" ? el.checked : el.value;
    });
    s.logoSrc = (document.querySelector("input[name=logoSrc]:checked") || {}).value || "app";
    return s;
  }
  function applySettings(s) {
    SETTING_IDS.forEach(function (id) {
      if (!(id in s)) return;
      var el = $(id);
      if (el.type === "checkbox") el.checked = !!s[id]; else el.value = s[id];
    });
    if (s.logoSrc) qsa("input[name=logoSrc]").forEach(function (r) { r.checked = r.value === s.logoSrc; });
  }

  function currentFormat(s) {
    if (s.bcid === "__custom") {
      var id = String(s.customBcid || "").trim().toLowerCase();
      return { id: id, name: id || "Autre format", dim: 0, custom: true };
    }
    return FORMAT_BY_ID[s.bcid] || FORMAT_BY_ID.code128;
  }

  /* Options de rendu indépendantes de la valeur, calculées à partir des réglages. */
  function renderOptions(s) {
    var f = currentFormat(s);
    var X = Math.min(3, Math.max(0.1, parseFloat(String(s.modulemm).replace(",", ".")) || 0.33));
    return {
      format: f,
      X: X,                                               // mm par unité
      heightMm: Math.max(2, parseFloat(s.height) || 15),
      padding: Math.max(0, parseInt(s.padding, 10) || 0),
      rotate: s.rotate || "N",
      barcolor: s.barcolor || "#000000",
      bgcolor: s.bgcolor || "#ffffff",
      transparent: !!s.transparent,
      includetext: !!s.includetext,
      textsize: Math.max(4, parseInt(s.textsize, 10) || 10),
      textabove: s.textpos === "above",
      caption: s.caption || "",
      eclevel: s.eclevel || "M",
      logo: !!(s.useLogo && f.qr),
      logoSrc: s.logoSrc,
      logoSize: Math.min(30, Math.max(10, parseInt(s.logoSize, 10) || 20))
    };
  }

  /* =====================================================================
     Rendu d'un code-barres
     ===================================================================== */
  var appLogoImg = null, userLogoImg = null;

  function loadImage(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = rej;
      im.src = src;
    });
  }

  function bwipOptions(o, value, pxPerUnit) {
    var f = o.format;
    var text = value;
    if (TWO_D_UTF8.test(f.id) && /[^\x00-\x7f]/.test(text)) text = toUtf8Binary(text);
    var b = {
      bcid: f.id,
      text: text,
      scale: pxPerUnit,
      rotate: o.rotate,
      barcolor: hex(o.barcolor),
      paddingwidth: o.padding,
      paddingheight: o.padding
    };
    if (!o.transparent) b.backgroundcolor = hex(o.bgcolor);
    if (f.dim === 1) {
      b.height = o.heightMm * PT_MM / o.X;   // bwip-js : hauteur en mm à 72 dpi
      if (o.includetext && RETAIL.test(f.id)) {
        // EAN / UPC / ISBN : disposition officielle du texte (chiffres sous les barres courtes)
        b.includetext = true;
        b.guardwhitespace = true;
        b.textcolor = hex(o.barcolor);
      } else if (o.includetext) {
        b.includetext = true;
        b.textxalign = "center";
        b.textsize = o.textsize;
        b.textcolor = hex(o.barcolor);
        if (o.textabove) b.textyalign = "above";
      }
    } else if (f.dim === 0 && o.includetext) {
      b.includetext = true;
    }
    if (f.qr && f.id !== "microqrcode") b.eclevel = o.logo ? "H" : o.eclevel;
    else if (f.id === "microqrcode") b.eclevel = o.eclevel === "H" ? "Q" : o.eclevel;
    return b;
  }

  /* Dessine le code. Renvoie {canvas, wMm, hMm}. pxPerUnit = pixels par module. Lève une erreur si la valeur est invalide. */
  function renderCode(o, value, pxPerUnit, captionOverride) {
    if (!o.format.id) throw new Error("Indiquez l'identifiant du format.");
    if (!String(value).length) throw new Error("Valeur vide.");
    pxPerUnit = Math.max(1, Math.round(pxPerUnit));
    var cv = document.createElement("canvas");
    bwipjs.toCanvas(cv, bwipOptions(o, value, pxPerUnit));

    if (o.logo) drawLogo(cv, o, pxPerUnit);

    var caption = captionOverride != null && captionOverride !== "" ? captionOverride : o.caption;
    if (caption) cv = addCaption(cv, o, caption, pxPerUnit);

    return { canvas: cv, wMm: cv.width / pxPerUnit * o.X, hMm: cv.height / pxPerUnit * o.X };
  }

  function drawLogo(cv, o, px) {
    var img = o.logoSrc === "file" && userLogoImg ? userLogoImg : appLogoImg;
    if (!img) return;
    var pad = o.padding * px;
    var inner = Math.min(cv.width, cv.height) - 2 * pad;
    var size = inner * o.logoSize / 100;
    var box = size * 1.18;
    var ctx = cv.getContext("2d");
    var cx = cv.width / 2, cy = cv.height / 2;
    ctx.save();
    ctx.fillStyle = o.transparent ? "#ffffff" : o.bgcolor;
    roundRect(ctx, cx - box / 2, cy - box / 2, box, box, box * 0.18);
    ctx.fill();
    var r = Math.min(size / img.width, size / img.height);
    var w = img.width * r, h = img.height * r;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    ctx.restore();
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function addCaption(cv, o, caption, px) {
    var fontPx = Math.max(8, Math.round(o.textsize * 1.15 * px));
    var measure = document.createElement("canvas").getContext("2d");
    var font = function (sz) { return "600 " + sz + "px 'Segoe UI', Arial, sans-serif"; };
    measure.font = font(fontPx);
    var maxW = cv.width - 2 * Math.max(2, o.padding * px * 0.5);
    var tw = measure.measureText(caption).width;
    if (tw > maxW) { fontPx = Math.max(6, Math.floor(fontPx * maxW / tw)); }
    var extra = Math.round(fontPx * 1.5);
    var out = document.createElement("canvas");
    out.width = cv.width;
    out.height = cv.height + extra;
    var ctx = out.getContext("2d");
    if (!o.transparent) { ctx.fillStyle = o.bgcolor; ctx.fillRect(0, 0, out.width, out.height); }
    ctx.drawImage(cv, 0, 0);
    ctx.fillStyle = o.barcolor;
    ctx.font = font(fontPx);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(caption, out.width / 2, cv.height + extra * 0.42);
    return out;
  }

  /* Nombre de pixels par module pour une résolution donnée. */
  function pxForDpi(o, dpi) { return Math.max(1, Math.round(dpi * o.X / 25.4)); }

  /* SVG vectoriel (avec légende et logo éventuels). */
  function renderSvg(o, value, captionOverride) {
    var svg = bwipjs.toSVG(bwipOptions(o, value, 1));
    var m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    var W = parseFloat(m[1]), H = parseFloat(m[2]);
    var extra = "", bg = "";
    var caption = captionOverride != null && captionOverride !== "" ? captionOverride : o.caption;
    var newH = H;
    if (o.logo) {
      var img = o.logoSrc === "file" && userLogoImg ? userLogoImg : appLogoImg;
      if (img) {
        var inner = Math.min(W, H) - 2 * o.padding, size = inner * o.logoSize / 100, box = size * 1.18;
        var c = document.createElement("canvas");
        var r = Math.min(512 / img.width, 512 / img.height, 1);
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        extra += '<rect x="' + (W / 2 - box / 2) + '" y="' + (H / 2 - box / 2) + '" width="' + box + '" height="' + box +
          '" rx="' + box * 0.18 + '" fill="' + (o.transparent ? "#ffffff" : o.bgcolor) + '"/>' +
          '<image x="' + (W / 2 - size / 2) + '" y="' + (H / 2 - size / 2) + '" width="' + size + '" height="' + size +
          '" preserveAspectRatio="xMidYMid meet" href="' + c.toDataURL("image/png") + '"/>';
      }
    }
    if (caption) {
      var fs = o.textsize * 1.15, ex = fs * 1.5;
      newH = H + ex;
      extra += '<text x="' + W / 2 + '" y="' + (H + ex * 0.42) + '" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="' + fs +
        '" fill="' + o.barcolor + '" text-anchor="middle" dominant-baseline="middle">' + escapeHtml(caption) + "</text>";
      if (!o.transparent) bg = '<rect width="' + W + '" height="' + newH + '" fill="' + o.bgcolor + '"/>';
    }
    svg = svg.replace(/<svg viewBox="0 0 [\d.]+ [\d.]+"/, '<svg width="' + (W * o.X).toFixed(2) + 'mm" height="' + (newH * o.X).toFixed(2) +
      'mm" viewBox="0 0 ' + W + " " + newH + '"');
    svg = svg.replace(/(<svg[^>]*>)/, "$1" + bg);
    svg = svg.replace(/<\/svg>\s*$/, extra + "</svg>\n");
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + svg;
  }

  /* Ajoute la résolution (dpi) dans un PNG pour que les logiciels l'impriment à la bonne taille. */
  function pngWithDpi(bytes, dpi) {
    var ppm = Math.round(dpi / 0.0254);
    var data = new Uint8Array(9), dv = new DataView(data.buffer);
    dv.setUint32(0, ppm); dv.setUint32(4, ppm); data[8] = 1;
    var type = Exporters.asciiBytes("pHYs");
    var crc = Exporters.crc32(Exporters.concat([type, data]));
    var chunk = new Uint8Array(21), cdv = new DataView(chunk.buffer);
    cdv.setUint32(0, 9); chunk.set(type, 4); chunk.set(data, 8); cdv.setUint32(17, crc);
    return Exporters.concat([bytes.subarray(0, 33), chunk, bytes.subarray(33)]);
  }
  function canvasPngAtDpi(canvas, px, X) { return pngWithDpi(Exporters.canvasToPngBytes(canvas), px * 25.4 / X); }

  /* =====================================================================
     Interface : formats et assistant
     ===================================================================== */
  function fillFormats() {
    var sel = $("bcid");
    FORMATS.forEach(function (g) {
      var og = document.createElement("optgroup");
      og.label = g.group;
      g.items.forEach(function (f) {
        var op = document.createElement("option");
        op.value = f.id; op.textContent = f.name;
        og.appendChild(op);
      });
      sel.appendChild(og);
    });
  }

  var ASSIST = {
    url: [["url", "Adresse du site", "url", "https://exemple.fr"]],
    wifi: [["ssid", "Nom du réseau (SSID)", "text", "MaBox"], ["pass", "Mot de passe", "text", ""],
      ["enc", "Sécurité", "select", "WPA|WPA/WPA2/WPA3;WEP|WEP;nopass|Aucune"], ["hidden", "Réseau masqué", "checkbox", ""]],
    vcard: [["first", "Prénom", "text", ""], ["last", "Nom", "text", ""], ["org", "Entreprise", "text", ""],
      ["title", "Fonction", "text", ""], ["tel", "Téléphone", "tel", ""], ["email", "E-mail", "email", ""],
      ["web", "Site web", "url", ""], ["street", "Adresse", "text", ""], ["zip", "Code postal", "text", ""],
      ["city", "Ville", "text", ""], ["country", "Pays", "text", ""]],
    email: [["to", "Destinataire", "email", ""], ["subject", "Objet", "text", ""], ["body", "Message", "textarea", ""]],
    sms: [["num", "Numéro", "tel", ""], ["msg", "Message", "textarea", ""]],
    tel: [["num", "Numéro de téléphone", "tel", "+33 6 12 34 56 78"]],
    geo: [["lat", "Latitude", "text", "48.8584"], ["lon", "Longitude", "text", "2.2945"]]
  };
  var assistValues = {};

  function buildAssistFields() {
    var type = $("assistType").value, box = $("assistFields");
    box.innerHTML = "";
    var defs = ASSIST[type];
    $("value").readOnly = !!defs;
    $("valueRow").querySelector(".lbl").textContent = defs ? "Contenu généré" : "Valeur à encoder";
    if (!defs) return;
    var vals = assistValues[type] || (assistValues[type] = {});
    var grid = document.createElement("div");
    grid.className = "assist-grid";
    defs.forEach(function (d) {
      var key = d[0], lab = document.createElement("label"), el;
      if (d[2] === "checkbox") {
        lab.className = "check";
        el = document.createElement("input"); el.type = "checkbox"; el.checked = !!vals[key];
        lab.appendChild(el); lab.appendChild(document.createTextNode(" " + d[1]));
      } else {
        lab.textContent = d[1];
        if (d[2] === "select") {
          el = document.createElement("select");
          d[3].split(";").forEach(function (o) { var p = o.split("|"), op = document.createElement("option"); op.value = p[0]; op.textContent = p[1]; el.appendChild(op); });
          if (vals[key]) el.value = vals[key];
        } else if (d[2] === "textarea") {
          el = document.createElement("textarea"); el.rows = 2; el.value = vals[key] || "";
        } else {
          el = document.createElement("input"); el.type = d[2]; el.placeholder = d[3]; el.value = vals[key] || "";
        }
        lab.appendChild(el);
      }
      el.dataset.key = key;
      el.addEventListener("input", function () {
        vals[key] = el.type === "checkbox" ? el.checked : el.value;
        composeAssist();
      });
      grid.appendChild(lab);
    });
    box.appendChild(grid);
    composeAssist();
  }

  function composeAssist() {
    var type = $("assistType").value, v = assistValues[type] || {}, out = "";
    var esc = function (s) { return String(s || "").replace(/([\\;,:"])/g, "\\$1"); };
    switch (type) {
      case "url":
        out = String(v.url || "").trim();
        if (out && !/^[a-z][a-z0-9+.-]*:/i.test(out)) out = "https://" + out;
        break;
      case "wifi":
        if (v.ssid) out = "WIFI:T:" + (v.enc || "WPA") + ";S:" + esc(v.ssid) + ";" + (v.enc !== "nopass" && v.pass ? "P:" + esc(v.pass) + ";" : "") + (v.hidden ? "H:true;" : "") + ";";
        break;
      case "vcard":
        if (v.first || v.last || v.org || v.tel || v.email) {
          var L = ["BEGIN:VCARD", "VERSION:3.0", "N:" + (v.last || "") + ";" + (v.first || "") + ";;;", "FN:" + [v.first, v.last].filter(Boolean).join(" ")];
          if (v.org) L.push("ORG:" + v.org);
          if (v.title) L.push("TITLE:" + v.title);
          if (v.tel) L.push("TEL;TYPE=CELL:" + v.tel);
          if (v.email) L.push("EMAIL:" + v.email);
          if (v.web) L.push("URL:" + v.web);
          if (v.street || v.city || v.zip || v.country) L.push("ADR;TYPE=WORK:;;" + (v.street || "") + ";" + (v.city || "") + ";;" + (v.zip || "") + ";" + (v.country || ""));
          L.push("END:VCARD");
          out = L.join("\n");
        }
        break;
      case "email":
        if (v.to) {
          var q = [];
          if (v.subject) q.push("subject=" + encodeURIComponent(v.subject));
          if (v.body) q.push("body=" + encodeURIComponent(v.body));
          out = "mailto:" + v.to.trim() + (q.length ? "?" + q.join("&") : "");
        }
        break;
      case "sms":
        if (v.num) out = "SMSTO:" + v.num.replace(/\s+/g, "") + ":" + (v.msg || "");
        break;
      case "tel":
        if (v.num) out = "tel:" + v.num.replace(/[^\d+]/g, "");
        break;
      case "geo":
        if (v.lat && v.lon) out = "geo:" + String(v.lat).replace(",", ".").trim() + "," + String(v.lon).replace(",", ".").trim();
        break;
    }
    $("value").value = out;
    onSettingsChange();
  }

  function updateFormatUi() {
    var s = readSettings(), f = currentFormat(s);
    $("customBcidRow").classList.toggle("hidden", s.bcid !== "__custom");
    $("formatHint").textContent = f.custom ? FORMAT_BY_ID.__custom.hint : (f.hint || "");
    qsa(".only-1d").forEach(function (el) { el.classList.toggle("hidden", f.dim === 2); });
    qsa(".only-2d").forEach(function (el) { el.classList.toggle("hidden", f.dim === 1); });
    qsa(".only-qr").forEach(function (el) { el.classList.toggle("hidden", !f.qr); });
    var assist = !!f.assist;
    $("assistRow").classList.toggle("hidden", !assist);
    if (!assist && $("assistType").value !== "text") { $("assistType").value = "text"; buildAssistFields(); }
    $("logoPick").classList.toggle("hidden", !$("useLogo").checked);
    $("logoSizeOut").textContent = $("logoSize").value + " %";
  }

  /* =====================================================================
     Code unique : aperçu et actions
     ===================================================================== */
  var lastGood = null; // {o, value}

  function refreshPreview() {
    var s = readSettings(), o = renderOptions(s), value = s.value;
    var cvs = $("previewCanvas"), msg = $("valueMsg");
    if (!value) {
      cvs.classList.add("hidden"); $("previewEmpty").classList.remove("hidden");
      msg.textContent = ""; msg.className = "msg"; $("previewInfo").textContent = "";
      lastGood = null; setSingleButtons(false);
      return;
    }
    try {
      var px = Math.max(2, Math.min(8, Math.round(4 * 0.33 / o.X * 1.5)));
      var r = renderCode(o, value, px);
      cvs.width = r.canvas.width; cvs.height = r.canvas.height;
      cvs.getContext("2d").drawImage(r.canvas, 0, 0);
      // affichage à 1,5 fois la taille réelle (limité par la largeur disponible)
      cvs.style.width = (r.wMm * 1.5) + "mm";
      cvs.classList.remove("hidden"); $("previewEmpty").classList.add("hidden");
      msg.textContent = "✓ Code valide"; msg.className = "msg ok";
      $("previewInfo").textContent = (o.format.name || o.format.id) + " · taille réelle " + fmtMm(r.wMm) + " × " + fmtMm(r.hMm) + " mm";
      lastGood = { o: o, value: value, s: s };
      setSingleButtons(true);
    } catch (e) {
      msg.textContent = translateError(e); msg.className = "msg err";
      cvs.classList.add("hidden"); $("previewEmpty").classList.remove("hidden");
      $("previewEmpty").textContent = "Le code ne peut pas être généré avec cette valeur";
      $("previewInfo").textContent = "";
      lastGood = null; setSingleButtons(false);
    }
  }
  function setSingleButtons(on) {
    ["savePng", "saveSvg", "savePdf", "copyImg", "printOne", "favOne"].forEach(function (id) { $(id).disabled = !on; });
  }

  function baseName(g) {
    if (g.s && g.s.assistType && g.s.assistType !== "text" && g.o.format.assist) return safeName(g.o.format.id + "-" + g.s.assistType);
    if (g.s && g.s.caption) return safeName(g.s.caption);
    return safeName(g.value.replace(/\s+/g, " ").slice(0, 40));
  }

  function savedMsg(res, what) {
    if (res && res.cancelled) return;
    if (res && res.ok === false) { toast("Échec de l'enregistrement : " + (res.error || ""), true); return; }
    toast(what + (res && res.path ? " enregistré : " + res.path : " enregistré"));
  }

  function actionSavePng() {
    if (!lastGood) return;
    var dpi = parseInt($("pngDpi").value, 10) || 300, o = lastGood.o, px = pxForDpi(o, dpi);
    var r = renderCode(o, lastGood.value, px);
    Exporters.saveBytes(canvasPngAtDpi(r.canvas, px, o.X), baseName(lastGood) + ".png", "image/png")
      .then(function (res) { savedMsg(res, "PNG"); if (!res.cancelled) addHistory(false); });
  }
  function actionSaveSvg() {
    if (!lastGood) return;
    var svg = renderSvg(lastGood.o, lastGood.value);
    Exporters.saveBytes(Exporters.utf8(svg), baseName(lastGood) + ".svg", "image/svg+xml")
      .then(function (res) { savedMsg(res, "SVG"); if (!res.cancelled) addHistory(false); });
  }
  function pdfForCodes(items, o) { // items: [{value, caption}]
    var pdf = new Exporters.PdfDoc(), px = pxForDpi(o, 600), M = 10 * 72 / 25.4;
    items.forEach(function (it) {
      try {
        var r = renderCode(o, it.value, px, it.caption);
        var w = r.wMm * 72 / 25.4, h = r.hMm * 72 / 25.4;
        var page = pdf.addPage(w + 2 * M, h + 2 * M);
        page.items.push({ img: pdf.addImage(r.canvas), x: M, y: M, w: w, h: h });
      } catch (e) { /* valeur invalide : ignorée */ }
    });
    return pdf;
  }
  function actionSavePdf() {
    if (!lastGood) return;
    var pdf = pdfForCodes([{ value: lastGood.value }], lastGood.o);
    pdf.build().then(function (bytes) { return Exporters.saveBytes(bytes, baseName(lastGood) + ".pdf", "application/pdf"); })
      .then(function (res) { savedMsg(res, "PDF"); if (!res.cancelled) addHistory(false); });
  }
  function actionCopy() {
    if (!lastGood) return;
    var o = lastGood.o, px = pxForDpi(o, 300), r = renderCode(o, lastGood.value, px);
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") { toast("La copie d'image n'est pas disponible ici : utilisez « Enregistrer PNG ».", true); return; }
    r.canvas.toBlob(function (blob) {
      navigator.clipboard.write([new ClipboardItem({ "image/png": blob })])
        .then(function () { toast("Image copiée : collez-la dans Word, Excel, Paint…"); addHistory(false); })
        .catch(function () { toast("Copie refusée par le navigateur : utilisez « Enregistrer PNG ».", true); });
    }, "image/png");
  }
  function actionPrintOne() {
    if (!lastGood) return;
    var o = lastGood.o, copies = Math.max(1, Math.min(500, parseInt($("printCopies").value, 10) || 1));
    var r = renderCode(o, lastGood.value, pxForDpi(o, 600));
    var url = r.canvas.toDataURL("image/png"), html = "";
    for (var i = 0; i < copies; i++) html += '<img src="' + url + '" style="width:' + r.wMm + "mm;height:" + r.hMm + 'mm;display:inline-block;margin:0 6mm 6mm 0">';
    doPrint('<div style="padding:0">' + html + "</div>", "@page { size: A4 portrait; margin: 12mm; }");
    addHistory(false);
  }

  function doPrint(html, pageCss) {
    var root = $("printRoot"), st = $("printPageStyle");
    if (!st) { st = document.createElement("style"); st.id = "printPageStyle"; document.head.appendChild(st); }
    st.textContent = pageCss;
    root.innerHTML = html;
    var imgs = qsa("img", root);
    Promise.all(imgs.map(function (im) { return im.complete ? Promise.resolve() : new Promise(function (r) { im.onload = im.onerror = r; }); }))
      .then(function () { setTimeout(function () { window.print(); }, 50); });
  }
  window.addEventListener("afterprint", function () { $("printRoot").innerHTML = ""; });

  /* =====================================================================
     Historique
     ===================================================================== */
  var HKEY = "gcb.history.v2";
  function loadHistory() { try { return JSON.parse(localStorage.getItem(HKEY)) || []; } catch (e) { return []; } }
  function saveHistory(h) {
    try { localStorage.setItem(HKEY, JSON.stringify(h)); }
    catch (e) { toast("Historique plein : effacez quelques éléments.", true); }
  }
  function thumbFor(o, value) {
    try {
      var r = renderCode(o, value, 1);
      var c = document.createElement("canvas"), k = Math.min(1, 140 / r.canvas.width, 100 / r.canvas.height);
      c.width = Math.max(1, Math.round(r.canvas.width * k)); c.height = Math.max(1, Math.round(r.canvas.height * k));
      var ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(r.canvas, 0, 0, c.width, c.height);
      return c.toDataURL("image/png");
    } catch (e) { return ""; }
  }
  function addHistory(fav) {
    if (!lastGood) return;
    var h = loadHistory(), s = lastGood.s, key = s.bcid + "|" + s.customBcid + "|" + s.value;
    var existing = h.filter(function (x) { return x.key === key; })[0];
    h = h.filter(function (x) { return x.key !== key; });
    var entry = { key: key, ts: Date.now(), fav: fav || (existing && existing.fav) || false, s: s,
      name: lastGood.o.format.name || lastGood.o.format.id, thumb: thumbFor(lastGood.o, lastGood.value) };
    h.unshift(entry);
    var favs = h.filter(function (x) { return x.fav; }), rest = h.filter(function (x) { return !x.fav; }).slice(0, 60);
    h = h.filter(function (x) { return x.fav || rest.indexOf(x) >= 0; });
    saveHistory(h);
    if (fav) toast("Ajouté aux favoris");
    if ($("view-history").classList.contains("active")) renderHistory();
  }
  function renderHistory() {
    var h = loadHistory(), list = $("historyList");
    h.sort(function (a, b) { return (b.fav - a.fav) || (b.ts - a.ts); });
    if (!h.length) { list.innerHTML = '<div class="empty">Aucun code pour l\'instant.</div>'; return; }
    list.innerHTML = h.map(function (x, i) {
      var v = x.s.value.split("\n")[0];
      return '<div class="hitem" data-i="' + i + '"><div class="thumb">' + (x.thumb ? '<img src="' + x.thumb + '" alt="">' : "") + '</div>' +
        '<div class="meta"><b>' + escapeHtml(x.name) + " · " + new Date(x.ts).toLocaleDateString("fr-FR") + "</b><span title=\"" + escapeHtml(x.s.value) + '">' + escapeHtml(v) + "</span></div>" +
        '<button class="star' + (x.fav ? " on" : "") + '" title="Favori">' + (x.fav ? "★" : "☆") + '</button><button class="del" title="Supprimer">✕</button></div>';
    }).join("");
    qsa(".hitem", list).forEach(function (el) {
      var x = h[+el.dataset.i];
      el.addEventListener("click", function (ev) {
        if (ev.target.classList.contains("star")) {
          var all = loadHistory(); all.forEach(function (y) { if (y.key === x.key) y.fav = !y.fav; }); saveHistory(all); renderHistory(); return;
        }
        if (ev.target.classList.contains("del")) {
          saveHistory(loadHistory().filter(function (y) { return y.key !== x.key; })); renderHistory(); return;
        }
        applySettings(x.s);
        if (x.s.assistType && x.s.assistType !== "text") { $("assistType").value = "text"; }
        buildAssistFields();
        $("value").value = x.s.value;
        updateFormatUi();
        refreshPreview();
        switchTab("single");
      });
    });
  }

  /* =====================================================================
     En lot
     ===================================================================== */
  function parseBatch() {
    var lines = $("batchText").value.split(/\r?\n/), out = [];
    lines.forEach(function (line) {
      if (!line.trim()) return;
      var parts = line.indexOf("\t") >= 0 ? line.split("\t") : (line.indexOf(";") >= 0 ? line.split(";") : [line]);
      parts = parts.map(function (p) { return p.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"'); });
      if (parts[0]) out.push({ value: parts[0], caption: parts[1] || "" });
    });
    if (out.length > MAX_BATCH) { toast("Liste limitée à " + MAX_BATCH + " codes.", true); out = out.slice(0, MAX_BATCH); }
    return out;
  }

  var batchToken = 0;
  function refreshBatch() {
    var items = parseBatch(), grid = $("batchGrid"), o = renderOptions(readSettings());
    $("batchCount").textContent = plural(items.length, "code", "codes");
    grid.innerHTML = "";
    var token = ++batchToken, i = 0, shown = Math.min(items.length, MAX_BATCH_PREVIEW), errors = 0;
    function step() {
      if (token !== batchToken) return;
      var end = Math.min(shown, i + 12), frag = document.createDocumentFragment();
      for (; i < end; i++) {
        var it = items[i], d = document.createElement("div");
        d.className = "bitem";
        try {
          var r = renderCode(o, it.value, 2, it.caption);
          d.innerHTML = '<img alt="" src="' + r.canvas.toDataURL() + '"><div class="bval">' + escapeHtml(it.value) + "</div>";
        } catch (e) {
          errors++;
          d.className = "bitem err";
          d.innerHTML = '<div class="bval">' + escapeHtml(it.value) + '</div><div class="berr">' + escapeHtml(translateError(e)) + "</div>";
        }
        frag.appendChild(d);
      }
      grid.appendChild(frag);
      if (i < shown) setTimeout(step, 0);
      else if (items.length > shown) {
        var more = document.createElement("div"); more.className = "batch-more";
        more.textContent = "… et " + (items.length - shown) + " autres codes (tous seront exportés).";
        grid.appendChild(more);
      }
    }
    step();
  }

  function batchValid(items, o) {
    var ok = [], bad = 0;
    items.forEach(function (it) {
      try { renderCode(o, it.value, 1, it.caption); ok.push(it); } catch (e) { bad++; }
    });
    return { ok: ok, bad: bad };
  }

  function withBusy(btn, fn) {
    var label = btn.textContent;
    btn.disabled = true; btn.textContent = "Patientez…";
    setTimeout(function () {
      Promise.resolve().then(fn).catch(function (e) { toast("Erreur : " + (e.message || e), true); })
        .then(function () { btn.disabled = false; btn.textContent = label; });
    }, 30);
  }

  function batchZip(kind, btn) {
    var items = parseBatch();
    if (!items.length) { toast("La liste est vide.", true); return; }
    withBusy(btn, function () {
      var o = renderOptions(readSettings()), files = [], bad = 0, px = pxForDpi(o, 300);
      items.forEach(function (it, idx) {
        var name = String(idx + 1).padStart(String(items.length).length, "0") + "_" + safeName(it.caption || it.value);
        try {
          if (kind === "png") {
            var r = renderCode(o, it.value, px, it.caption);
            files.push({ name: name + ".png", data: canvasPngAtDpi(r.canvas, px, o.X) });
          } else {
            files.push({ name: name + ".svg", data: Exporters.utf8(renderSvg(o, it.value, it.caption)) });
          }
        } catch (e) { bad++; }
      });
      if (!files.length) { toast("Aucun code valide dans la liste.", true); return; }
      return Exporters.saveBytes(Exporters.makeZip(files), "codes-barres-" + kind + ".zip", "application/zip").then(function (res) {
        if (res.cancelled) return;
        savedMsg(res, "ZIP de " + files.length + " codes");
        if (bad) setTimeout(function () { toast(plural(bad, "valeur invalide ignorée", "valeurs invalides ignorées"), true); }, 2700);
      });
    });
  }

  function batchPdf(btn) {
    var items = parseBatch();
    if (!items.length) { toast("La liste est vide.", true); return; }
    withBusy(btn, function () {
      var o = renderOptions(readSettings()), pdf = pdfForCodes(items, o);
      if (!pdf.pages.length) { toast("Aucun code valide dans la liste.", true); return; }
      return pdf.build().then(function (bytes) { return Exporters.saveBytes(bytes, "codes-barres.pdf", "application/pdf"); })
        .then(function (res) { savedMsg(res, "PDF de " + pdf.pages.length + " pages"); });
    });
  }

  function makeSequence(append) {
    var pre = $("seqPrefix").value, suf = $("seqSuffix").value;
    var a = parseInt($("seqStart").value, 10), b = parseInt($("seqEnd").value, 10);
    var step = Math.max(1, parseInt($("seqStep").value, 10) || 1), pad = Math.max(0, parseInt($("seqPad").value, 10) || 0);
    if (isNaN(a) || isNaN(b)) { toast("Indiquez un début et une fin.", true); return; }
    var dir = b >= a ? 1 : -1, out = [];
    for (var n = a; dir > 0 ? n <= b : n >= b; n += dir * step) {
      out.push(pre + String(Math.abs(n)).padStart(pad, "0") + suf);
      if (out.length >= MAX_BATCH) { toast("Limité à " + MAX_BATCH + " codes.", true); break; }
    }
    var cur = $("batchText").value.replace(/\s+$/, "");
    $("batchText").value = append && cur ? cur + "\n" + out.join("\n") : out.join("\n");
    refreshBatch();
  }

  /* =====================================================================
     Planche d'étiquettes
     ===================================================================== */
  var PAPERS = { A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] };
  var PRESETS = [
    { name: "A4 · 24 étiquettes 70 × 37 mm (3 × 8)", c: 3, r: 8, w: 70, h: 37, t: 0.5, l: 0, gx: 0, gy: 0 },
    { name: "A4 · 21 étiquettes 70 × 42,3 mm (3 × 7)", c: 3, r: 7, w: 70, h: 42.3, t: 0.4, l: 0, gx: 0, gy: 0 },
    { name: "A4 · 14 étiquettes 99,1 × 38,1 mm (2 × 7)", c: 2, r: 7, w: 99.1, h: 38.1, t: 15.1, l: 4.6, gx: 2.5, gy: 0 },
    { name: "A4 · 40 étiquettes 52,5 × 29,7 mm (4 × 10)", c: 4, r: 10, w: 52.5, h: 29.7, t: 0, l: 0, gx: 0, gy: 0 },
    { name: "A4 · 65 étiquettes 38,1 × 21,2 mm (5 × 13)", c: 5, r: 13, w: 38.1, h: 21.2, t: 10.7, l: 4.7, gx: 2.5, gy: 0 },
    { name: "A4 · 189 mini-étiquettes 25,4 × 10 mm (7 × 27)", c: 7, r: 27, w: 25.4, h: 10, t: 13.5, l: 8.6, gx: 2.5, gy: 0 },
    { name: "A4 · 8 étiquettes 105 × 74 mm (2 × 4)", c: 2, r: 4, w: 105, h: 74, t: 0.5, l: 0, gx: 0, gy: 0 },
    { name: "A4 · 2 étiquettes 210 × 148,5 mm (1 × 2)", c: 1, r: 2, w: 210, h: 148.5, t: 0, l: 0, gx: 0, gy: 0 },
    { name: "A4 · 1 code par page", c: 1, r: 1, w: 190, h: 277, t: 10, l: 10, gx: 0, gy: 0 },
    { name: "Personnalisé", custom: true }
  ];
  var LFIELDS = ["lCols", "lRows", "lW", "lH", "lTop", "lLeft", "lGapX", "lGapY"];

  function fillPresets() {
    var sel = $("labelPreset");
    PRESETS.forEach(function (p, i) { var op = document.createElement("option"); op.value = i; op.textContent = p.name; sel.appendChild(op); });
    applyPreset(0);
  }
  function applyPreset(i) {
    var p = PRESETS[i];
    $("labelPreset").value = i;
    if (p.custom) return;
    $("paper").value = "A4"; $("orientation").value = "portrait";
    var v = [p.c, p.r, p.w, p.h, p.t, p.l, p.gx, p.gy];
    LFIELDS.forEach(function (id, k) { $(id).value = v[k]; });
  }

  function sheetGeometry() {
    var paper = PAPERS[$("paper").value] || PAPERS.A4;
    var land = $("orientation").value === "landscape";
    var g = {
      pw: land ? paper[1] : paper[0], ph: land ? paper[0] : paper[1],
      cols: Math.max(1, parseInt($("lCols").value, 10) || 1), rows: Math.max(1, parseInt($("lRows").value, 10) || 1),
      w: Math.max(5, parseFloat($("lW").value) || 50), h: Math.max(5, parseFloat($("lH").value) || 30),
      top: Math.max(0, parseFloat($("lTop").value) || 0), left: Math.max(0, parseFloat($("lLeft").value) || 0),
      gx: Math.max(0, parseFloat($("lGapX").value) || 0), gy: Math.max(0, parseFloat($("lGapY").value) || 0),
      inner: Math.max(0, parseFloat($("lInner").value) || 0),
      skip: Math.max(0, (parseInt($("lSkip").value, 10) || 1) - 1),
      fill: $("lFill").checked
    };
    g.perPage = g.cols * g.rows;
    g.skip = Math.min(g.skip, g.perPage - 1);
    return g;
  }

  function labelItems() {
    var src = (document.querySelector("input[name=labelSource]:checked") || {}).value;
    var copies = Math.max(1, Math.min(100, parseInt($("labelCopies").value, 10) || 1)), out = [];
    if (src === "batch") {
      parseBatch().forEach(function (it) { for (var c = 0; c < copies; c++) out.push(it); });
    } else {
      var v = $("value").value, n = Math.max(1, Math.min(5000, parseInt($("labelRepeat").value, 10) || 1));
      if (v) for (var i = 0; i < n * copies; i++) out.push({ value: v, caption: "" });
    }
    return out;
  }

  /* Prépare les images (une par valeur distincte) et la mise en page. */
  function layoutLabels() {
    var g = sheetGeometry(), o = renderOptions(readSettings()), items = labelItems();
    var px = pxForDpi(o, 300), cache = {}, pages = [];
    var slots = g.skip, page = null;
    items.forEach(function (it) {
      var key = it.value + "\u0000" + it.caption;
      if (!cache[key]) {
        try { cache[key] = renderCode(o, it.value, px, it.caption); }
        catch (e) { cache[key] = { error: translateError(e) }; }
      }
      var idx = slots % g.perPage;
      if (!page || idx === 0 && slots > 0 && page.labels.length) { page = { labels: [] }; pages.push(page); }
      var c = idx % g.cols, r = Math.floor(idx / g.cols);
      var x = g.left + c * (g.w + g.gx), y = g.top + r * (g.h + g.gy);
      var aw = g.w - 2 * g.inner, ah = g.h - 2 * g.inner, img = cache[key], fit = null;
      if (!img.error) {
        var k = Math.min(aw / img.wMm, ah / img.hMm);
        if (!g.fill) k = Math.min(1, k);
        fit = { w: img.wMm * k, h: img.hMm * k };
        fit.x = x + (g.w - fit.w) / 2; fit.y = y + (g.h - fit.h) / 2;
      }
      page.labels.push({ key: key, x: x, y: y, img: img, fit: fit });
      slots++;
    });
    return { g: g, o: o, pages: pages, cache: cache, count: items.length };
  }

  var labelsToken = 0;
  function refreshLabels() {
    var token = ++labelsToken;
    setTimeout(function () {
      if (token !== labelsToken) return;
      var L = layoutLabels(), g = L.g, box = $("labelsPreview");
      var urls = {};
      Object.keys(L.cache).forEach(function (k) { if (!L.cache[k].error) urls[k] = L.cache[k].canvas.toDataURL("image/png"); });
      var avail = Math.min(box.clientWidth - 40, 620), k = Math.max(1.2, avail / g.pw), showBorders = $("lBorders").checked;
      var html = "", pages = L.pages.length ? L.pages : [{ labels: [] }];
      pages.slice(0, MAX_SHEETS_PREVIEW).forEach(function (p, pi) {
        html += '<div class="sheet-num">Page ' + (pi + 1) + " / " + pages.length + "</div>";
        html += '<div class="sheet" style="width:' + g.pw * k + "px;height:" + g.ph * k + 'px">';
        if (showBorders) {
          for (var i = 0; i < g.perPage; i++) {
            var c = i % g.cols, r = Math.floor(i / g.cols);
            html += '<div class="lab bordered" style="left:' + (g.left + c * (g.w + g.gx)) * k + "px;top:" + (g.top + r * (g.h + g.gy)) * k +
              "px;width:" + g.w * k + "px;height:" + g.h * k + 'px"></div>';
          }
        }
        p.labels.forEach(function (lb) {
          if (lb.img.error) {
            html += '<div class="lab" style="left:' + lb.x * k + "px;top:" + lb.y * k + "px;width:" + g.w * k + "px;height:" + g.h * k +
              'px;color:#c8392b;font-size:11px;text-align:center" title="' + escapeHtml(lb.img.error) + '">⚠ valeur invalide</div>';
          } else {
            html += '<img alt="" src="' + urls[lb.key] + '" style="position:absolute;left:' + lb.fit.x * k + "px;top:" + lb.fit.y * k +
              "px;width:" + lb.fit.w * k + "px;height:" + lb.fit.h * k + 'px">';
          }
        });
        html += "</div>";
      });
      if (pages.length > MAX_SHEETS_PREVIEW) html += '<div class="hint">… ' + (pages.length - MAX_SHEETS_PREVIEW) + " page(s) de plus non affichée(s).</div>";
      box.innerHTML = html;
      var tooBig = g.left + g.cols * g.w + (g.cols - 1) * g.gx > g.pw + 0.5 || g.top + g.rows * g.h + (g.rows - 1) * g.gy > g.ph + 0.5;
      $("labelsInfo").innerHTML = plural(g.perPage, "étiquette", "étiquettes") + " par page · " + plural(L.count, "code", "codes") + " · " +
        plural(L.pages.length, "page", "pages") + (tooBig ? '<br><span style="color:var(--danger)">⚠ Les étiquettes dépassent de la feuille : vérifiez les dimensions.</span>' : "");
      $("labelsPrint").disabled = $("labelsPdf").disabled = !L.count;
    }, 60);
  }

  function labelsPrint() {
    var L = layoutLabels(), g = L.g;
    if (!L.count) return;
    var urls = {}, borders = $("lPrintBorders").checked, html = "";
    Object.keys(L.cache).forEach(function (k) { if (!L.cache[k].error) urls[k] = L.cache[k].canvas.toDataURL("image/png"); });
    L.pages.forEach(function (p) {
      html += '<div class="print-page" style="width:' + g.pw + "mm;height:" + g.ph + 'mm">';
      if (borders) {
        for (var i = 0; i < g.perPage; i++) {
          var c = i % g.cols, r = Math.floor(i / g.cols);
          html += '<div class="lab bordered" style="left:' + (g.left + c * (g.w + g.gx)) + "mm;top:" + (g.top + r * (g.h + g.gy)) + "mm;width:" + g.w + "mm;height:" + g.h + 'mm"></div>';
        }
      }
      p.labels.forEach(function (lb) {
        if (!lb.img.error) html += '<img src="' + urls[lb.key] + '" style="position:absolute;left:' + lb.fit.x + "mm;top:" + lb.fit.y + "mm;width:" + lb.fit.w + "mm;height:" + lb.fit.h + 'mm">';
      });
      html += "</div>";
    });
    doPrint(html, "@page { size: " + g.pw + "mm " + g.ph + "mm; margin: 0; }");
  }

  function labelsPdf(btn) {
    withBusy(btn, function () {
      var L = layoutLabels(), g = L.g, K = 72 / 25.4;
      if (!L.count) return;
      var pdf = new Exporters.PdfDoc(), borders = $("lPrintBorders").checked;
      L.pages.forEach(function (p) {
        var page = pdf.addPage(g.pw * K, g.ph * K);
        if (borders) for (var i = 0; i < g.perPage; i++) {
          var c = i % g.cols, r = Math.floor(i / g.cols);
          page.rects.push({ x: (g.left + c * (g.w + g.gx)) * K, y: (g.top + r * (g.h + g.gy)) * K, w: g.w * K, h: g.h * K });
        }
        p.labels.forEach(function (lb) {
          if (lb.img.error) return;
          page.items.push({ img: pdf.addImage(lb.img.canvas, lb.key), x: lb.fit.x * K, y: lb.fit.y * K, w: lb.fit.w * K, h: lb.fit.h * K });
        });
      });
      return pdf.build().then(function (bytes) { return Exporters.saveBytes(bytes, "planche-etiquettes.pdf", "application/pdf"); })
        .then(function (res) { savedMsg(res, "PDF de " + plural(L.pages.length, "page", "pages")); });
    });
  }

  /* =====================================================================
     Onglets, thème, persistance
     ===================================================================== */
  function switchTab(name) {
    qsa(".tab").forEach(function (t) { t.classList.toggle("active", t.dataset.tab === name); });
    qsa(".view").forEach(function (v) { v.classList.toggle("active", v.id === "view-" + name); });
    var hideSettings = name === "history";
    $("settingsPanel").classList.toggle("hidden", hideSettings);
    document.querySelector("main").classList.toggle("no-settings", hideSettings);
    if (name === "batch") refreshBatch();
    if (name === "labels") refreshLabels();
    if (name === "history") renderHistory();
    try { localStorage.setItem("gcb.tab", name); } catch (e) { }
  }

  function setTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("gcb.theme", t); } catch (e) { }
  }

  var saveSettingsLater = debounce(function () {
    try { localStorage.setItem("gcb.settings.v2", JSON.stringify({ s: readSettings(), assist: assistValues })); } catch (e) { }
  }, 400);

  var refreshOthers = debounce(function () {
    if ($("view-batch").classList.contains("active")) refreshBatch();
    if ($("view-labels").classList.contains("active")) refreshLabels();
  }, 250);

  function onSettingsChange() {
    updateFormatUi();
    refreshPreview();
    refreshOthers();
    saveSettingsLater();
  }

  /* =====================================================================
     Démarrage
     ===================================================================== */
  function init() {
    $("appVersion").textContent = "version " + APP_VERSION + (Exporters.isDesktopApp() ? " · application Windows" : "");
    $("aboutVersion").textContent = "Version " + APP_VERSION;
    fillFormats();
    fillPresets();

    var theme = null;
    try { theme = localStorage.getItem("gcb.theme"); } catch (e) { }
    setTheme(theme || (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));

    var saved = null;
    try { saved = JSON.parse(localStorage.getItem("gcb.settings.v2")); } catch (e) { }
    if (saved && saved.s) {
      assistValues = saved.assist || {};
      applySettings(saved.s);
      if (!FORMAT_BY_ID[$("bcid").value]) $("bcid").value = "code128";
    } else {
      $("bcid").value = "code128";
      $("value").value = FORMAT_BY_ID.code128.sample;
    }
    buildAssistFields();
    if (saved && saved.s) $("value").value = $("assistType").value === "text" || !ASSIST[$("assistType").value] ? saved.s.value : $("value").value;

    loadImage($("brandLogo").src).then(function (im) { appLogoImg = im; refreshPreview(); }).catch(function () { });

    // Événements des réglages
    SETTING_IDS.forEach(function (id) {
      if (id === "assistType") return;
      var el = $(id);
      el.addEventListener("input", onSettingsChange);
      el.addEventListener("change", onSettingsChange);
    });
    $("bcid").addEventListener("change", function () {
      var f = FORMAT_BY_ID[$("bcid").value];
      // Propose un exemple quand la valeur actuelle ne convient pas au nouveau format
      if (f && f.sample && $("assistType").value === "text") {
        try { renderCode(renderOptions(readSettings()), $("value").value, 1); }
        catch (e) { $("value").value = f.sample; }
      }
      onSettingsChange();
    });
    $("assistType").addEventListener("change", function () { buildAssistFields(); saveSettingsLater(); });
    qsa("input[name=logoSrc]").forEach(function (r) { r.addEventListener("change", onSettingsChange); });
    $("logoFile").addEventListener("change", function () {
      var f = this.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        loadImage(rd.result).then(function (im) {
          userLogoImg = im;
          qsa("input[name=logoSrc]").forEach(function (r) { r.checked = r.value === "file"; });
          onSettingsChange();
        }).catch(function () { toast("Image illisible.", true); });
      };
      rd.readAsDataURL(f);
    });

    // Code unique
    $("savePng").addEventListener("click", actionSavePng);
    $("saveSvg").addEventListener("click", actionSaveSvg);
    $("savePdf").addEventListener("click", actionSavePdf);
    $("copyImg").addEventListener("click", actionCopy);
    $("printOne").addEventListener("click", actionPrintOne);
    $("favOne").addEventListener("click", function () { addHistory(true); });

    // En lot
    var batchLater = debounce(function () { refreshBatch(); if ($("view-labels").classList.contains("active")) refreshLabels(); }, 300);
    $("batchText").addEventListener("input", batchLater);
    $("batchClear").addEventListener("click", function () { $("batchText").value = ""; refreshBatch(); });
    $("batchFile").addEventListener("change", function () {
      var f = this.files[0], input = this;
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var txt = String(rd.result).replace(/^﻿/, "");
        // CSV avec virgules : on garde les deux premières colonnes
        if (txt.indexOf("\t") < 0 && txt.indexOf(";") < 0 && /,/.test(txt)) {
          txt = txt.split(/\r?\n/).map(function (l) { var p = l.split(","); return p.length > 1 ? p[0] + "\t" + p[1] : l; }).join("\n");
        }
        $("batchText").value = txt;
        input.value = "";
        refreshBatch();
        toast("Fichier importé : " + parseBatch().length + " valeurs");
      };
      rd.readAsText(f);
    });
    $("seqReplace").addEventListener("click", function () { makeSequence(false); });
    $("seqAppend").addEventListener("click", function () { makeSequence(true); });
    $("batchZipPng").addEventListener("click", function () { batchZip("png", this); });
    $("batchZipSvg").addEventListener("click", function () { batchZip("svg", this); });
    $("batchPdf").addEventListener("click", function () { batchPdf(this); });
    $("batchToLabels").addEventListener("click", function () {
      qsa("input[name=labelSource]").forEach(function (r) { r.checked = r.value === "batch"; });
      updateLabelSourceUi();
      switchTab("labels");
    });

    // Étiquettes
    $("labelPreset").addEventListener("change", function () { applyPreset(+this.value); refreshLabels(); });
    LFIELDS.concat(["paper", "orientation"]).forEach(function (id) {
      $(id).addEventListener("input", function () { $("labelPreset").value = PRESETS.length - 1; refreshLabels(); });
    });
    ["lInner", "lSkip", "lBorders", "lFill", "lPrintBorders", "labelRepeat", "labelCopies"].forEach(function (id) {
      $(id).addEventListener("input", refreshLabels);
      $(id).addEventListener("change", refreshLabels);
    });
    function updateLabelSourceUi() {
      var src = (document.querySelector("input[name=labelSource]:checked") || {}).value;
      qsa(".only-repeat").forEach(function (el) { el.classList.toggle("hidden", src !== "single"); });
    }
    qsa("input[name=labelSource]").forEach(function (r) { r.addEventListener("change", function () { updateLabelSourceUi(); refreshLabels(); }); });
    updateLabelSourceUi();
    $("labelsPrint").addEventListener("click", labelsPrint);
    $("labelsPdf").addEventListener("click", function () { labelsPdf(this); });
    window.addEventListener("resize", debounce(function () { if ($("view-labels").classList.contains("active")) refreshLabels(); }, 200));

    // Historique
    $("histClear").addEventListener("click", function () {
      var h = loadHistory().filter(function (x) { return x.fav; });
      saveHistory(h); renderHistory(); toast("Historique effacé (les favoris sont conservés).");
    });
    $("histExport").addEventListener("click", function () {
      Exporters.saveBytes(Exporters.utf8(JSON.stringify(loadHistory(), null, 1)), "historique-codes-barres.json", "application/json")
        .then(function (res) { savedMsg(res, "Historique"); });
    });
    $("histImport").addEventListener("change", function () {
      var f = this.files[0], input = this;
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var add = JSON.parse(rd.result);
          if (!Array.isArray(add)) throw new Error();
          var h = loadHistory(), keys = {};
          h.forEach(function (x) { keys[x.key] = true; });
          add.forEach(function (x) { if (x && x.key && x.s && !keys[x.key]) h.push(x); });
          saveHistory(h); renderHistory(); toast("Historique importé.");
        } catch (e) { toast("Fichier d'historique invalide.", true); }
        input.value = "";
      };
      rd.readAsText(f);
    });

    // En-tête
    qsa(".tab").forEach(function (t) { t.addEventListener("click", function () { switchTab(t.dataset.tab); }); });
    $("themeBtn").addEventListener("click", function () { setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"); });
    $("aboutBtn").addEventListener("click", function () { $("aboutDlg").showModal(); });

    // Raccourcis clavier
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      var k = e.key.toLowerCase();
      if (k === "s" && $("view-single").classList.contains("active")) { e.preventDefault(); actionSavePng(); }
      if (k === "p" && $("view-single").classList.contains("active")) { e.preventDefault(); actionPrintOne(); }
      if (k === "p" && $("view-labels").classList.contains("active")) { e.preventDefault(); labelsPrint(); }
    });

    updateFormatUi();
    refreshPreview();
    var tab = null;
    try { tab = localStorage.getItem("gcb.tab"); } catch (e) { }
    switchTab(tab && $("view-" + tab) ? tab : "single");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
