# Changelog

Format angelehnt an „Keep a Changelog“; Versionen nach SemVer.

## [0.1.1] – 2026-12-08

### Behoben
- Zufallsbytes über 64 KiB lösten auf dem iPhone `QuotaExceededError` aus (Grenze von `crypto.getRandomValues`). Betraf nur den WebCrypto-Diagnosetest; Schlüssel und Backups nutzen kleinere Puffer.

### Geprüft
- Technik-Diagnose auf dem iPhone (iOS 27.2) am 08.12.2026: Home-Bildschirm-App, SQLite auf OPFS (1000 Einfügungen 18 ms), dauerhafter Speicher gewährt, Argon2id 64 MiB in 252 ms, Face ID mit PRF funktioniert, Teilen von Dateien möglich.

## [0.1.0] – 2026-12-08 · Phase 1 (unveröffentlicht)

### Hinzugefügt
- App-Grundgerüst als PWA (Vite, React, TypeScript), Dark Mode, 5 Hauptbereiche, konfigurierbares Dashboard, globale Suche, Schnellerfassung (Aufgaben).
- Lokale SQLite-Datenbank (WASM, OPFS) mit Migrationen, Kern-Entitäten, Papierkorb, Änderungshistorie, getrennten Datenräumen Produktiv/Simulation.
- Sicherheit: Passphrase (Argon2id), Wiederherstellungsschlüssel, Face ID über Passkey mit PRF, automatische Sperre, Sichtschutz.
- Verschlüsselte Backups (Format v1) mit Prüfung und Wiederherstellung.
- Modul-System mit allen 31 Modulen, Hinweis-Engine, Fehlerprotokoll, Technik-Diagnose.
- Tests: Vitest (39), Playwright (2 Abläufe).

## [Planung]

### Hinzugefügt
- 2026-12-08 · Phase 0: vollständige Planungsdokumentation (Anforderungen, Modulkatalog, Technologievergleich mit Entscheidungsmatrix, Architektur, Datenmodell, Modulverknüpfungen, Design- und Navigationskonzept, Sicherheits-, Backup-, Smart-Home-, Simulations- und Testkonzept, Entwicklungsplan, Kostenübersicht, Risiken, Entscheidungsprotokoll, Projektstatus, Abschlussbericht), README, CLAUDE.md, .gitignore.

### Entschieden
- 2026-12-08 · Technologie: PWA, später nativ erweiterbar (ADR-001, Variante B) vom Auftraggeber bestätigt.
