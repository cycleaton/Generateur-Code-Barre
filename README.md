# Générateur de codes-barres

![Logo](src/web/assets/logo-192.png)

Créez des codes-barres, des QR codes et des planches d'étiquettes, **100 % hors ligne**.
Aucune donnée ne quitte votre ordinateur.

## Vidéo de démonstration

[![Voir la vidéo de démonstration](video/apercu.png)](video/Demo-Generateur-Codes-Barres.mp4)

▶ [Regarder la démo (1 min 48, avec voix off)](video/Demo-Generateur-Codes-Barres.mp4)

## Les deux versions

Deux versions, avec la même interface :

| Fichier | Pour qui | Comment l'utiliser |
|---|---|---|
| **GenerateurCodeBarre.exe** | PC Windows 10 / 11 | Double-cliquez. Aucune installation. |
| **GenerateurCodeBarre.html** | Windows, Mac, Linux, tablette | Ouvrez-le dans Chrome, Edge ou Firefox. |

Chacun de ces deux fichiers suffit à lui seul : copiez-le sur une clé USB ou un autre PC et lancez-le, même sans internet.

## Ce que fait l'application

**Plus de 50 formats**
- Commerce : EAN-13, EAN-8, UPC-A, UPC-E, ISBN, ISSN, ITF-14, EAN-14 (la clé de contrôle est calculée automatiquement)
- Logistique GS1 : GS1-128, SSCC-18, GS1 DataBar, GS1 Data Matrix, GS1 QR Code, GS1 Digital Link
- Industrie : Code 128, Code 39, Code 93, Codabar, 2 parmi 5, ITF, MSI, Code 11, Pharmacode, PZN, Telepen…
- Codes 2D : QR Code, Micro QR, Data Matrix, PDF417, MicroPDF417, Aztec, DotCode, Han Xin, MaxiCode…
- Postal : La Poste US (Intelligent Mail, POSTNET), Royal Mail, KIX, Japan Post, Australia Post, Deutsche Post
- Et tous les autres formats du moteur bwip-js (plus de 100), via « Autre format »

**Code unique**
- Aperçu en direct avec vérification de la valeur, et explication en français si elle n'est pas valide
- Assistant QR code : lien web, Wi-Fi, carte de visite (vCard), e-mail, SMS, téléphone, position GPS
- Logo au centre du QR code (celui de l'application ou votre image)
- Taille réelle en millimètres (largeur du module, hauteur des barres), marges, rotation, couleurs, fond transparent, légende
- Export PNG (150 / 300 / 600 dpi), SVG vectoriel et PDF, copie dans le presse-papiers, impression en plusieurs exemplaires

**En lot**
- Collez une liste (depuis Excel : 1re colonne = valeur, 2e colonne = légende) ou importez un fichier CSV / TXT
- Numérotation automatique (préfixe, suffixe, début, fin, pas, zéros devant)
- Export ZIP de PNG, ZIP de SVG, ou PDF avec un code par page

**Planche d'étiquettes**
- Modèles A4 courants (24, 21, 14, 40, 65, 189 étiquettes…) ou dimensions personnalisées
- A4, A5 ou US Letter, en portrait ou paysage
- Possibilité de commencer à une étiquette donnée pour réutiliser une planche déjà entamée
- Impression directe ou export PDF

**Historique et favoris** : les codes créés sont mémorisés sur l'ordinateur. Un clic les recharge. Export et import possibles.

**Thème clair / sombre.** Raccourcis : Ctrl+S pour enregistrer en PNG, Ctrl+P pour imprimer.

## Configuration requise

- **Version .exe** : Windows 10 ou 11, avec .NET Framework 4.6.2 ou plus et Microsoft Edge WebView2. Les deux sont déjà inclus dans Windows 10 et 11 à jour.
  Si WebView2 manque, l'application s'ouvre automatiquement dans le navigateur.
- **Version .html** : n'importe quel navigateur récent.

## Modifier et reconstruire

```
src/web/        interface (index.html, styles.css, app.js, formats.js, exporters.js)
src/windows/    programme Windows (Program.cs) : fenêtre WebView2 et boîtes « Enregistrer sous »
vendor/         bwip-js (moteur de codes-barres) et WebView2 (Microsoft)
build.ps1       construit GenerateurCodeBarre.html puis GenerateurCodeBarre.exe
video/          vidéo de démo, voix off (ElevenLabs) et scripts de montage
```

Après une modification, lancez :

```
powershell -ExecutionPolicy Bypass -File build.ps1
```

Rien à installer : le compilateur C# est fourni avec Windows. Pour tester l'interface pendant le développement, vous pouvez aussi ouvrir directement `src/web/index.html` dans un navigateur.

## Licences

- Moteur de codes-barres : [bwip-js](https://github.com/metafloor/bwip-js) (Mark Warren) et Barcode Writer in Pure PostScript (Terry Burton), licence MIT. Voir `vendor/bwip-js/LICENSE.txt`.
- Microsoft Edge WebView2 SDK : voir `vendor/webview2/LICENSE.txt`.
