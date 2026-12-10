# Anforderungen

Stand: 08.12.2026 · Quelle: Master-Projektauftrag v0.3 (08.12.2026)
Kennzeichnung: **[BESTÄTIGT]** vom Auftraggeber vorgegeben · **[EMPFEHLUNG]** technische Ergänzung · **[OFFEN]** Klärung nötig

## 1. Rahmenbedingungen [BESTÄTIGT]
| ID | Anforderung | Bewertung der Machbarkeit (Variante B) |
|---|---|---|
| R-01 | Nur persönliche Nutzung auf dem iPhone | ✅ |
| R-02 | Oberfläche vollständig Deutsch | ✅ |
| R-03 | Lokale Datenspeicherung primär | ✅ (OPFS); Persistenz nicht garantiert → R-04 zwingend |
| R-04 | Verschlüsseltes Cloud-Backup | ✅ clientseitig; Automatik nur bei geöffneter App |
| R-05 | Offline-First für Grundfunktionen | ✅ |
| R-06 | Nur Dark Mode | ✅ |
| R-07 | Apple-inspiriertes Design + professionelle Dashboards | ✅ |
| R-08 | Modular, herstellerunabhängig | ✅ |
| R-09 | Konfigurierbares Dashboard | ✅ |
| R-10 | Module einzeln (de)aktivierbar | ✅ |
| R-11 | Sichere Authentifizierung, möglichst Face ID | ✅ über Passkey (WebAuthn); Schlüsselableitung via PRF ab iOS 18.4 |
| R-12 | Home Assistant bevorzugt | ✅ (HTTPS + CORS nötig) |
| R-13 | Optionale Herstelleranbindungen | ⚠️ je Hersteller prüfen (CORS, Cloud-APIs) |
| R-14 | Sicherer Fernzugriff | ✅ über VPN |
| R-15 | Programmierte Regeln als Basis | ✅ |
| R-16 | Optionale KI-Schnittstellen | ✅ |
| R-17 | Simulationsmodus | ✅ |
| R-18 | Möglichst 0 € laufend | ✅ |
| R-19 | Kostenpflichtiges nur nach Genehmigung | ✅ Prozess |
| R-20 | Selbstständiger Entwicklungsprozess | ✅ Prozess (CLAUDE.md) |
| R-21 | Mehrere Wohnungen / Umzüge | ✅ `residence` |
| R-22 | Keine Pflicht-Hardware | ✅ |

## 2. Ausgeschlossen [BESTÄTIGT]
Wohnungssuche, automatische Bankanbindung, Trade-Republic-Anbindung, MyWardrobe, Pflicht-KI, Pflicht-Smart-Home-Hardware, Mehrbenutzer, eigene Windows-/iPad-App.

## 3. Fachliche Pflichtregeln [BESTÄTIGT]
| ID | Regel |
|---|---|
| F-01 | Finanzberechnungen exakt, ohne Gleitkommafehler |
| F-02 | Kündigungsfristen nachvollziehbar berechnet und manuell korrigierbar |
| F-03 | Garantie und gesetzliche Gewährleistung getrennt |
| F-04 | MHD und Verbrauchsdatum fachlich korrekt unterschieden |
| F-05 | Keine Verbrauchswerte aus nicht vorhandenen Messdaten ableiten oder als gemessen darstellen |
| F-06 | Gerätekompatibilität nie ohne technische Prüfung voraussetzen |
| F-07 | Kritische Geräteaktionen sicherheitsorientiert |
| F-08 | Grundlegende Intelligenz ohne kostenpflichtige KI |
| F-09 | Keine Übertragung privater Daten an KI ohne ausdrückliche Zustimmung |
| F-10 | Dokumente einmal speichern, dann referenzieren |
| F-11 | Simulationsdaten nie unbemerkt in Produktivdaten; eindeutig gekennzeichnet |
| F-12 | Daten möglichst nur einmal erfassen; Module verknüpft, keine Redundanz |

## 4. Funktionsumfang
31 Module laut Auftrag [BESTÄTIGT]; Zuordnung, Phase und Machbarkeit: MODULKATALOG.md.

## 5. Qualitätsanforderungen [BESTÄTIGT]
Globale Suche, Schnellerfassung, Papierkorb, Änderungshistorie, DB-Migrationen, automatisierte Tests, Validierung, Fehlerbehandlung, zentrales Benachrichtigungssystem, strukturierte Protokollierung, Datenexport, Barrierefreiheit, Performance, Offline, Wiederanlauf, Modulgrenzen, versionierte Schnittstellen, dokumentierte Entscheidungen, sichere Updates, reproduzierbare Builds, Abhängigkeitsmanagement. Umsetzung: ARCHITEKTUR.md, TESTKONZEPT.md.

## 6. Ergänzende Anforderungen [EMPFEHLUNG]
| ID | Anforderung | Grund |
|---|---|---|
| E-R-01 | Wiederherstellungsschlüssel beim Einrichten | sonst Datenverlust bei vergessener Passphrase |
| E-R-02 | Datenschutz-Modus (Beträge ausblenden) | Schutz vor Mitlesen |
| E-R-03 | Erinnerungen über Kalender-Export (ICS) | PWA hat keine lokalen Benachrichtigungen |
| E-R-04 | Speicherpersistenz-Status in Einstellungen | Transparenz über PWA-Risiko |
| E-R-05 | Sicherer Modus beim Start | Wiederanlauf bei fehlerhaftem Modul |

## 7. Technisch eingeschränkte Anforderungen (Variante B) [OFFEN – Freigabe als Kompromiss]
Widgets, Siri, direktes NFC, Geofencing, lokale Benachrichtigungen, Hintergrund-Backups, Empfangen über das Teilen-Menü, automatische Preisüberwachung im Hintergrund, Apple-Kalender lesen. Details: MODULKATALOG.md, TECHNOLOGIEVERGLEICH.md.

**Stand nach Phase 11 (10.12.2026):** Für jede dieser Anforderungen wurden Alternativen geprüft und, wo zuverlässig möglich, Ersatzlösungen gebaut: Kurzbefehle über die Zwischenablage, lokale Spracherkennung, NFC über Kurzbefehle-Automation, Anwesenheit über Kurzbefehle und einmalige Standortprüfung, Erinnerungszentrale und Kalender-Wecker, automatische Sicherungen auf dem Gerät, Widget-Datenformat mit Kurzbefehle-Widget. Weiterhin nur nativ: echte Widgets, Teilen-Ziel, Geofencing, Core NFC, lokale Mitteilungen bei geschlossener App, Hintergrund-Backups in iCloud. Übersicht: `docs/SOLL-IST-MATRIX.md`.

## 8. Ergänzende Anforderungen aus Phase 11 [BESTÄTIGT durch Auftrag 10.12.2026]
| ID | Anforderung | Umsetzung |
|---|---|---|
| P11-R-01 | Keine Beträge oder Namen auf Sperrbildschirm, in Kalender-Weckern oder Widget-Daten ohne ausdrückliche Wahl | Standard „neutral“ in Erinnerungen und Widgets |
| P11-R-02 | Externe Befehle (Kurzbefehl, NFC, Sprache) umgehen nie die App-Sperre und speichern nie ohne Bestätigung | Befehlsweg (ADR-047) |
| P11-R-03 | Keine Dauerortung; Standort nur auf Knopfdruck, Wohnung gerundet | ADR-049 |
| P11-R-04 | Funktionen nur am Rechner getestet sind als „noch nicht auf dem iPhone verifiziert“ zu kennzeichnen | Prüfliste Phase 11 |
