# Projektkonzept MyHome

Stand: 08.12.2026 · Projektauftrag v0.3

## Vision [BESTÄTIGT]
MyHome ist eine persönliche iPhone-App, die Finanzen, Haushalt, Organisation, Mietwohnung und Smart Home zentral verwaltet. Sie spart Zeit und Geld, überwacht Fristen, erkennt Zusammenhänge zwischen Lebensbereichen, automatisiert Wiederkehrendes und wächst mit der künftigen Wohnung mit – bei möglichst 0 € laufenden Kosten.

## Kernidee: ein verknüpftes System statt 31 Einzel-Apps [EMPFEHLUNG]
Wenige gemeinsame Kern-Objekte (Gegenstand, Dokument, Termin/Frist, Aufgabe, Buchung, Kontakt, Wohnung/Raum) werden einmal erfasst und von allen Modulen referenziert. Beispiel: Die Waschmaschine wandert von der Wunschliste über Bestellung und Buchung ins Inventar; Rechnung, Garantie, Gewährleistung, Anleitung, Wartung und Smart-Home-Gerät hängen am selben Gegenstand.

## Ausgangslage
- Windows-Laptop (Firmengerät, Projektordner im Firmen-OneDrive – siehe RISIKEN.md R-01) und iPhone.
- Noch keine eigene Wohnung, keine Smart-Home-Hardware → Simulationsmodus.
- Projektordner bei Phase-0-Beginn leer; Entwicklungswerkzeuge (Git, Node.js) auf dem Laptop noch nicht geprüft.

## Leitentscheidungen (Empfehlungen, Freigabe ausstehend)
1. Technologie: installierbare Web-App (PWA), so gebaut, dass später ein Wechsel zu einer nativen Hülle (Capacitor) möglich ist.
2. Daten nur lokal, verschlüsselt; Backups clientseitig verschlüsselt in einem kostenlosen Cloud-Speicher.
3. Regelbasierte Intelligenz, KI optional.
4. Home Assistant als Smart-Home-Zentrale, Fernzugriff über VPN.

## Dokumentenlandkarte
| Thema | Datei |
|---|---|
| Anforderungen | ANFORDERUNGEN.md |
| Module | MODULKATALOG.md |
| Technologie | TECHNOLOGIEVERGLEICH.md |
| Architektur | ARCHITEKTUR.md |
| Daten | DATENMODELL.md, MODULVERKNUEPFUNGEN.md |
| Design | DESIGNKONZEPT.md |
| Sicherheit / Backup | SICHERHEITSKONZEPT.md, BACKUPKONZEPT.md |
| Smart Home / Simulation | SMART-HOME-KONZEPT.md, SIMULATIONSKONZEPT.md |
| Qualität | TESTKONZEPT.md |
| Planung | ENTWICKLUNGSPLAN.md, KOSTENUEBERSICHT.md, RISIKEN.md |
| Steuerung | ENTSCHEIDUNGSPROTOKOLL.md, PROJEKTSTATUS.md, PHASE0-ABSCHLUSSBERICHT.md, OCR-ENTSCHEIDUNGSVORLAGE.md, ENTSCHEIDUNGSVORLAGE-PWA-NATIV.md, ENTSCHEIDUNGSVORLAGE-FERNZUGRIFF.md |
