# Soll-Ist-Matrix aller 31 Module (Phase 11.11)

Stand: 10.12.2026 · App-Version 0.50.0 · Grundlage: `docs/MODULKATALOG.md`, Projektauftrag v0.3, Phasen 1–11.

**Statusbegriffe**
- **umgesetzt** – Sollumfang in der App vorhanden und automatisiert getestet.
- **teilweise** – Kern vorhanden, einzelne Sollfunktionen fehlen (Spalte „Lücke“).
- **Ersatzlösung** – Ziel wird auf anderem Weg erreicht, weil die PWA es technisch nicht direkt kann.
- **simuliert** – funktioniert nur mit simulierten Geräten/Daten; reale Anbindung fehlt (meist Freigabe F-HW).
- **vorbereitet** – Schnittstelle/Datenformat vorhanden, Gegenstück fehlt.
- **nicht möglich (PWA)** – nur mit nativer App (E-03, kostenpflichtig) erreichbar.
- **ausgeschlossen** – laut Auftrag nicht gewünscht.

Zusatz **iPhone**: ✔ auf dem iPhone geprüft (Prüflisten 08.–10.12.2026) · ○ nur am Rechner getestet, **noch nicht auf dem iPhone verifiziert**.

| Nr | Modul | Status | iPhone | Lücke / Einschränkung |
|---|---|---|---|---|
| 01 | Dashboard | umgesetzt | ✔ | Glocke mit Erinnerungen neu (○) |
| 02 | Haushaltsbuch | umgesetzt | ✔ | Bankanbindung ausgeschlossen; CSV-Profile nur mit einer echten Bank geprüft |
| 03 | Finanzplanung | umgesetzt | ✔ | – |
| 04 | Verträge & Abos | umgesetzt + Ersatzlösung | ✔ | Erinnerungen über Kalender-Wecker statt Push (E-12) |
| 05 | Versicherungen | umgesetzt | ✔ | – |
| 06 | Bestellungen & Retouren | teilweise | ✔ | Sendungsverfolgung nur manuell (externer Dienst nicht freigegeben) |
| 07 | Wunschliste | teilweise | ✔ | Preise nur manuell; automatische Preisüberwachung bräuchte Server |
| 08 | Kalender | umgesetzt + Ersatzlösung | ✔ | Apple-Kalender nur per Export (ICS), kein Lesezugriff |
| 09 | Aufgaben | umgesetzt + Ersatzlösung | ✔ | Erinnerung wie 04 |
| 10 | Einzugsplanung | umgesetzt | ✔ | Wohnungssuche ausgeschlossen |
| 11 | Wohnungsinventar | umgesetzt | ✔ | – |
| 12 | Garantieverwaltung | umgesetzt | ✔ | – |
| 13 | Bedienungsanleitungen | umgesetzt | ✔ | – |
| 14 | Reinigung & Haushalt | umgesetzt | ✔ | – |
| 15 | Wäschemanagement | umgesetzt | ✔ | MyWardrobe ausgeschlossen |
| 16 | Lebensmittel & Vorräte | umgesetzt | ✔ | Produktdaten-Abfrage (Open Food Facts) bewusst nicht (E-15) |
| 17 | Einkaufsliste | umgesetzt | ✔ | – |
| 18 | Kochbuch & Essensplanung | umgesetzt | ✔ | – |
| 19 | Abfallkalender | umgesetzt | ✔ | – |
| 20 | Strom & Energie | umgesetzt | ✔ | Gerätewerte nur simuliert (F-HW-1) |
| 21 | Heizung & Raumklima | umgesetzt | ✔ | Außenwerte manuell (Wetterdienst nicht freigegeben); keine Gerätesteuerung |
| 22 | Wasserverbrauch | umgesetzt | ✔ | wie 20 |
| 23 | Smart Home | simuliert + vorbereitet | ○ (11.8) | Home-Assistant-Adapter gegen Nachbau getestet; reale Geräte erst nach F-HW-1; 15 Gerätearten, Diagnose, Alarme (11.8); Fernzugriff App-Seite vorbereitet, Tunnel/VPN offen (E-10) |
| 24 | Automatisierungen | simuliert | ○ (11.7/11.10) | Ausführung nur bei geöffneter App; dauerhafter Betrieb nur in Home Assistant; Anwesenheits-Auslöser und Vorschläge neu |
| 25 | Wartung & Reparaturen | umgesetzt | ✔ | – |
| 26 | Mietwohnungsverwaltung | umgesetzt | ✔ | – |
| 27 | Dokumentenverwaltung | umgesetzt + Ersatzlösung | ✔ | OCR lokal (Tesseract.js); kein Teilen-Ziel (Share Extension nur nativ) |
| 28 | Notfallzentrale | umgesetzt | ✔ | nur nach Entsperren (E-09), Notfallblatt zum Drucken |
| 29 | Intelligenter Assistent | umgesetzt | ✔ / ○ (11.10) | regelbasiert, keine KI (E-16); neu: Sparpotenzial, Automatisierungs-Vorschläge, Ermüdungsschutz |
| 30 | iPhone-Integration | Ersatzlösung + nicht möglich (PWA) | ○ (Phase 11) | siehe Tabelle unten |
| 31 | Einstellungen & Sicherheit | umgesetzt | ✔ / ○ (11.1) | automatische Sicherungen nur im App-Speicher; iCloud-Ablage per Tipp (E-06) |

## Modul 30 im Detail (Stand nach Phase 11)
| Funktion | Status | Wie |
|---|---|---|
| Apple-Kurzbefehle | Ersatzlösung ○ | Befehl über Zwischenablage → „Aus Kurzbefehl einfügen“ (15 Vorlagen, `docs/KURZBEFEHLE.md`); Links öffnen Safari (am 10.12. bestätigt) |
| Siri | Ersatzlösung ○ | Siri startet Kurzbefehle per Namen; freie Sätze über „Text diktieren“ → lokale Erkennung |
| Sprachsteuerung | umgesetzt (lokal) ○ | Tastatur-Diktat + regelbasierte Erkennung, Rückfrage, Bestätigung |
| Widgets | vorbereitet + Ersatzlösung ○ | Datenformat myhome-widget/1, Kurzbefehle-Widget, Momentaufnahme-Datei; echte Widgets nicht möglich (PWA) |
| Benachrichtigungen | Ersatzlösung ○ | Erinnerungszentrale in der App + Kalender-Wecker; Push nicht umgesetzt (E-12 offen) |
| App-Kennzeichen | umgesetzt ✔ | Badging API, nur bei geöffneter App aktualisiert |
| NFC | Ersatzlösung ○ | Kurzbefehle-NFC-Automation + Tag-Kennung; kein Web NFC |
| Standort/Anwesenheit | Ersatzlösung ○ | manuell, Kurzbefehl-Automation Ankommen/Verlassen, einmalige Standortprüfung; kein Geofencing |
| Teilen-Menü (empfangen) | nicht möglich (PWA) | Dateien über „Datei wählen“ |
| Kamera, Barcode, OCR | umgesetzt ✔ | lokal, selbst gehostet |
| Automatische Sicherung | umgesetzt (Gerät) ○ | verschlüsselte, geprüfte Versionen im App-Speicher; iCloud nur per Tipp |

## Gefundene Lücken und Umgang
| Lücke | Ursache | Umgang |
|---|---|---|
| Kein Push bei geschlossener App | PWA braucht Push-Server | E-12 offen (Vorlage: eigener Cloudflare Worker, neutraler Text) |
| Kein vollautomatisches iCloud-Backup | keine Hintergrundausführung, kein Dateisystemzugriff | Versionen auf dem Gerät + Erinnerung; dauerhaft nur nativ |
| Echte Widgets, Teilen-Ziel, Geofencing, Core NFC | nur nativ (Apple-Konto 99 €/Jahr, E-03) | Ersatzlösungen; Neubewertung nach Praxis |
| Reale Smart-Home-Geräte | keine Hardware, F-HW-1 offen | Simulator + Adapter-Tests; Fernzugriff vorbereitet (E-10) |
| Sendungsverfolgung, Preisüberwachung, Wetter | externe Dienste nicht freigegeben | manuelle Eingabe |
| Phase-11-Funktionen auf dem iPhone | Test nur am Rechner | `docs/PRUEFLISTE-IPHONE-PHASE11.md` |
