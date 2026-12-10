# CLAUDE.md – Dauerhafte Projektregeln MyHome

Diese Datei gilt für jede KI-gestützte Arbeitssitzung in diesem Projekt. Ausführliche Inhalte stehen in `docs/`; hier stehen nur Regeln und Verweise.

## Projekt
MyHome: persönliche iPhone-App (nur ein Nutzer) für Finanzen, Haushalt, Organisation, Mietwohnung und Smart Home. 31 Module, siehe `docs/MODULKATALOG.md`.

## Sprache
- Kommunikation mit dem Auftraggeber, Dokumentation und gesamte App-Oberfläche: **Deutsch**.
- Code, Bezeichner, Commit-Typen: Englisch; Commit-Beschreibung darf Deutsch sein.

## Aktueller Stand
Siehe `docs/PROJEKTSTATUS.md`. Vor jeder Arbeit lesen. Nach jeder Arbeit aktualisieren, ebenso `CHANGELOG.md`.

## Freigabepflicht (niemals ohne ausdrückliche Zustimmung)
Grundlegende Technologiewahl · kostenpflichtige Dienste · wesentliche Architekturänderungen · Änderungen am Funktionsumfang · sicherheitsrelevante Kompromisse · möglicher Verlust persönlicher Daten · Veröffentlichung/Deployment · Git-Push · Übermittlung privater Daten an externe Dienste · destruktive Änderungen · reale Steuerung sicherheitskritischer Geräte · Arbeiten außerhalb des Projektordners · Beginn einer neuen Phase.
Gewöhnliche technische Detailentscheidungen trifft die KI selbst und dokumentiert sie.

## Verbindliche technische Regeln
1. Local-first, Offline-first. Keine Nutzdaten auf Servern.
2. Geld nur als ganzzahlige Cent-Werte + Dezimalbibliothek. Niemals `number`-Gleitkomma für Beträge.
3. Fristen: Herleitung speichern, manuelle Korrektur erhalten.
4. Garantie ≠ Gewährleistung; MHD ≠ Verbrauchsdatum.
5. Messwerte immer mit Herkunft (`manuell | gerät | simuliert`); Prognosen nie als Messwert.
6. Simulationsdaten nur im Datenraum `simulation`; Produktivraum enthält nie `is_simulated = 1`.
7. Module greifen nicht auf fremde Tabellen zu; nur Modul-API, Kern-Entitäten, Domain-Events (`docs/MODULVERKNUEPFUNGEN.md`).
8. Dokumente einmal speichern, per `link` referenzieren.
9. Krypto nur über WebCrypto bzw. etablierte Bibliotheken; keine eigene Kryptografie (`docs/SICHERHEITSKONZEPT.md`).
10. Keine Geheimnisse, Tokens, echten Daten oder Backups im Repository oder im Projektordner. Testdaten synthetisch.
11. Keine Fremdskripte/CDNs/Analytics; strikte CSP.
12. Jede Schemaänderung = versionierte Migration + Migrationstest; vor Migration automatisches Backup.
13. Keine externen Dienste/KI ohne Opt-in und Freigabe; private Daten nie ungefragt an KI.
14. Kritische Smart-Home-Aktionen: Sicherheitsklasse „hoch“, Bestätigung, keine reale Ausführung ohne F-HW-Freigabe.
15. Externe Befehle (Kurzbefehle, NFC, Sprache, Links) nur über den geprüften Befehlsweg: nie ohne Entsperren, nie ohne Bestätigung speichern.
16. Texte außerhalb der App (Kalender-Wecker, Widget-Daten, Kennzeichen) standardmäßig ohne Beträge und Namen.
17. Nur am Rechner getestete Funktionen als „noch nicht auf dem iPhone verifiziert“ kennzeichnen; keine vollständige Umsetzung behaupten, wo nur Simulation, Ersatzlösung oder Vorbereitung besteht.
18. UI: nur Dark Mode, Design-Tokens aus `docs/DESIGNKONZEPT.md`, Barrierefreiheit (WCAG AA).

## Arbeitsweise je Arbeitspaket
Code analysieren → Lösung wählen → implementieren → Tests schreiben → Tests ausführen → Fehler beheben → Regressionen prüfen → Doku, Status, Changelog aktualisieren → lokaler Git-Commit (sobald freigegeben, E-11). Kennzeichnung in Dokumenten: [BESTÄTIGT], [EMPFEHLUNG], [OFFEN], [ANNAHME], [UNVERIFIZIERT].

## Verweise
`docs/PROJEKTKONZEPT.md` (Landkarte aller Dokumente) · `docs/ARCHITEKTUR.md` · `docs/DATENMODELL.md` · `docs/TECHNOLOGIEVERGLEICH.md` · `docs/ENTWICKLUNGSPLAN.md` · `docs/TESTKONZEPT.md` · `docs/ENTSCHEIDUNGSPROTOKOLL.md` · `docs/RISIKEN.md` · `docs/KOSTENUEBERSICHT.md`
