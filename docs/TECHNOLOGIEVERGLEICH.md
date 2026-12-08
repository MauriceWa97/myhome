# Technologievergleich: Native iOS-App, PWA, Hybrid

Stand: 08.12.2026 · Phase 0 · Status: **[BESTÄTIGT am 08.12.2026: Variante B]**

Kennzeichnung in diesem Dokument:
- **[VERIFIZIERT]** mit offizieller oder aktueller Quelle geprüft (Quellen am Ende).
- **[ANNAHME]** plausible, aber nicht abschließend geprüfte Aussage.
- **[UNVERIFIZIERT]** aus Sekundärquellen, vor einer Entscheidung erneut prüfen.
- Unterstützung: ✅ vollständig · ⚠️ eingeschränkt / nur mit Umweg · ❌ nicht unterstützt

Aktueller Plattformstand: iOS 27 (Veröffentlichung 14.09.2026, aktuell iOS 27.2). [VERIFIZIERT]

---

## 1. Ausgangslage und harte Randbedingungen

| Randbedingung | Auswirkung |
|---|---|
| Entwicklung nur auf einem **Windows-Laptop** | Xcode läuft ausschließlich unter macOS. Native iOS-Builds sind lokal nicht möglich. [VERIFIZIERT] |
| Nutzung nur auf dem eigenen iPhone, kein App Store gewünscht | Verteilung über Entwickler-Signierung, TestFlight oder Web. |
| Möglichst 0 € laufende Kosten | Apple Developer Program kostet jährlich (99 USD; in Deutschland üblicherweise 99 € inkl. MwSt. [UNVERIFIZIERT – vor Buchung prüfen]). |
| Keine verpflichtende Zusatzhardware | Ein Mac darf nicht Voraussetzung sein. |
| Laptop ist ein Firmengerät mit Firmen-OneDrive | Siehe RISIKEN.md R-01. Betrifft alle Varianten gleichermaßen. |

### Kostenloses Apple-Konto ("Personal Team") – geprüfte Grenzen [VERIFIZIERT]
- Provisioning-Profile, App-IDs und Geräteregistrierung laufen **nach 7 Tagen ab**. Danach startet die App nicht mehr, bis sie neu gebaut und installiert wird.
- Max. 3 Geräte, 3 Apps pro Gerät, 10 App-IDs.
- **Nicht erlaubt** mit kostenlosem Konto: iCloud/CloudKit, NFC-Tag-Lesen, Remote-Push, Associated Domains, Sign in with Apple.
- Erlaubt: App Groups (für Widgets), Background Modes, HomeKit, Keychain Sharing, lokale Benachrichtigungen.
- Benötigt einen **Mac mit Xcode**. Es gibt keinen offiziellen Weg, mit kostenlosem Konto von Windows aus ein iPhone-Build zu signieren.

### Bezahltes Apple Developer Program [VERIFIZIERT, Preis s. o.]
- Entwicklungsprofile bis zu 1 Jahr gültig; TestFlight-Builds sind 90 Tage gültig.
- Enthält 25 Stunden Xcode Cloud pro Monat (Cloud-Build ohne eigenen Mac).
- Cloud-Signierung über Drittanbieter (z. B. Expo EAS) möglich, also auch Build-Auslösung von Windows aus.
- Läuft die Mitgliedschaft aus, laufen installierte Entwicklungs-/TestFlight-Builds nach Ablauf ihres Profils ebenfalls aus. [ANNAHME, entspricht dokumentiertem Verhalten der Profile]

---

## 2. Die Varianten

### A. Native iOS-App (Swift, SwiftUI, SwiftData/GRDB)
Beste Integration in iOS. Für den Auftraggeber aber nur mit **Mac** (gekauft/geliehen) oder **Apple Developer Program + Cloud-Build** realistisch. Ohne Mac fehlen SwiftUI-Vorschau, Simulator und Debugger; jede Änderung müsste über einen Cloud-Build (Minuten pro Durchlauf) geprüft werden.

### B. Installierbare Progressive Web App (TypeScript, auf Homebildschirm installiert)
Vollständig unter Windows entwickelbar und testbar, 0 € Apple-Kosten, keine Ablaufdaten. Einschränkungen bei tiefer iOS-Integration (Widgets, Siri, NFC, Geofencing, Hintergrundprozesse).

### C. Hybrid (gleicher Web-Code, verpackt mit Capacitor als native App)
Gleicher Code wie B, plus native Plugins (Keychain, Face ID nativ, lokale Benachrichtigungen, NFC, Widgets über Swift-Erweiterung). Build und Signierung wie A: Mac oder Developer Program + Cloud-Build.

### D. React Native / Expo (geprüft, nicht empfohlen)
Mit EAS Build sind iOS-Builds von Windows aus möglich, aber **nur mit bezahltem Developer Program** auf ein echtes Gerät installierbar. Kostenloser EAS-Plan: begrenzte Anzahl Builds mit niedriger Priorität [VERIFIZIERT, genaue Zahl nicht öffentlich auf der Seite]. Gegenüber C kein entscheidender Vorteil, dafür kein Weg zu einer 0-€-Variante.

---

## 3. Funktionsvergleich

| Kriterium | A Native | B PWA | C Hybrid (Capacitor) |
|---|---|---|---|
| Entwicklung unter Windows | ⚠️ Code schreiben ja, bauen/testen nein | ✅ vollständig, Test in Chrome/Edge und Playwright-WebKit | ✅ Web-Teil vollständig, nativer Teil wie A |
| Apple-Build-Umgebung nötig | Mac oder Cloud-Mac | keine | Mac oder Cloud-Mac |
| Installation auf iPhone | Xcode / TestFlight / Ad-hoc | Safari → Teilen → „Zum Home-Bildschirm“ ✅ | wie A |
| Dauerhaft ohne App Store | ⚠️ nur mit jährlicher Mitgliedschaft oder 7-Tage-Neusignierung | ✅ unbegrenzt | ⚠️ wie A |
| Apple-Developer-Mitgliedschaft | praktisch erforderlich | nicht erforderlich | praktisch erforderlich |
| Zertifikatslaufzeit | 7 Tage (frei) / 1 Jahr (bezahlt), TestFlight 90 Tage | entfällt | wie A |
| Einmalige Kosten | 0 € (Cloud-Build) bis ~500–700 € (gebrauchter Mac mini) [ANNAHME] | 0 € | wie A |
| Laufende Kosten | 99 €/Jahr | 0 € (optional eigene Domain ~10 €/Jahr) | 99 €/Jahr |
| Offline-Fähigkeit | ✅ | ✅ über Service Worker | ✅ |
| Lokale Datenbank | ✅ SQLite/SwiftData | ✅ SQLite-WASM auf OPFS oder IndexedDB; Quote für Home-Bildschirm-Apps bis 60 % des Speichers [VERIFIZIERT] | ✅ SQLite nativ |
| Schutz vor Datenlöschung durch System | ✅ | ⚠️ Daten sind „best effort“ und können bei Speicherknappheit/Inaktivität gelöscht werden; `navigator.storage.persist()` wird heuristisch gewährt [VERIFIZIERT] → Backups zwingend | ✅ |
| Verschlüsselung | ✅ Data Protection + Keychain + CryptoKit | ✅ WebCrypto (AES-GCM), Schlüssel nicht im Keychain, aber über Passkey-PRF oder Passphrase ableitbar | ✅ |
| Face ID | ✅ LocalAuthentication | ✅ über WebAuthn-Passkey (Face ID); PRF-Erweiterung zum Ableiten eines Schlüssels ab iOS 18.4 zuverlässig [VERIFIZIERT, Sekundärquelle] | ✅ |
| Cloud-Backup | ✅ iCloud Drive/CloudKit (nur bezahlt), BGTask | ⚠️ manuell in „Dateien“/iCloud Drive; automatisch nur während App geöffnet zu Dropbox/Google Drive/OneDrive per OAuth | ✅ wie A |
| Widgets | ✅ WidgetKit | ❌ | ⚠️ separate Swift-Erweiterung nötig |
| Siri und Kurzbefehle | ✅ App Intents | ⚠️ Kurzbefehl kann PWA-URL mit Parametern öffnen, keine echten App-Aktionen | ✅ mit nativer Ergänzung |
| NFC | ✅ Core NFC (nur bezahlt) | ❌ Web NFC fehlt [VERIFIZIERT]; ⚠️ Umweg: Kurzbefehle-NFC-Automation öffnet PWA-URL | ✅ (nur bezahlt) |
| Standortautomatisierung | ✅ Geofencing | ❌ im Hintergrund; ⚠️ Umweg über Kurzbefehle-Automation „Ankommen/Verlassen“ → URL | ✅ |
| Hintergrundprozesse | ⚠️ BGTaskScheduler, vom System begrenzt | ❌ kein Background Sync [VERIFIZIERT] | ⚠️ wie A |
| Benachrichtigungen | ✅ lokal geplant, offline | ⚠️ nur Web Push (ab iOS 16.4, nur installiert) – benötigt Server, der zum Zeitpunkt sendet; keine lokal geplanten Benachrichtigungen. Umweg: Fristen als Kalender-Datei (ICS) mit Alarm in Apple Kalender exportieren | ✅ lokal |
| Kamera / Dokumentenscanner | ✅ VisionKit (Kantenerkennung, OCR) | ⚠️ Kamera und Foto-Auswahl ✅, Kantenerkennung/OCR per JS-Bibliothek (langsamer) | ✅ |
| Barcode | ✅ Vision | ⚠️ JS-Bibliothek (z. B. ZXing), keine native Barcode Detection API in Safari [ANNAHME] | ✅ |
| Dokumentenverwaltung | ✅ | ✅ Dateien im OPFS, Import über Dateiauswahl; ❌ als Ziel im Teilen-Menü (Share Target fehlt) [VERIFIZIERT] | ✅ |
| Home-Assistant-Kommunikation | ✅ REST/WebSocket | ✅ REST/WebSocket, aber HA muss per **HTTPS** erreichbar sein (Mixed-Content-Sperre) und CORS erlauben | ✅ |
| Fernzugriff | ✅ über VPN/Tunnel | ✅ über VPN/Tunnel | ✅ |
| Wartbarkeit | gut, aber Apple-Toolchain-Wechsel jährlich | gut, Web-Standards, keine Signaturpflege | mittel: zwei Welten |
| Erweiterbarkeit | ✅ | ✅ mit Plattform-Abstraktionsschicht → späterer Wechsel zu C möglich | ✅ |
| Datensicherheit | ✅ sehr gut | ⚠️ gut; zusätzliches Risiko: wer das Hosting kontrolliert, kann manipulierten Code ausliefern (Lieferkette) | ✅ |
| Entwicklungsaufwand für Auftraggeber/KI | hoch ohne Mac (langsame Feedbackschleife) | niedrig bis mittel | mittel bis hoch |

---

## 4. Entscheidungsmatrix

Gewichtung nach den verbindlichen Rahmenbedingungen. Bewertung 1 (schlecht) bis 5 (sehr gut).

| Kriterium | Gewicht | A Native | B PWA | C Hybrid |
|---|---:|---:|---:|---:|
| Entwicklung unter Windows ohne Zusatzhardware | 15 | 1 | 5 | 3 |
| Laufende Kosten (Ziel 0 €) | 15 | 2 | 5 | 2 |
| Dauerhafte Nutzbarkeit ohne Neusignieren | 10 | 3 | 5 | 3 |
| Offline-First und lokale Datenhaltung | 10 | 5 | 4 | 5 |
| Datensicherheit und Verschlüsselung | 10 | 5 | 4 | 5 |
| Zuverlässigkeit der Datenhaltung | 8 | 5 | 3 | 5 |
| Benachrichtigungen und Erinnerungen | 7 | 5 | 2 | 5 |
| iPhone-Integration (Widgets, Siri, NFC, Standort) | 7 | 5 | 2 | 4 |
| Smart-Home-Anbindung | 5 | 5 | 4 | 5 |
| Wartbarkeit / Entwicklungsgeschwindigkeit | 8 | 2 | 5 | 3 |
| Erweiterbarkeit / Migrationspfad | 5 | 4 | 4 | 5 |
| **Gewichtete Summe (max. 500)** | **100** | **346** | **412** | **382** |

Rechnung: Summe aus Gewicht × Bewertung, z. B. B = 75+75+50+40+40+24+14+14+20+40+20 = 412.

Sensitivität: Setzt man die laufenden Kosten auf Gewicht 0 (also 99 €/Jahr akzeptiert) und hat einen Mac, liegt C knapp vor B, und A wird konkurrenzfähig. Die Empfehlung hängt also direkt an den Fragen „99 € pro Jahr?“ und „Mac vorhanden?“.

---

## 5. Empfehlung [EMPFEHLUNG]

**Variante B als Start, mit Architektur für späteren Wechsel zu C („PWA-first, Capacitor-ready“).**

1. MyHome wird als offline-fähige, lokal speichernde TypeScript-Web-App gebaut und auf dem iPhone als Home-Bildschirm-App installiert. Kosten: 0 €.
2. Alle plattformabhängigen Funktionen (Speicher, Schlüssel, Benachrichtigungen, Kamera, Biometrie, Backup-Ziel) laufen über eine **Plattform-Abstraktionsschicht** (Ports & Adapter). Ein späterer Wechsel zu Capacitor tauscht nur Adapter, nicht Fachlogik oder Datenmodell.
3. Fehlende iOS-Funktionen werden in Phase 1–10 mit dokumentierten Umwegen abgedeckt (Kalender-Export für Erinnerungen, Kurzbefehle für NFC/Standort/Siri).
4. Entscheidungspunkt nach Phase 4 (oder früher, falls Erinnerungen sich als unzureichend erweisen): Wechsel zu C mit Developer Program (99 €/Jahr) und Cloud-Build, **nur nach ausdrücklicher Freigabe**.

**Warum nicht direkt nativ?** Ohne Mac wäre jede UI-Änderung nur über Cloud-Builds testbar, und das Developer Program wäre ab Tag 1 Pflicht (7-Tage-Neusignierung ist für eine Alltags-App mit Finanzdaten nicht tragfähig). Das widerspricht „0 € laufend“ und „keine Zusatzhardware“.

**Größte Schwächen der Empfehlung (bewusst akzeptiert, Freigabe nötig):**
- Keine zuverlässigen lokalen Benachrichtigungen ohne Server. → Kalender-Export als Standard, optional später Web Push über kostenlosen Worker (übermittelt nur anonyme Zeitpunkte, Freigabe nötig).
- Keine Widgets, kein echtes Siri, kein direktes NFC/Geofencing.
- Speicher kann von iOS bei Platzmangel geräumt werden. → persist() anfordern, häufige verschlüsselte Backups, Warnhinweis wenn persist verweigert.
- Lieferketten-Risiko durch Webhosting. → Maßnahmen in SICHERHEITSKONZEPT.md.

---

## 6. Vorgeschlagener Technologie-Stack für Variante B [EMPFEHLUNG, Details in Phase 1]

| Bereich | Vorschlag | Begründung |
|---|---|---|
| Sprache | TypeScript (strict) | Typsicherheit, Capacitor-kompatibel |
| UI | React + Vite | große Verbreitung, gute Werkzeuge, Capacitor-kompatibel; Alternative Svelte (kleiner) |
| PWA | vite-plugin-pwa (Workbox) | Service Worker, Offline-Cache, kontrollierte Updates |
| Datenbank | SQLite-WASM (offizieller sqlite.org-Build) auf OPFS; Fallback IndexedDB | SQL, Transaktionen, Migrationen, Volltextsuche (FTS5) |
| DB-Verschlüsselung | Spike in Phase 1: SQLite3MultipleCiphers-WASM vs. feldweise WebCrypto-Verschlüsselung | offene Entscheidung E-05 |
| Geld | Ganzzahlige Cent-Beträge (`bigint`/`INTEGER`), Rechnen mit Dezimalbibliothek | keine Gleitkommafehler |
| Datum/Zeit | Temporal-Polyfill, Zeitzone Europe/Berlin | korrekte Fristberechnung |
| Krypto | WebCrypto (AES-256-GCM, HKDF), Argon2id (WASM) bzw. PBKDF2-SHA256 ≥ 600.000 Iterationen als Fallback | etablierte Verfahren |
| Tests | Vitest (Einheit), Playwright mit WebKit-Engine (E2E, läuft unter Windows) | Safari-nahe Tests ohne Mac |
| Hosting | Cloudflare Pages oder GitHub Pages (kostenlos, HTTPS), nur statischer Code, keine Daten | 0 € |
| Diagramme | leichtgewichtige Bibliothek (z. B. uPlot oder ECharts, Prüfung in Phase 2) | Performance auf iPhone |

---

## Quellen
- Apple: Choosing a Membership – https://developer.apple.com/support/compare-memberships
- Expo: Apple Developer Program explained (free vs paid) – https://expo.dev/blog/apple-developer-program-explained-free-vs-paid
- Expo: Plans – https://docs.expo.dev/billing/plans/
- Apple Newsroom/MacRumors: iOS 27 – https://www.macrumors.com/2026/09/14/apple-releases-ios-27/ und https://developer.apple.com/news/releases/?id=02262026
- Xcode Cloud 25 h inklusive – https://www.macrumors.com/2023/12/07/apple-developer-program-xcode-cloud
- WebKit: Updates to Storage Policy – https://webkit.org/?p=14403
- iOS PWA-Einschränkungen 2026 – https://tappwa.com/blog/ios-pwa-limitations-2026
- WebAuthn PRF Support-Matrix – https://raw.githubusercontent.com/DeOrganized/stacks-passkey-wallet/HEAD/docs/prf-support-matrix.md
- GitHub Actions Abrechnung – https://docs.github.com/en/billing/concepts/product-billing/github-actions
