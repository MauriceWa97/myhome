# Projektstatus

Letzte Aktualisierung: 08.12.2026

| Phase | Status |
|---|---|
| 0 Planung und Architektur | abgeschlossen |
| 1 Grundgerüst und Sicherheit | **umgesetzt, Abnahme auf dem iPhone ausstehend** (benötigt Hosting, E-04) |
| 2–10 | nicht begonnen |

## Entscheidungen
- E-01 Arbeitsort: Ordner `Desktop\Neu97` (bestätigt 08.12.2026, nur synthetische Testdaten).
- E-02 Technologie: PWA, später nativ erweiterbar (bestätigt 08.12.2026).
- Phase 1 freigegeben am 08.12.2026.
- E-04 Hosting: GitHub Pages, öffentliches Repo (bestätigt 08.12.2026). Der Deploy-Workflow liegt nur im GitHub-Repository (`.github/workflows/deploy.yml`), nicht im lokalen Ordner.

## Ergebnis Phase 1 (Stand 08.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 1.1 | Vite 8, React 19, TypeScript 7 (strict), Vitest, Playwright, PWA-Plugin | fertig |
| 1.2 | Technik-Diagnose-Seite | fertig; **iPhone-Lauf 08.12.2026 bestanden** (iOS 27.2: OPFS, persist gewährt, Argon2 252 ms, Face ID mit PRF ok; WebCrypto-Testfehler in 0.1.1 behoben) |
| 1.3 | App-Shell: Dark Mode, 5 Tabs, Dashboard mit Kacheln (Reihenfolge, Größe, Ausblenden), Suche, Schnellerfassung | fertig |
| 1.4 | SQLite-WASM im Worker (opfs-sahpool), Migrationen mit Sicherungskopie, Kern-Entitäten, Papierkorb (30 Tage), Änderungshistorie, Datenräume Produktiv/Simulation | fertig |
| 1.5 | Passphrase (Argon2id 64 MiB), Wiederherstellungsschlüssel, Face ID per Passkey-PRF, Auto-Sperre, Sichtschutz, Verzögerung bei Fehlversuchen | fertig, Face ID auf dem iPhone bestätigt |
| 1.6 | Backup v1: verschlüsselt, blockweise authentifiziert, prüfen, wiederherstellen (mit Sicherung des alten Stands), Verlauf | fertig; automatisches Cloud-Ziel offen (E-06) |
| 1.7 | Modul-System (31 Module registriert, aktivierbar, Abhängigkeiten), Hinweis-Engine mit „Warum?“, Fehlerprotokoll, Einstellungen | fertig |
| 1.8 | Hosting: GitHub Pages, https://mauricewa97.github.io/myhome/ (Deploy bei jedem Push auf `main`, vorher Tests und Build) | fertig; Installation auf dem iPhone ausstehend |

## Tests
- 39 Einheits-/Integrationstests (Geld, Migrationen, Papierkorb, Historie, Suche, Datenraum-Trennung, Krypto, Backup inkl. Manipulationserkennung, Module, Hinweise): alle grün.
- 2 End-to-End-Abläufe (Einrichtung → Aufgabe → Suche → Papierkorb → Backup → Module → Simulation → Sperre → Entsperren nach Neuladen; falsche Passphrase): grün in Chrome mit iPhone-Viewport. WebKit-Lauf konnte in der Cloud-Umgebung nicht installiert werden; unter Windows mit `npx playwright install webkit` möglich.

## Bekannte Einschränkungen / offen
- E-05: Die SQLite-Datei selbst ist noch nicht verschlüsselt; Schutz durch iOS-Datenschutz + App-Sperre. Werkzeug für feldweise Verschlüsselung sensibler Felder ist vorhanden (`sealString`), Dokumente/Backups sind verschlüsselt. Entscheidung nach iPhone-Messung.
- `npm audit`: 4 Hinweise mittlerer Schwere in Build-Werkzeugen (workbox-build/minimatch), nicht im ausgelieferten App-Code.
- Schnellerfassung kennt in Phase 1 nur Aufgaben.

## Nächste Schritte
1. Diagnose erneut laufen lassen (Version 0.1.1). E-05 entschieden: Vollverschlüsselung als erstes Arbeitspaket von Phase 2.
2. Abnahme Phase 1 durch den Auftraggeber.
3. Freigabe Phase 2 (Haushaltsbuch und Finanzplanung).
