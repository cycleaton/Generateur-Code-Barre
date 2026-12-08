// Scènes de la démo. Les temps (at) sont en secondes depuis le début de la scène, calés sur la voix off.
module.exports = [
  // 0 — Intro (carte titre)
  { pad: 1.0, js: `
    await at(9.9); demo.overlay(null);
    await at(10.5); demo.hideCursor(false);
  ` },
  // 1 — Code unique
  { pad: 0.9, js: `
    demo.caption('Code unique');
    await at(2.0); await demo.select('#bcid', 'code128');
    await at(3.2); await demo.type('#value', 'COLIS-2026-0042', 55);
    await at(7.0); await demo.select('#bcid', 'ean13');
    await at(8.4); await demo.type('#value', '590123412345', 65);
    await at(10.6); await demo.point('#previewCanvas', 1500);
    await at(12.9); await demo.type('#value', '59012', 60);
    await at(14.4); await demo.point('#valueMsg', 1800);
    await at(16.4); await demo.type('#value', '590123412345', 18);
  ` },
  // 2 — Formats
  { pad: 0.9, js: `
    demo.caption('Plus de 50 formats');
    const fmt = async (id, v) => { await demo.select('#bcid', id); setv('#value', v); };
    await at(1.6); await fmt('code128', 'ABC-12345');
    await at(3.1); await fmt('code39', 'CODE39');
    await at(4.3); await fmt('gs1-128', '(01)09521234543213(3103)000123');
    await at(6.5); await fmt('datamatrix', 'Data Matrix 2D');
    await at(7.6); await fmt('pdf417', 'PDF417 : grande capacite');
    await at(8.9); await fmt('azteccode', 'Billet 123456');
    await at(9.9); await fmt('maxicode', 'Colis UPS');
    await at(10.9); await fmt('dotcode', 'DotCode 2025');
  ` },
  // 3 — QR code : assistant, logo, légende
  { pad: 0.9, js: `
    demo.caption("QR codes : l'assistant de contenu");
    await at(0.1); await demo.select('#bcid', 'qrcode');
    await at(1.2); await demo.select('#assistType', 'url');
    await at(2.0); await demo.type('#assistFields input', 'exemple.fr', 50);
    await at(4.2); await demo.select('#assistType', 'vcard');
    await at(4.9); await demo.type('[data-key=first]', 'Marie', 45);
    await demo.type('[data-key=last]', 'Durand', 45);
    await at(6.4); await demo.select('#assistType', 'wifi');
    await demo.type('[data-key=ssid]', 'Maison', 45);
    await demo.type('[data-key=pass]', 'bienvenue2026', 30);
    await at(9.4); document.querySelector('.only-2d').open = true; await demo.click('#useLogo');
    await at(11.4); await demo.type('#caption', 'Wi-Fi invités', 40);
  ` },
  // 4 — Réglages et exports
  { pad: 0.9, js: `
    demo.caption('Taille réelle, couleurs et exports');
    await demo.select('#bcid', 'code128'); setv('#value', 'COLIS-2026-0042'); setv('#caption', 'Entrepôt de Lyon');
    document.querySelector('.only-2d').open = false;
    await at(0.6); await demo.setNum('#modulemm', 0.45, 6, 80);
    await at(2.1); await demo.setNum('#height', 22, 7, 70);
    await at(3.2); { await demo.moveTo('#barcolor'); demo.pulse(); demo.hl('#barcolor', 900); setv('#barcolor', '#0d2b4e'); }
    await at(4.7); await demo.point('#savePng', 1400);
    await at(7.3); await demo.point('#saveSvg', 900);
    await at(8.4); await demo.point('#savePdf', 900);
    await at(9.5); await demo.point('#copyImg', 900);
    await at(10.6); await demo.point('#printOne', 1100);
  ` },
  // 5 — En lot
  { pad: 0.9, js: `
    demo.caption('Génération en lot');
    setv('#caption', '');
    await at(1.5); await demo.click('.tab[data-tab=batch]');
    await at(3.0); await demo.moveTo('#batchText'); demo.pulse();
    setv('#batchText', 'REF-1001\\tConfiture fraise\\nREF-1002\\tConfiture abricot\\nREF-1003\\tMiel de lavande\\nREF-1004\\tPâte à tartiner\\nREF-1005\\tSirop de menthe\\nREF-1006\\tCompote pomme');
    await at(5.6); await demo.type('#seqPrefix', 'LOT-', 60);
    await demo.type('#seqEnd', '40', 60);
    await at(7.4); await demo.click('#seqReplace');
    await at(8.8); await demo.point('#batchZipPng', 1500);
    await at(10.7); await demo.point('#batchPdf', 1000);
  ` },
  // 6 — Planche d'étiquettes
  { pad: 0.9, js: `
    demo.caption("Planche d'étiquettes");
    await at(0.2); await demo.click('.tab[data-tab=labels]');
    await at(1.3); await demo.click('input[name=labelSource][value=batch]');
    await at(3.4); await demo.select('#labelPreset', '0');
    await at(4.4); await demo.select('#labelPreset', '3');
    await at(5.3); await demo.select('#labelPreset', '4');
    await at(6.7); await demo.point('#lW', 1000);
    await at(8.3); await demo.point('#labelsPrint', 1300);
  ` },
  // 7 — Historique et thème sombre
  { pad: 0.9, js: `
    demo.caption('Historique, favoris et thème sombre');
    await at(0.1); await demo.click('.tab[data-tab=history]');
    await at(2.2); await demo.point('.hitem .star', 900);
    await at(4.4); await demo.click('#themeBtn');
    await at(5.6); await demo.click('.tab[data-tab=single]');
  ` },
  // 8 — Fin
  { pad: 2.6, js: `
    demo.caption(''); demo.hideCursor(true);
    demo.overlay('<img src="' + document.querySelector('#brandLogo').src + '"><h1>Générateur de codes-barres</h1><div class="bar"></div><div class="tags"><span>Gratuit</span><span>Sans installation</span><span>100 % hors ligne</span></div><div class="url">github.com/cycleaton/Generateur-Code-Barre</div>');
  ` }
];
