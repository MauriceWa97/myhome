# iPhone-Prüfliste Phase 11

Stand: 10.12.2026 · ab Version 0.49.0 · Gerät: iPhone 14 Plus, iOS 27.2.1

Bitte jeweils „ok“ oder kurz beschreiben, was passiert. Nur synthetische Testdaten verwenden oder den Datenraum Simulation.

| # | Prüfung | Erwartung |
|---|---|---|
| P11-1 | Einstellungen → Backup → „Jetzt automatisch sichern“ | Neue Version erscheint mit „geprüft“ |
| P11-2 | App schließen (Home-Taste/Wischen), nach 1 Minute wieder öffnen und entsperren | In der Versionsliste kommt eine Version „beim Verlassen“ oder „beim Start“ dazu (Abstand mind. 60 min beachten) |
| P11-3 | „Neueste Sicherung in iCloud ablegen“ → In Dateien sichern → iCloud Drive | Datei liegt in iCloud Drive, Status „in iCloud abgelegt“ |
| P11-4 | Einstellungen → Erinnerungen → Einstellungen → „In Apple Kalender übernehmen“ → Datei öffnen → Hinzufügen | Termine mit Wecker im Kalender; Text neutral („MyHome: …“) |
| P11-5 | Kurzbefehle-App: Kurzbefehl mit „Text“ (`myhome:typ=aufgabe&titel=Test`) → „In Zwischenablage kopieren“ → „App öffnen“ | Wird MyHome bei „App öffnen“ angeboten? (ja/nein) |
| P11-6 | MyHome → + → „Aus Kurzbefehl einfügen“ | iOS fragt nach Einfügen-Erlaubnis; Formular mit „Test“ erscheint |
| P11-7 | + → „Sagen oder schreiben“ → Mikrofon der Tastatur → „füge zwei Liter Milch zur Einkaufsliste hinzu“ | Formular Einkauf: Milch, 2, l |
| P11-8 | Siri: „Hey Siri, <Name des Kurzbefehls>“ | Kurzbefehl läuft, Befehl landet in der Zwischenablage |
| P11-9 | Einstellungen → NFC-Tags: Tag anlegen, Befehl kopieren; Kurzbefehle → Automation → NFC mit einem echten Tag (falls vorhanden) | Nach Scan und Einfügen führt MyHome die Aktion aus |
| P11-10 | Einstellungen → Anwesenheit → „Hier ist meine Wohnung“ | iOS fragt einmal nach dem Standort; Wohnung gesetzt |
| P11-11 | Kurzbefehle → Automation → Verlassen/Ankommen mit Befehl 12/13 | Nach Einfügen wechselt der Status; Verlauf zeigt „Kurzbefehl“ |
| P11-12 | Einstellungen → Widgets → „Momentaufnahme sichern“ | Datei `myhome-widget.json` in Dateien; enthält ohne „Ausführlich“ keine Beträge |
| P11-13 | Glocke auf der Übersicht | Zähler stimmt mit „Verlauf“ überein; Tippen öffnet den Eintrag |
