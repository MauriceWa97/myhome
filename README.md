# MyHome

Persönliche iPhone-App für Finanzen, Haushalt, Organisation, Mietwohnung und Smart Home.

**Status:** Phase 1 (Grundgerüst und Sicherheit) umgesetzt am 08.12.2026. Technologie: installierbare Web-App (PWA), später nativ erweiterbar. Noch nicht veröffentlicht – Hosting wartet auf Freigabe (E-04).

## Einstieg
- Abschlussbericht Phase 0: [docs/PHASE0-ABSCHLUSSBERICHT.md](docs/PHASE0-ABSCHLUSSBERICHT.md)
- Projektregeln für die KI-Entwicklung: [CLAUDE.md](CLAUDE.md)
- Überblick über alle Dokumente: [docs/PROJEKTKONZEPT.md](docs/PROJEKTKONZEPT.md)
- Aktueller Stand: [docs/PROJEKTSTATUS.md](docs/PROJEKTSTATUS.md)
- Offene Entscheidungen: [docs/ENTSCHEIDUNGSPROTOKOLL.md](docs/ENTSCHEIDUNGSPROTOKOLL.md)

## Entwicklung (Windows, PowerShell)
Voraussetzung: Node.js 22 LTS (https://nodejs.org), optional Git.
```
npm install          # Abhängigkeiten installieren (legt node_modules an)
npm run dev          # Entwicklungsserver, im Browser http://localhost:5173 öffnen
npm test             # Einheitstests (Vitest)
npm run build        # Produktions-Build nach dist/
npx playwright install webkit
npx playwright test  # End-to-End-Tests mit Safari-Engine (WebKit) im iPhone-Format
```
Hinweis: `node_modules/` ist groß. Liegt der Projektordner in OneDrive, den Ordner `node_modules` in OneDrive auf „Nur online“ stellen oder von der Synchronisierung ausnehmen.

## Struktur
```
src/core/        Fachunabhängiger Kern: Geld, IDs, Datenbank, Migrationen, Kryptografie, Backup, Module, Suche, Hinweise
src/modules/     Modul-Manifeste (alle 31 Module registriert; Fachlogik folgt je Phase)
src/platform/    Plattform-Adapter: Speicher, Passkey/Face ID, Dateien
src/app/         Anwendungsschicht (AppService)
src/ui/          Oberfläche (React): Einrichtung, Sperre, Tabs, Dashboard, Einstellungen, Diagnose
tests/           Einheits- und Integrationstests (Vitest, SQLite in Node)
e2e/             End-to-End-Tests (Playwright)
public/          Icons
docs/            Planungs- und Architekturdokumentation (Deutsch)
```

## Wichtig
In diesem Ordner und im Repository dürfen **keine echten persönlichen Daten** (Kontoauszüge, Verträge, Dokumente, Zugangsdaten) abgelegt werden. Testdaten sind immer synthetisch.
