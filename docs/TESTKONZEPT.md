# Testkonzept

Stand: 08.12.2026 · Status: **[EMPFEHLUNG]**

## 1. Testpyramide
| Ebene | Werkzeug (Vorschlag) | Inhalt | Wann |
|---|---|---|---|
| Einheit | Vitest | Domänenlogik: Geld, Fristen, Kategorisierung, Duplikate, Wiederholungen, MHD, Regeln | jeder Commit |
| Eigenschaftsbasiert | fast-check | Geldrechnung (Summen, Aufteilung ohne Cent-Verlust), Fristberechnung über Monatsenden/Schaltjahre | jeder Commit |
| Integration | Vitest + SQLite-WASM (Node) | Repositories, Migrationen, Events, Verknüpfungen | jeder Commit |
| Migration | eigener Testlauf | Migration von jeder veröffentlichten Schemaversion mit Beispiel-DB | jedes Release |
| Krypto | Vitest + Testvektoren | Ver-/Entschlüsselung, Schlüsselumschließung, Backup-Roundtrip, Manipulationserkennung | jeder Commit |
| Architektur | dependency-cruiser | verbotene Modulabhängigkeiten | jeder Commit |
| Komponenten | Testing Library | Formulare, Validierung, Barrierefreiheit (axe) | jeder Commit |
| End-to-End | Playwright mit **WebKit** (iPhone-Viewport) | Hauptabläufe, Offline-Modus, Update-Flow | vor jedem Release |
| Simulation | Szenario-Dateien | Smart Home, Automatisierungen, Fehlerfälle | ab Phase 7 |
| Manuell auf iPhone | Checkliste | Installation, Face ID, Kamera, Speicher, Backup/Wiederherstellung, Darstellung | jede Phase |
| Hardware | Freigabe F-HW | reale Geräte | ab Phase 8, separat |

## 2. Fachliche Pflichttests (Auszug)
- Geld: 0,10 + 0,20 = 0,30 exakt; Aufteilung 100,00 € auf 3 = 33,34 + 33,33 + 33,33.
- Kündigungsfristen: „3 Monate zum Ende der Mindestlaufzeit“, „1 Monat zum Monatsende“, Verlängerung um 12 Monate vs. unbefristet mit 1 Monat Frist (Verbraucherverträge ab 01.03.2022); Herleitung wird als Text ausgegeben; manuelle Korrektur bleibt bei Neuberechnung erhalten.
- Garantie vs. Gewährleistung: getrennte Fristen, Gewährleistung ab Übergabe.
- MHD vs. Verbrauchsdatum: nach MHD „prüfen“, nach Verbrauchsdatum „nicht mehr verzehren“.
- Duplikaterkennung beim CSV-Import (gleiche Buchung zweimal importiert, gleiche Beträge an gleichem Tag aber unterschiedliche Gegenpartei).
- Umbuchungen erscheinen nicht als Einnahme/Ausgabe in Auswertungen.
- Simulationsdaten: Produktivraum enthält nie `is_simulated = 1`.

### Übernahme-Test aus Version 0.1
Der E2E-Test „Altbestand aus 0.1“ braucht den alten Build unter `dist/_legacy` (sonst übersprungen):
```
git worktree add /tmp/legacy 664862a && cd /tmp/legacy && npm ci && npx vite build --outDir <repo>/dist/_legacy
```
(nach jedem `npm run build` neu kopieren, da `dist/` geleert wird).

### CSV-Bankformate
Die Bankprofile werden mit synthetischen Beispieldateien im Stil der jeweiligen Exporte getestet (`tests/csvImport.test.ts`). Echte Exporte prüft nur der Auftraggeber auf seinem Gerät; Formatabweichungen werden als neue synthetische Testdatei nachgebildet.

## 3. Testdaten
Nur synthetische Daten (Generator mit Seed). Keine echten Kontoauszüge, Verträge oder Dokumente im Repository oder im Firmen-OneDrive.

## 4. Abnahme
Jede Phase hat Abnahmekriterien (ENTWICKLUNGSPLAN.md). Eine Phase gilt als abgenommen, wenn alle automatisierten Tests grün sind, die manuelle iPhone-Checkliste erfüllt ist und der Auftraggeber freigibt.

## 5. Qualitätsziele
- Testabdeckung Domänenlogik ≥ 90 %, gesamt ≥ 70 %.
- App-Start (warm) < 1 s, Dashboard interaktiv < 2 s auf aktuellem iPhone [Zielwert, zu messen].
- Barrierefreiheit: Kontrast WCAG AA, Dynamische Schrift, VoiceOver-Beschriftungen.

## 6. Umgang mit instabilen End-to-End-Abläufen
- Seit 0.39.0 wiederholt Playwright einen gescheiterten Ablauf einmal (`retries: 1`). Gelingt er beim zweiten Versuch, meldet Playwright ihn als „flaky“; das wird im Projektstatus vermerkt.
- Beobachtet unter Last (zwei parallele Worker): vereinzelt „Altbestand“, „Einkaufsliste“, „Dokumente“; jeweils einzeln stabil. [OFFEN] Ursache noch nicht gefunden; Kandidat sind Wartezeiten beim Start des Datenbank-Workers.
- Ein Ablauf, der auch im zweiten Versuch scheitert, gilt als Fehler.
