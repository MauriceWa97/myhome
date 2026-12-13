# Changelog

Format angelehnt an „Keep a Changelog“; Versionen nach SemVer.

## [0.50.3] – 2026-12-13 · Praxisphase: Masken und Updates

### Behoben
- Masken (z. B. „Konto anlegen“) haben oben rechts einen Schließen-Knopf; nach unten Wischen am Griff schließt sie; der Kopf bleibt beim Scrollen sichtbar; Scrollen in der Maske schiebt die Seite dahinter nicht mehr mit.
- Nach dem Schließen der Tastatur setzt MyHome die verschobene Ansicht zurück (bekannter iOS-Fehler, durch den feste Elemente „hängen“).
- Die App sucht jetzt bei jedem Zurückkehren nach Updates; die Karte „Update verfügbar“ erscheint dadurch zuverlässiger. Eingespielt wird weiterhin erst nach Bestätigung.
- **Noch nicht auf dem iPhone verifiziert.**

## [0.50.2] – 2026-12-13 · Praxisphase: Streifen unten (iPhone 14 Plus)

### Behoben
- Schwarzer Streifen unter der Tab-Leiste in der Home-Bildschirm-App: iOS meldet das Fenster dort um die Höhe der Statusleiste zu kurz (Screenshot vom 13.12.2026, 47 pt). MyHome misst diese Lücke beim Start und bei Drehung und verlängert App-Rahmen, Tab-Leiste, Plus-Knopf, Hinweise und Blätter entsprechend nach unten (`src/platform/viewportFix.ts`). **Noch nicht auf dem iPhone verifiziert.**

## [0.50.1] – 2026-12-13 · Praxisphase: Darstellung iPhone 14 Plus

### Behoben
- Der App-Rahmen ist jetzt fest an die Bildschirmränder gebunden; im Home-Bildschirm-Modus von iOS kann unten kein freier Streifen mehr entstehen. Geprüft bei 428 × 926 pt am Rechner, **noch nicht auf dem iPhone verifiziert**.

## [0.50.0] – 2026-12-10 · Phase 11, Arbeitspakete 11.8–11.11

### Hinzugefügt
- **Smart Home (11.8):** neue Gerätearten Rauchmelder, Wassermelder, Bewegungsmelder (nur lesend), Geschirrspüler und Rollladen; Diagnose mit Erreichbarkeit, letzter Meldung, Batterie und Fehlern; Hinweise bei Rauch-/Wasseralarm und nicht erreichbaren Geräten; simulierte Auslöser im Simulationsraum; Home Assistant erkennt die neuen Arten und begründet, warum andere Entitäten nicht übernommen werden.
- **Fernzugriff (11.9):** Einstellungen → Fernzugriff mit Adresse für Heimnetz und unterwegs (nur https). Verbindung zuerst lokal, sonst unterwegs, automatische Wiederverbindung – gesperrt, bis reale Geräte freigegeben sind (F-HW-1).
- **Assistent (11.10):** Sparpotenzial bei häufigen kleinen Ausgaben, Vorschläge für Automatisierungen, gleichartige Hinweise gebündelt, Vorschlag zum Abschalten oft ausgeblendeter Regeln.

### Dokumentation
- Soll-Ist-Matrix aller 31 Module (`docs/SOLL-IST-MATRIX.md`), Abschlussbericht Phase 11 (`docs/ABSCHLUSSBERICHT-PHASE11.md`); Anforderungen, Architektur, Modulkatalog, Entwicklungsplan, Risiken (R-17 bis R-20), Entscheidungen (ADR-052 bis 054) und CLAUDE.md aktualisiert.

### Hinweis
- Nur am Rechner getestet, **noch nicht auf dem iPhone verifiziert**.

## [0.49.0] – 2026-12-10 · Phase 11, Arbeitspakete 11.1–11.7

### Hinzugefügt
- **Automatische Sicherungen (11.1):** verschlüsselte Versionen im App-Speicher beim Start, nach Änderungen, beim Verlassen und nach Zeitplan; jede Version wird zurückgelesen und geprüft; Aufbewahrung 7 Versionen/30 Tage; Status, Versionsliste mit Prüfen/Wiederherstellen/„In iCloud“; Assistent warnt bei Fehlern und überfälliger iCloud-Ablage. Neue Seite Einstellungen → Backup.
- **Erinnerungszentrale (11.2):** Glocke auf der Übersicht, Verlauf, Anstehend, Einstellungen je Kategorie (Vorlauf), Priorität, Uhrzeit, Ruhezeit, tägliche/wöchentliche Zusammenfassung; „In Apple Kalender übernehmen“ mit Weckern, standardmäßig neutraler Text.
- **Kurzbefehle (11.3):** Befehle über die Zwischenablage („+ → Aus Kurzbefehl einfügen“), Befehlsbaukasten, neue Befehle für Einnahme, Termin, Bestellung, Öffnen, Backup, Dokument, Anwesenheit, Szene, Gerät; Safari-Übergabe „Eintrag kopieren“. Anleitung `docs/KURZBEFEHLE.md`.
- **Sprache (11.4):** „Sagen oder schreiben“ im +-Menü; lokale deutsche Erkennung von Beträgen, Mengen, Daten und Befehlen, Rückfrage bei Unsicherheit.
- **Widgets (11.5):** Vorschau und Momentaufnahme (Format myhome-widget/1), standardmäßig ohne Beträge und Namen; Kurzbefehle-Widget als Schnellzugriff. Echte Widgets brauchen eine native App. Anleitung `docs/WIDGETS.md`.
- **NFC-Tags (11.6):** Tags anlegen, Befehl für die Kurzbefehle-NFC-Automation, Verlauf, Simulation.
- **Anwesenheit (11.7):** zu Hause/unterwegs von Hand, per Kurzbefehl oder einmaliger Standortprüfung; Verzögerungen gegen Flattern, Verlauf; Automatisierungen mit Auslöser „Wohnung verlassen/erreicht“.

### Hinweis
- Alles nur am Rechner (Chrome) getestet, **noch nicht auf dem iPhone verifiziert**; Prüfliste `docs/PRUEFLISTE-IPHONE-PHASE11.md`.

## [0.48.0] – 2026-12-10 · Praxisphase: Darstellung iPhone 14 Plus

### Behoben
- Übersicht: Kacheln ohne festen Mindestplatz nach unten; breite Kacheln sind nur noch so hoch wie ihr Inhalt, Kachel-Text einheitlich 15 pt.
- Statusleiste: Inhalte scheinen beim Scrollen nicht mehr unter Uhrzeit und Akku durch (dunkler Hintergrund in Höhe der Statusleiste).
- Etwas mehr Abstand zwischen Statusleiste und Seitentitel; seitliche Ränder und Tab-Leiste berücksichtigen die sicheren Bereiche auch im Querformat; kein seitliches Verrutschen mehr.

## [0.47.0] – 2026-12-10 · Praxisphase: Wartung

### Geändert
- Modul-Bildschirme werden erst beim Öffnen geladen: Start-Download 1,25 MB → 0,94 MB (330 → 263 KB gzip). Offline bleibt alles verfügbar, weil der Service Worker alle Teile vorhält.
- Build-Werkzeuge: glob und minimatch über `overrides` auf fehlerbereinigte Versionen gehoben; `npm audit` meldet 0 Schwachstellen.

### Behoben
- Sprung zu einem Eintrag in einem anderen Modul (z. B. „Zur Bestellung“) konnte beim Nachladen das Ziel verlieren; das Ziel wird jetzt erst nach dem Einblenden zurückgesetzt.

## [0.46.0] – 2026-12-10 · Phase 10, Arbeitspaket 10.2

### Hinzugefügt
- **Schnellvorlagen:** häufige Einträge (Ausgabe, Aufgabe, Einkauf, Vorrat, Zählerstand) als Vorlage speichern (Einstellungen → iPhone-Integration); sie stehen oben im +-Menü und öffnen mit einem Tipp das vorausgefüllte Formular. Höchstens 12 Vorlagen je Datenraum; ungültige Werte werden abgelehnt.

### Geändert
- Link-Test auf dem iPhone ergab: iOS öffnet Links aus Kurzbefehlen in Safari, nicht in MyHome. Die Seite „iPhone-Integration“ stellt deshalb die Schnellvorlagen nach vorne; Links bleiben für den Fall eines iOS-Updates.

### Dokumentation
- Abschlussbericht `docs/ABSCHLUSSBERICHT.md`.

## [0.45.0] – 2026-12-09 · Phase 10, Arbeitspaket 10.5

### Geändert
- Fehlgeschlagene Bestätigungen (Face ID oder Passphrase) für Smart-Home-Aktionen der Sicherheitsklasse „hoch“ werden im Fehlerprotokoll vermerkt, ohne die Eingabe.

### Dokumentation
- Gesamtprüfung `docs/GESAMTPRUEFUNG-PHASE10.md`: Regression, Leistung, Sicherheitsreview, offene Punkte.
- Entscheidungsvorlage Web-Push `docs/ENTSCHEIDUNGSVORLAGE-WEBPUSH.md` (E-12).

## [0.44.0] – 2026-12-09 · Phase 10, Arbeitspaket 10.3

### Hinzugefügt
- **Kennzeichen am App-Symbol** (Einstellungen → iPhone-Integration): Zahl offener Hinweise am MyHome-Symbol, wahlweise aus, nur wichtige oder alle. Standard aus. Zählt nur den persönlichen Datenraum, nie die Simulation. Aktualisiert sich, solange MyHome geöffnet ist; es werden keine Mitteilungen gesendet und kein Dienst genutzt. iOS verlangt dafür die Erlaubnis für Mitteilungen.

### Geändert
- „Kurzbefehle & Links“ heißt jetzt „iPhone-Integration“ und enthält auch das Kennzeichen.

## [0.43.0] – 2026-12-09 · Phase 10, Arbeitspaket 10.1

### Hinzugefügt
- **Schnellerfassung per Link:** `…/myhome/#/neu?typ=…` füllt ein Formular vor (Ausgabe, Aufgabe, Einkauf, Vorrat verbraucht, Zählerstand, Link-Test). Gespeichert wird nie automatisch, sondern erst nach dem Entsperren und mit „Speichern“. Ungültige Links zeigen „Link nicht lesbar“ und speichern nichts.
- **Einstellungen → Kurzbefehle & Links:** Test-Link und Link-Baukasten zum Kopieren für die App „Kurzbefehle“ (Siri, NFC, Standort).
- Hinweis auf der Einrichtungsseite, wenn ein Link in Safari statt in der installierten App geöffnet wurde (iOS trennt die Daten von Safari und Home-Bildschirm-App).
- Schnellerfassung (+) hat zusätzlich „Einkauf“ und „Zähler“.

## [0.42.0] – 2026-12-09 · Phase 9, Arbeitspaket 9.3

### Hinzugefügt
- **Wochenrückblick** im Assistenten (Reiter „Woche“): Ausgaben gegenüber der Vorwoche mit den größten Kategorien, erledigte, überfällige und anstehende Aufgaben, Fristen der nächsten 14 Tage, Weggeworfenes und bald Ablaufendes, Verbrauch je Zähler gegenüber der Vorwoche, neue und erledigte Hinweise. Nur aus aktiven Modulen, nichts wird gespeichert.
- Neue Assistent-Regeln mit „Warum?“, Datenpunkten und nächstem Schritt:
  - **Resteverwertung** (Kochbuch + Vorräte): Rezepte, die bald ablaufende Vorräte verwenden (Vorlauf einstellbar).
  - **Weggeworfen** (Vorräte): Monatsrückblick mit geschätztem Wert aus den eingetragenen Preisen (Schwellen einstellbar).
  - **Hausrat unterversichert?** (Versicherungen + Inventar): Kaufpreise im Inventar gegen die Versicherungssumme, Hinweis auf § 75 VVG und Unterversicherungsverzicht.
  - **Fenster offen, Heizung läuft** (Smart Home): Fensterkontakt offen und Thermostat im selben Raum heizt.
  - **Batterie schwach** (Smart Home): Geräte unter einstellbarem Ladestand.
- Bestehende Regeln für Wartung, Reklamationen, Lebensmittel, Mindestbestand, Raumklima, Zählerablesung, Verbrauchsauffälligkeit und Nachzahlung zeigen jetzt ebenfalls Datenpunkte und einen nächsten Schritt.

### Geändert
- Regeln können weitere Module voraussetzen; ist eins davon aus, erscheint die Regel nicht (z. B. Resteverwertung ohne Vorräte).

## [0.41.0] – 2026-12-09 · Phase 9, Arbeitspaket 9.2

### Hinzugefügt
- Neue Assistent-Regeln für Finanzen, jeweils mit „Warum?“, Datenpunkten und nächstem Schritt:
  - **Budget-Hochrechnung:** ab dem 7. des Monats (einstellbar) Hinweis, wenn ein Budget beim aktuellen Tempo bis Monatsende überschritten würde, mit Tagesbetrag, der noch passt.
  - **Ungewöhnlich hohe Ausgabe:** Einzelbuchung der letzten 14 Tage, die mindestens 3-mal so hoch ist wie üblich in ihrer Kategorie (Faktor und Mindestbetrag einstellbar).
  - **Kategorie-Anstieg:** letzter voller Monat mindestens 50 % und 30 € über dem Durchschnitt der drei Monate davor (einstellbar).
  - **Abo ohne Vertrag:** regelmäßige gleich hohe Abbuchungen an denselben Empfänger, zu denen kein Vertrag eingetragen ist.
  - **Preiserhöhung:** neuer höherer Vertragspreis mit Hinweis auf ein mögliches Sonderkündigungsrecht (Strom/Gas, Telefon/Internet).
  - **Doppelt versichert?:** mehrere aktive Versicherungen derselben Art.

## [0.40.0] – 2026-12-09 · Phase 9, Arbeitspaket 9.1

### Hinzugefügt
- Assistent (Übersicht → Hinweise → „Assistent: Hinweise und Regeln“): offene Hinweise nach Wichtigkeit, „Warum?“ mit Begründung, Datenpunkten, nächstem Schritt und Sprung ins passende Modul.
- Hinweise lassen sich auf morgen oder 7 Tage zurückstellen, ausblenden und unter „Früher“ wieder anzeigen.
- Regelkatalog nach Bereich: jede Regel einzeln an/aus, einstellbare Schwellen (zunächst Backup-Alter, Vorlauf für bald ablaufende Lebensmittel, Vorschau der Liquiditätsprognose).
- Alle Hinweise entstehen lokal aus festen Regeln; nichts wird an einen Dienst gesendet.

### Geändert
- Datenbank: Kernmigration v4 (Hinweise mit Datenpunkten, nächstem Schritt, Ziel, Zurückstellen).

### Behoben
- Einkauf abschließen: Der vorbelegte Betrag konnte in eine bereits begonnene Eingabe springen (z. B. „2,385,87“).

 – 2026-12-09 · Phase 8, Arbeitspaket 8.4

### Hinzugefügt
- Gerätewerte werden zu Messwerten: Ein Zähler-Messgerät (neu, z. B. aus Home Assistant ein Energiezähler) trägt einmal pro Tag den Stand in einen gewählten Zähler ein (Wh/L werden umgerechnet). Sensoren und Thermostate mit Raum liefern höchstens alle 30 Minuten einen Raumklima-Wert.
- Herkunft „Gerät“ bzw. im Simulationsraum „simuliert“; die bekannten Plausibilitätsprüfungen gelten weiter. Auffällige Werte (z. B. Rückgang) werden nicht übernommen, sondern im Geräteprotokoll vermerkt.
- Entscheidungsvorlage E-10 Fernzugriff (`docs/ENTSCHEIDUNGSVORLAGE-FERNZUGRIFF.md`), Empfehlung Tailscale mit „Serve“.

### Geändert
- Datenbank: Migration `smarthome.devices` v2 (Zuordnung Gerät → Zähler, Raumklima an/aus).

 – 2026-12-09 · Phase 8, Arbeitspaket 8.3

### Hinzugefügt
- Automatisierungen (Zuhause → Automatisierungen) mit Szenen, Regeln und Verlauf.
- Szenen: mehrere Gerätebefehle auf einen Tipp; enthält eine Szene Aktionen der Klasse „hoch“, fragt sie nach Face ID oder Passphrase.
- Regeln: Auslöser Uhrzeit (mit Wochentagen), Gerätezustand (z. B. Fenster offen, Temperatur über 24 °C) oder nur von Hand; optional nur in einem Zeitfenster; Aktionen sind Gerätebefehle oder Szenen. Aktionen der Klasse „hoch“ sind in Regeln nicht möglich.
- Neue und geänderte Regeln sind zunächst aus. Beim Aktivieren warnt MyHome vor Konflikten (gleiche Zeit, gegensätzliche Befehle) und möglichen Schleifen.
- Schleifenschutz: Abbruch nach 3 Regeln hintereinander und bei mehr als 3 Auslösungen einer Regel pro Minute.
- Trockenlauf zeigt, was passieren würde, ohne etwas zu schalten; jede Ausführung steht im Verlauf.
- Regeln laufen nur bei geöffneter, entsperrter App.

 – 2026-12-09 · Phase 8, Arbeitspaket 8.2

### Hinzugefügt
- Home-Assistant-Adapter (noch ohne Bedienoberfläche, nicht mit einem echten Server verbunden): WebSocket-Anmeldung mit Token, vollständiger Stand und Live-Zustandsänderungen, Dienstaufrufe, Wiederverbindung mit wachsender Wartezeit, kein erneuter Versuch bei abgelehntem Token.
- Abbildung von Licht, Schalter, Thermostat, Fenster-/Türkontakt, Temperatur-/Feuchtesensor, Saugroboter, Schloss und Ventil auf das MyHome-Gerätemodell; verschwundene oder nicht verfügbare Entitäten werden als „nicht erreichbar“ geführt.
- Befehle an Home Assistant laufen durch dieselben Sicherheitsklassen und dasselbe Protokoll wie simulierte Geräte.
- Getestet gegen eine nachgebaute Home-Assistant-Gegenstelle. Die echte Verbindung braucht die Freigabe F-HW-1.

 – 2026-12-09 · Phase 8, Arbeitspaket 8.1

### Hinzugefügt
- Smart Home (Zuhause → Smart Home): Gerätemodell mit Fähigkeiten (Schalten, Dimmen, Thermostat, Sensoren, Kontakt, Leistung, Saugroboter, Gerätestatus, Schloss, Ventil), Raumzuordnung und optionaler Verknüpfung mit dem Inventar.
- Sicherheitsklassen je Befehl: niedrig (Licht), mittel (Steckdose, Saugroboter, Sollwert), hoch (Heizung aus, Türschloss, Wasserventil). „Hoch“ verlangt jedes Mal Face ID oder Passphrase und wird nie automatisch ausgeführt; unbekannte Befehle gelten als „hoch“.
- Simulierte Geräte nur im Simulationsraum: 10 Beispielgeräte, Zeitraffer (1×, 60×, 3600×) bei geöffneter App, Fehlerfall „Verbindung trennen“.
- Protokoll je Gerät (Befehl, Ergebnis, Auslöser, Klasse); Kachel „Smart Home“. Im persönlichen Datenraum noch keine echten Geräte – Home Assistant erst nach Freigabe F-HW-1.

 – 2026-12-09 · Phase 7, Arbeitspaket 7.4

### Hinzugefügt
- Simulator (Einstellungen → Datenraum, nur im Simulationsraum): Szenarien „2-Zimmer-Wohnung, ein Jahr“, „1-Zimmer-Wohnung, 3 Monate“ und „Fehlerfälle“ mit festem Startwert (immer dieselben Daten). Erzeugt Wohnung, Räume, Zähler mit Wochenablesungen (inkl. Wasserzähler-Tausch), Tarife, Raumklima mit Tagesgang, Heizung, Duschen/Kochen/Lüften und einen Heizplan – alles über die normalen Prüfungen und mit Herkunft „simuliert“.
- Fehlerfälle (Tippfehler, zurückgesetzter Zähler, −40 °C im Wohnzimmer, Datum in der Zukunft) mit Bericht, ob MyHome sie abfängt; „Simulationsdaten leeren“.
- Test über alle Tabellen: Der Produktivraum enthält nie Datensätze mit `is_simulated = 1`.

## [0.34.0] – 2026-12-09 · Phase 7, Arbeitspaket 7.3

### Hinzugefügt
- Heizung & Raumklima: Messwerte je Raum und außen (Temperatur, relative Luftfeuchte, optional CO₂) mit Herkunft und Zeitpunkt; Übersicht je Raum mit Ampel (gut, lüften, Schimmelrisiko) und Verlauf.
- Berechnete Bewertung (keine Messung): Lüftungsempfehlung über den Vergleich der absoluten Feuchte innen/außen mit Stoßlüft-Dauer je Monat, Taupunkt, Schimmelrisiko über die abgeschätzte kälteste Wandstelle (f_Rsi 0,70, kritisch ab 80 % Oberflächenfeuchte), CO₂-Stufen, Wohlfühlbereich je Raumtyp.
- Heizpläne je Raum oder Wohnung: Zeiträume nach Wochentag mit Solltemperatur, sonst Absenkung; ein aktiver Plan je Raum; Soll-Anzeige in der Übersicht. Keine Thermostat-Steuerung.
- Zähler & Kosten für Gas, Wärme und Heizkostenverteiler im selben Bildschirm; Kachel „Raumklima“, Hinweis bei hoher Luftfeuchte bzw. Schimmelrisiko.

### Geändert
- Datenbank-Migration `energy.climate` v1.

## [0.33.0] – 2026-12-09 · Phase 7, Arbeitspaket 7.2

### Hinzugefügt
- Tarife je Zählerart: Anbieter, Arbeitspreis (€ je Einheit, bis 6 Nachkommastellen), Grundpreis im Jahr, monatlicher Abschlag, Gültigkeit; Überschneidungen werden abgelehnt. Gas rechnet mit dem Umrechnungsfaktor des Zählers in kWh.
- Kosten des letzten Monats (Arbeitspreis + anteiliger Grundpreis, auch über Tarifwechsel), Jahresprognose für das Abrechnungsjahr mit voraussichtlicher Nachzahlung oder Guthaben – deutlich als Prognose gekennzeichnet und nie gespeichert.
- Auffälligkeiten: Monat +30 % gegenüber dem Vorjahresmonat oder +50 % gegenüber dem Schnitt der 6 Monate davor; Hinweise „Verbrauch deutlich höher“ und „voraussichtlich … Nachzahlung“ (ab 50 €).

## [0.32.0] – 2026-12-09 · Phase 7, Arbeitspaket 7.1

### Hinzugefügt
- Zähler und Zählerstände (Bereich Zuhause): „Strom & Energie“ (Strom), „Wasser“ (Kalt-/Warmwasser) und „Heizung & Raumklima“ (Gas mit Umrechnung m³ → kWh, Wärme, Heizkostenverteiler).
- Jeder Zählerstand trägt seine Herkunft (manuell, Gerät, simuliert – Letzteres nur im Simulationsraum). Prüfung beim Erfassen: kleiner als vorher, doppelter Tag, außerhalb der Einbauzeit (Fehler); Sprung über das Dreifache, Datum in der Zukunft, Stillstand (Warnung mit „Trotzdem speichern“).
- Verbrauch je Monat (zwischen Ablesungen gleichmäßig verteilt und so gekennzeichnet), Ø je Tag, Zählerwechsel mit durchgehendem Verbrauch, Korrigieren und Löschen von Ständen; Hinweis „Zählerstand ablesen“ nach 31 Tagen; Kacheln „Strom“ und „Wasser“.

### Geändert
- Kern-Migration v3: Tabellen `meter`, `meter_reading`, `tariff` (Tarife folgen in 7.2).

## [0.31.0] – 2026-12-09 · Phase 6, Arbeitspaket 6.5

### Hinzugefügt
- Wäsche (Bereich Haushalt): Waschprogramme mit Temperatur, Schleudern, Dauer, Hinweisen und Favorit; fünf übliche Programme per Knopfdruck als Startpunkt.
- Dosierung je Programm für Waschmittel und Weichspüler aus den Vorräten (Kategorie „Waschmittel“); beim Start wird abgebucht, Fehlmengen werden vermerkt, Abbuchen ist abwählbar. Reichweite „reicht für ca. N Wäschen“, Hinweis bei knappem Waschmittel.
- Waschgänge: Start mit geschätzter Endzeit, dann „Aufhängen“ oder „Trockner“, zuletzt „Weggeräumt“; Verlauf, Notizen, Monatsauswertung (Waschgänge je Programm, verbrauchtes Waschmittel); Kachel „Wäsche“.

### Geändert
- Datenbank-Migration `household.laundry` v1.

## [0.30.0] – 2026-12-09 · Phase 6, Arbeitspaket 6.4

### Hinzugefügt
- Reinigung (Bereich Haushalt, „Putzen“): Putzroutinen je Raum oder für die ganze Wohnung mit Rhythmus, Dauer, Putzmitteln und Hinweisen; Vorschläge passend zum Raum (z. B. Bad, Küche, Schlafzimmer).
- Fällig-Ansicht (heute & überfällig, nächste 7 Tage) mit „Erledigt“; die nächste Fälligkeit ist eine Aufgabe (Kalender, Erinnerung), Abhaken in „Aufgaben“ wird übernommen; Pausieren, Verlauf, Putzzeit der letzten 7 Tage.
- Putzmittel als Vorräte-Produkte der Kategorie „Reinigungsmittel“ (neu, ebenso „Waschmittel“) mit Mindestbestand für die Einkaufsliste; Kachel „Putzen“.

### Geändert
- Notfallzentrale: Eintrag und „Anrufen“ sind getrennte Knöpfe (vorher Link innerhalb eines Knopfs, ungünstig für VoiceOver).
- Datenbank-Migration `household.cleaning` v1.

## [0.29.0] – 2026-12-09 · Phase 6, Arbeitspaket 6.3

### Hinzugefügt
- Kochbuch (Bereich Haushalt): Rezepte mit Portionen, Zeit, Kategorie, Zutaten (optional markierbar), Zubereitung, Quelle, Stichworten und Favoriten; Suche auch nach Zutaten.
- Portionen umrechnen; Vorratsabgleich je Zutat (da, teilweise, fehlt); Kosten pro Rezept und Portion aus den Preisen in den Vorräten.
- „Fehlendes auf die Einkaufsliste“ und „Gekocht“ (bucht Zutaten aus dem Vorrat ab, zuerst was früher abläuft).
- Wochenplan mit Frühstück, Mittag, Abend, Snack, auch freie Einträge; „Einkauf für diese Woche“ summiert alle Zutaten und zieht den Vorrat einmal ab.
- Resteverwertung: Rezepte zu Lebensmitteln, die in den nächsten 3 Tagen ablaufen; Kachel „Essen“ mit dem heutigen Gericht.

### Geändert
- Datenbank-Migration `household.recipes` v1.

## [0.28.0] – 2026-12-09 · Phase 6, Arbeitspaket 6.2

### Hinzugefügt
- Einkaufsliste (Bereich Haushalt): schnell eintragen mit Menge, gleiche Einträge werden zusammengefasst; Sortierung nach Gängen im Supermarkt; mehrere Listen (z. B. Drogerie).
- Vorschläge aus den Vorräten: Produkte unter Mindestbestand mit Fehlmenge, einzeln oder alle übernehmen; „Auf die Einkaufsliste“ direkt am Produkt.
- Abhaken mit Preis, Summe „Im Wagen“; Einkauf abschließen: Betrag laut Kassenbon als Ausgabe (Kategorie Lebensmittel) ins Haushaltsbuch, abgehakte Produkte in die Vorräte mit Preisübernahme, offene Einträge bleiben auf der Liste.
- Übersicht erledigter Einkäufe; Kachel „Einkauf“.

### Geändert
- Datenbank-Migration `household.shopping` v1.

## [0.27.0] – 2026-12-09 · Phase 6, Arbeitspaket 6.1 (Ergänzung)

### Hinzugefügt
- Barcode-Scanner für Vorräte: Rückkamera mit Rahmen oder Foto, erkennt EAN-13, EAN-8 und UPC; ein bekannter Barcode füllt das Produkt aus. Die Erkennung läuft auf dem iPhone (zxing-wasm, selbst gehostet), es werden keine Produktdaten abgefragt.

### Geändert
- Neue Abhängigkeit `zxing-wasm` 3.1.8 (MIT), Lizenztext unter `licenses/`.

## [0.26.0] – 2026-12-09 · Phase 6, Arbeitspaket 6.1

### Hinzugefügt
- Vorräte (Bereich Haushalt): Lebensmittel mit Menge, Einheit und Lagerort (Kühlschrank, Gefrierschrank, Vorratsschrank). MHD und Verbrauchsdatum sind getrennte Felder mit eigener Bewertung: MHD abgelaufen heißt „prüfen“, Verbrauchsdatum überschritten heißt „nicht mehr essen“.
- Geöffnet markieren mit Haltbarkeit nach dem Öffnen, Einfrieren durch Umlagern, Teilverbrauch, Aufgebraucht und Weggeworfen; Übersicht über Verbrauch und Weggeworfenes der letzten 30 Tage.
- Produkte mit Barcode (vorerst eingetippt), Kategorie, Mindestbestand und Preis; Anzeige der Fehlmenge.
- Hinweise: Verbrauchsdatum überschritten/heute, bald verbrauchen, unter Mindestbestand; Kachel „Vorräte“.

### Geändert
- Neuer Kern-Baustein für Mengen (Dezimaltext, ganzzahlig gerechnet).
- Datenbank-Migration `household.pantry` v1.

## [0.25.0] – 2026-12-09 · Phase 5, Arbeitspaket 5.5

### Hinzugefügt
- Einzugsplanung (Bereich Zuhause): Umzug mit Umzugstag, alter und neuer Wohnung; Checkliste mit 12 Punkten als Aufgaben (Kategorie „Umzug“), Termine relativ zum Umzugstag, z. B. Anmeldung beim Bürgeramt binnen zwei Wochen (§ 17 BMG). Verschiebt sich der Umzugstag, wandern offene Punkte mit.
- Übergabeprotokolle für Einzug und Auszug: Teilnehmer, Schlüssel, Zählerstände (Herkunft „manuell“, als Dezimaltext gespeichert), Schäden je Raum mit Zuständigkeit, Fotos und unterschriebenes Protokoll; Verbrauch zwischen Ein- und Auszug je Zähler.
- Notfallzentrale: bundesweite Notrufnummern (112, 110, 116 117, 116 116), eigene Kontakte mit Anruf-Knopf, „Wo ist was“ (Sicherungskasten, Haupthahn …), Vermieter und Hausverwaltung aus „Mietwohnung“, Adresse für den Notruf; Notfallblatt zum Drucken oder als PDF. Kachel „Notfall“.

### Geändert
- Datenbank-Migrationen `home.movein` v1 und `home.emergency` v1.

## [0.24.0] – 2026-12-09 · Phase 5, Arbeitspaket 5.4

### Hinzugefügt
- Mietwohnung (Bereich Zuhause): Mietvertrag mit Vermieter, Hausverwaltung, Mietbeginn, Kaution (Prüfung auf drei Kaltmieten) und Unterlagen; Mietverlauf mit Kalt-, Neben- und Heizkosten.
- Mietänderung mit Hinweisen zu Kappungsgrenze und 15-Monats-Regel; Kündigungsrechner für Mieter mit Herleitung.
- Miete als monatliche Zahlung ins Haushaltsbuch, mit Abgleich nach Mietänderungen.
- Nebenkostenabrechnungen: Saldo, Abrechnungs- und Einwendungsfrist, Hinweis bei verspäteter Nachforderung, Ausgleich im Haushaltsbuch, Belege.
- Mängel mit Raum, Meldedatum, Frist zur Beseitigung, Stand, Minderungsnotiz und Fotos; Schriftverkehr mit Antwortfristen und Bezug zum Mangel.
- Hinweise: Mangel melden, Frist abgelaufen, Einwendungsfrist, verspätete Abrechnung, Antwort fällig; Kachel „Miete“.

### Geändert
- Datenbank-Migration `home.lease` v1.

## [0.23.0] – 2026-12-09 · Phase 5, Arbeitspaket 5.3

### Hinzugefügt
- Wartung & Reparaturen (Bereich Zuhause): Wartungspläne je Gegenstand oder für die Wohnung mit Rhythmus (nach Erledigung oder fest), Vorschläge (z. B. Trommelreinigung alle 30 Tage, Rauchmelder jährlich) und kurzer Anleitung.
- Die nächste Wartung ist eine Aufgabe und steht im Kalender; „Erledigt“ im Plan oder Abhaken in „Aufgaben“ plant den nächsten Termin.
- Verlauf mit Kosten (optional als Ausgabe im Haushaltsbuch), Jahreskosten.
- Reparaturen und Reklamationen mit Stand, Abwicklung (Garantie, Gewährleistung, Versicherung, Kulanz), Firma, Beschreibung und Belegen; beim Erfassen Hinweis auf laufende Garantie/Gewährleistung.
- Hinweise: überfällige Wartung, Reklamation seit 14 Tagen offen.

### Geändert
- Gegenstand: Abschnitt Wartung & Reparaturen.
- Datenbank-Migration `home.maintenance` v1.

## [0.22.0] – 2026-12-09 · Phase 5, Arbeitspaket 5.2

### Hinzugefügt
- Garantie & Gewährleistung (Bereich Zuhause), getrennt geführt: Gewährleistung gegenüber dem Verkäufer (2 Jahre ab Übergabe, gebrauchte Ware optional 1 Jahr) mit Beweislastumkehr-Datum; Garantien (Hersteller, Händler, Verlängerung) mit Dauer, Bedingungen, Registrierung und Kosten.
- Enddaten mit nachvollziehbarer Herleitung und manueller Korrektur mit Quellenangabe; Fristen im Kalender und in der Kalenderdatei.
- Hinweise: Ende in 30 Tagen, Ende der Beweislastumkehr, ausstehende Registrierung.
- Gewährleistung wird bei „Ins Inventar übernehmen“ und bei neuen Gegenständen mit Händler und Kaufdatum auf Wunsch automatisch eingetragen.
- Bedienungsanleitungen: Anleitung als Foto/PDF am Gegenstand, Pflegehinweise, Kundendienst-Telefon und Links; Übersicht „Anleitungen & Pflege“ mit Suche.

### Geändert
- Gegenstand: Abschnitte Garantie & Gewährleistung, Bedienungsanleitung, Pflege & Kundendienst.
- Suche öffnet Treffer aller Module direkt; Wiederherstellen aus dem Papierkorb berechnet Fristen neu.
- Datenbank-Migrationen `home.warranty` v1 und `home.manuals` v1.

## [0.21.0] – 2026-12-09 · Phase 5, Arbeitspaket 5.1

### Hinzugefügt
- Inventar (Bereich Zuhause): Wohnung, Räume (mit Fläche und Etage) und Gegenstände mit Kategorie, Hersteller, Modell, Seriennummer, Kaufpreis, Menge, Kaufdatum, Händler, Notizen; Kaufbeleg und Fotos aus der verschlüsselten Ablage; Aufgaben zum Gegenstand.
- Suche nach Name, Hersteller, Modell und Seriennummer; Ansicht je Raum; „Anderer Raum“; „Verkauft oder entsorgt“ mit Datum und Notiz (bleibt als Historie), „Wieder vorhanden“.
- Inventarwert (Summe der Kaufpreise) gesamt und je Raum, Kachel „Inventar“ auf der Übersicht.
- Bestellungen: „Ins Inventar übernehmen“ nach der Lieferung; Kaufdatum, Preis, Händler und Lieferdatum werden übernommen, die Rechnung wird verknüpft.

### Geändert
- Kern-Datenbankmigration v2 (Gegenstände: Händler, Menge, Übergabedatum, Verbleib, Notiz).

## [0.20.0] – 2026-12-09 · Phase 4, Arbeitspaket 4.5

### Hinzugefügt
- Abfallkalender (Bereich Organisation): Abfallarten mit Farbe und festem Rhythmus (alle n Wochen, optional bis Datum), Einzeltermine, „Termin entfällt“ und „Verschieben“ (z. B. Feiertag).
- Import des Abfuhrkalenders der Kommune als .ics-Datei, nur lokal gelesen; Zuordnung zu Abfallarten mit Vorschlag (Restmüll, Bio, Papier, Gelbe Tonne, Glas …); erneuter Import ersetzt künftige Termine.
- Hinweis am Vortag („Morgen Abfuhr: …“), Kachel „Abfuhr“, Abfuhr im Kalender, Kalenderdatei mit Erinnerung am Vorabend 19 Uhr.
- Entscheidungsvorlage „Erinnerungen: PWA oder native App“ (E-14).

### Geändert
- Datenbank-Migration `org.waste` v1.

## [0.19.0] – 2026-12-09 · Phase 4, Arbeitspaket 4.4

### Hinzugefügt
- Kalender (Bereich Organisation) mit Monats-, Wochen- und Listenansicht; Arten einzeln ein- und ausblendbar.
- Eigene Termine: ganztägig oder mit Uhrzeit, mehrtägig, Ort, Notiz, Wiederholung (alle n Tage/Wochen/Monate/Jahre, optional bis Datum), Erinnerung für den iPhone-Kalender.
- Im Kalender erscheinen automatisch: Fristen (Kündigung, Rückgabe), fällige Aufgaben, erwartete Zahlungen aus dem Haushaltsbuch (als Prognose) und erwartete Lieferungen. Antippen öffnet den Eintrag im jeweiligen Modul.
- „Termine in den iPhone-Kalender“: Kalenderdatei der nächsten 12 Monate, wahlweise neutral; Fristen-Export auch hier erreichbar.
- Kachel „Termine“ (heute und morgen) auf der Übersicht.

### Behoben
- Kalenderdatei: Semikolons in Titeln wurden nicht maskiert.

### Geändert
- Datenbank-Migration `org.calendar` v1.

## [0.18.0] – 2026-12-09 · Phase 4, Arbeitspaket 4.3

### Hinzugefügt
- Aufgaben vollständig: anlegen direkt in der Liste, Priorität, Kategorie, Notiz; Gruppen „Überfällig“, „Heute“, „Nächste 7 Tage“, „Später“, „Ohne Datum“, Erledigte einblendbar.
- Wiederkehrende Aufgaben: alle n Tage/Wochen/Monate/Jahre, fester Rhythmus oder ab Erledigung; beim Erledigen entsteht automatisch der nächste Termin, frühere Erledigungen bleiben sichtbar.
- Checklisten in Aufgaben (wird bei Wiederholung zurückgesetzt).
- Aufgaben an Verträgen, Versicherungen, Schadensfällen, Bestellungen und Wünschen („Aufgabe hinzufügen“); in der Aufgabe führt „Gehört zu“ zurück zum Eintrag.
- Hinweis für überfällige Aufgaben mit hoher Priorität; Suche und Übersicht öffnen die Aufgabe direkt.

### Geändert
- Löschen einer Aufgabe mit Rückfrage (Papierkorb). Keine Datenbank-Migration nötig.

## [0.17.0] – 2026-12-09 · Phase 4, Arbeitspaket 4.2

### Hinzugefügt
- Wunschliste (Bereich Organisation): Wünsche mit Priorität, Zielpreis, Shop, Link, Kategorie und Wunschtermin; Summe offener Wünsche je Priorität.
- Preise beobachten: gesehene Preise mit Datum und Shop selbst eintragen; Verlauf, Tiefstpreis, „günstiger/teurer als beim ersten Eintrag“, Markierung bei erreichtem Zielpreis. MyHome ruft keine Shops ab.
- „Sparziel anlegen“ direkt aus dem Wunsch (erscheint in der Finanzplanung, Fortschritt im Wunsch sichtbar).
- „Gekauft“: Kaufpreis festhalten und auf Wunsch als Bestellung verfolgen (Lieferung, Rückgabefrist, Zahlung im Haushaltsbuch); das Sparziel wird archiviert. „Verwerfen“ mit Begründung, wieder öffnen möglich.
- Hinweise: Zielpreis erreicht, Sparziel für einen Wunsch erreicht.

### Geändert
- Datenbank-Migration `org.wishlist` v1.

## [0.16.0] – 2026-12-09 · Phase 4, Arbeitspaket 4.1

### Hinzugefügt
- Bestellungen & Retouren (Bereich Organisation): Händler, Bestellnummer, Betrag, Versand mit Sendungsnummer und erwartetem Liefertermin; Stand mit Datum (versendet, geliefert, storniert).
- Rückgabefrist ab Lieferung mit Herleitung: 14 Tage Widerrufsrecht bei Online-Kauf oder längere Händlerfrist; Hinweis bei Fristende am Wochenende; Korrektur mit Begründung, Berechnung bleibt sichtbar.
- Retoure: anmelden (auch Teilrückgabe), abgeschickt mit Sendungsnummer, beim Händler angekommen, abgelehnt; Teilerstattungen, offene Erstattungen gesamt.
- Zahlung und Erstattung im Haushaltsbuch buchen oder passende vorhandene Buchung zuordnen (z. B. aus dem CSV-Import).
- Hinweise: Rückgabefrist endet in 7 Tagen, Lieferung überfällig, Retoure noch nicht abgeschickt (10 Tage), Erstattung überfällig (14 Tage nach Widerruf).
- Kachel „Bestellungen“ auf der Übersicht, Rechnung und Retourenschein als Dokumente; Rückgabefristen erscheinen im Kalender-Export.

### Geändert
- Datenbank-Migration `org.orders` v1.

## [0.15.0] – 2026-12-09 · Phase 3, Arbeitspaket 3.4 (Texterkennung)

### Hinzugefügt
- „Text erkennen“ bei Fotos und Bildern (neu und bestehend): Texterkennung auf dem iPhone mit Tesseract.js, Ergebnis editierbar in „Stichworte für die Suche“ und damit durchsuchbar.
- Wird erst beim ersten Gebrauch geladen (ca. 5 MB), danach auch offline; keine Übertragung von Bildern.
- Technik-Diagnose misst die Texterkennung an einem synthetischen Beleg.

## [0.14.0] – 2026-12-09 · Phase 3, Arbeitspaket 3.4

### Hinzugefügt
- Fristen als Kalenderdatei (.ics) für den iPhone-Kalender: ganztägige Einträge mit Erinnerungen um 9 Uhr (Vorlauf je Vertrag, 7 Tage und 1 Tag vorher); erneuter Export aktualisiert die Einträge.
- Standardmäßig neutral („MyHome: Frist“); Namen und Herleitung nur auf Wunsch, mit Hinweis auf Kalender-Abgleich über iCloud.
- Entscheidungsvorlage zur Texterkennung (OCR).

## [0.13.0] – 2026-12-09 · Phase 3, Arbeitspaket 3.3

### Hinzugefügt
- Versicherungen: Art, Versicherer, Versicherungsnummer, Beitrag, Versicherungssumme, Selbstbeteiligung, wichtige Leistungen, Schaden-Hotline (direkt anrufbar), Meldeweg; Police und Bedingungen als Dokumente.
- Jede Police ist ein Vertrag: Kündigungsfrist, Beitragsplanung im Haushaltsbuch und Kündigung laufen über „Verträge & Abos“.
- Schadensfälle: erfassen, Stand mit Datum (gemeldet, Rückmeldung, abgelehnt, zurückgezogen, Widerspruch), Fotos und Belege, Meldetext zum Kopieren.
- Erstattung eintragen, optional als Einnahme im Haushaltsbuch buchen.
- Hinweise: Schaden noch nicht gemeldet (nach 3 Tagen), 30 Tage ohne Rückmeldung, befristetes Kündigungsrecht nach reguliertem oder abgelehntem Schaden (§ 92 bzw. § 111 VVG).
- Beiträge pro Jahr und offene Schadensfälle in der Übersicht.

### Geändert
- Datenbank-Migration `contracts.insurance` v1.

## [0.12.0] – 2026-12-09 · Phase 3, Arbeitspaket 3.2

### Hinzugefügt
- Dokumentablage: Fotos (Kamera), PDFs und Textdateien; jede Datei mit eigenem Schlüssel verschlüsselt gespeichert, Vorschau nur im Arbeitsspeicher entschlüsselt.
- Kategorien, Datum, Stichworte für die Suche; Filter nach Kategorie und Text; Treffer in der globalen Suche öffnen das Dokument.
- Fotos werden auf 2400 px verkleinert und ohne Ortsdaten gespeichert.
- Gleiche Dateien werden nur einmal gespeichert und mehrfach verknüpft.
- Belege an Buchungen und Unterlagen an Verträgen: Foto aufnehmen, Datei wählen oder vorhandenes Dokument verknüpfen; Verknüpfung lösen.
- Dokumente sind im Backup enthalten und werden bei der Wiederherstellung zurückgeschrieben.
- „Öffnen / Teilen“ für die Weitergabe (unverschlüsselte Kopie, mit Hinweis).

### Geändert
- Endgültiges Löschen aus dem Papierkorb entfernt auch die verschlüsselte Datei.
- Eingabeblätter werden über dem Inhalt eingeblendet (auch geschachtelt).

## [0.11.0] – 2026-12-09 · Phase 3, Arbeitspaket 3.1

### Hinzugefügt
- Verträge & Abos: Anbieter, Art, Kosten mit Rhythmus, Vertrags- und Kundennummer, Laufzeit, Verlängerung, Kündigungsfrist (Tage, Wochen, Monate, wahlweise zum Monatsende).
- Kündigungsfrist und nächstmögliches Vertragsende werden berechnet und Schritt für Schritt erklärt; Fristen rollen nach Ablauf automatisch weiter.
- Manuelle Korrektur von Frist und Vertragsende mit Pflicht-Begründung; die Berechnung bleibt sichtbar.
- Hinweis auf die Ein-Monats-Kündigung nach § 309 Nr. 9 BGB für Verbraucherverträge ab 01.03.2022.
- Kosten auf Wunsch als wiederkehrende Buchung im Haushaltsbuch; Preisänderungen mit Verlauf passen die Buchungen an; Kündigung beendet die Serie zum Vertragsende.
- Kündigung eintragen, Bestätigung vermerken, Kündigung zurücknehmen.
- Kündigungsschreiben als Vorlage: kopieren, teilen, drucken bzw. als PDF sichern; Absender wird gespeichert.
- Hinweise: Erinnerung vor Ablauf der Frist (Vorlauf je Vertrag, Warnung ab 7 Tagen), fehlende Kündigungsbestätigung nach 14 Tagen.
- Kachel „Verträge & Fristen“ und Fixkosten pro Monat.

### Geändert
- Datenbank-Migration `contracts.contracts` v1. Fristen landen als Kern-Frist (`deadline`) mit Herleitung.

## [0.10.0] – 2026-12-09 · Phase 2, Arbeitspaket 2.6c

### Hinzugefügt
- Ratenpläne: Rate, Anzahl, abweichende letzte Rate, Rhythmus; auf Wunsch im Haushaltsbuch eingeplant; Fortschritt und Restschuld; Restschuld zählt im Vermögen.
- Forderungen und Auslagen sowie private Schulden: Teilzahlungen, optional als Buchung im Haushaltsbuch, Hinweis nach Fälligkeit; offene Beträge zählen im Vermögen.
- Simulation Anschaffung: Sparzeit aus Erspartem und Sparrate, Finanzierung mit Monatsrate, Zinsen und Gesamtkosten.
- Simulation Wohnkosten: Monatskosten, Anteil am Einkommen, Vergleich zu heute, Einmalkosten, Hinweis bei Kaution über drei Kaltmieten.
- Simulationen speichern und wieder öffnen.
- Finanzieller Jahresbericht: Einnahmen, Ausgaben, Sparquote, Nettovermögen, Monate, größte Kategorien, Budgets, Sparziele, steuerlich relevante Summen; druckbar.

### Geändert
- Datenbank-Migration `finance.planning` v3.

## [0.9.0] – 2026-12-09 · Phase 2, Arbeitspaket 2.6b

### Hinzugefügt
- Vermögen: Depot, Altersvorsorge, Immobilie, Fahrzeug, Sonstiges und Kredite mit manuell erfassten Wertständen; Nettovermögen heute und Verlauf der letzten 12 Monate.
- Liquiditätsprognose für 30 Tage bis 12 Monate: tiefster Stand, Stand je Monatsende, erwartete Zahlungen; wahlweise mit Sparkonten. Deutlich als Prognose gekennzeichnet.
- Hinweis, wenn die Prognose in den nächsten 60 Tagen unter 0 € fällt.

### Geändert
- Datenbank-Migration `finance.planning` v2.

## [0.8.0] – 2026-12-08 · Phase 2, Arbeitspaket 2.6a

### Hinzugefügt
- Modul Finanzplanung: Monatsbudgets je Ausgabenkategorie oder für alle Ausgaben, mit Warnschwelle (Standard 80 %), Fortschrittsbalken und Prognose inklusive geplanter Ausgaben.
- Hinweise, wenn ein Budget die Warnschwelle erreicht oder überschritten ist.
- Sparziele und Rücklagentöpfe: Zielbetrag, optional Termin, Monatsrate und Konto; nötige Monatsrate, Fortschritt, Einzahlungen und Entnahmen mit Verlauf.
- Deckungsprüfung: Hinweis, wenn die Töpfe auf einem Konto mehr vorsehen, als dort liegt.
- Startseiten-Kachel „Budgets & Sparziele“, Zugang auch aus dem Haushaltsbuch.

### Geändert
- Datenbank-Migration `finance.planning` v1.

## [0.7.0] – 2026-12-08 · Phase 2, Arbeitspaket 2.5

### Hinzugefügt
- Berichte: Monat und Jahr mit Einnahmen, Ausgaben, Saldo, Vergleich mit Vormonat/Vorjahr, Sparquote, Kategorien mit Anteil und Balken, Monatsverlauf im Jahr, steuerlich relevante Summen.
- Tipp auf eine Kategorie im Bericht öffnet die passenden Buchungen.
- „Alle Buchungen & Suche“: Freitext sowie Filter nach Konto, Kategorie (auch „ohne Kategorie“), Art, Status, Zeitraum, Betragsspanne und „steuerlich relevant“; Anzahl und Summen.
- CSV-Export der gefilterten Buchungen (Semikolon, Dezimalkomma, für Excel/Numbers); Schutz vor Formel-Injektion.
- „Drucken oder als PDF sichern“ mit heller Druckansicht.

### Geändert
- Treffer der globalen Suche öffnen das zugehörige Modul (z. B. Buchungen → Haushaltsbuch).
- Betragseingabe ohne Komma liest „2.000“ als 2.000 € (deutsche Tausendertrennung).

## [0.6.0] – 2026-12-08 · Phase 2, Arbeitspaket 2.4

### Hinzugefügt
- Wiederkehrende Buchungen: wöchentlich, monatlich, vierteljährlich, halbjährlich, jährlich; Monatsende-Regel (31. → letzter Tag); optionales Ende; pausieren.
- Wiederkehrende Umbuchungen, z. B. Sparpläne.
- Geplante Termine werden rund zwei Monate im Voraus angelegt; „automatisch buchen“ für Daueraufträge ohne Import.
- Übersicht „Wiederkehrend & Fixkosten“ mit monatlich umgerechneten Fixkosten und Einnahmen.
- Hinweis, wenn geplante Buchungen fällig sind.
- CSV-Import ersetzt passende geplante Buchungen (gleicher Betrag, ±5 Tage) automatisch.

### Geändert
- Datenbank-Migration `finance.ledger` v4 (Serien).

## [0.5.0] – 2026-12-08 · Phase 2, Arbeitspaket 2.3

### Hinzugefügt
- CSV-Import von Kontoumsätzen: erkennt Zeichensatz, Trennzeichen, Vorspann und Spalten; Bankprofile für Sparkasse (CSV-CAMT V2), ING, DKB, Volksbank/Raiffeisenbank und comdirect; unbekannte Formate über Spaltennamen, manuell anpassbar.
- Vorschau mit Status je Zeile: neu, bereits importiert, mögliche Dublette (ähnliche Handbuchung), vorgemerkt, nicht lesbar.
- Importierte Buchungen werden automatisch kategorisiert; jeder Import lässt sich rückgängig machen.
- Die Importdatei wird nur auf dem Gerät gelesen und nicht gespeichert.

### Geändert
- Datenbank-Migration `finance.ledger` v3 (Importläufe).

## [0.4.0] – 2026-12-08 · Phase 2, Arbeitspaket 2.2

### Hinzugefügt
- Kategorien: 21 Standardkategorien je Datenraum, eigene Kategorien, Kennzeichen „steuerlich relevant“.
- Buchungsregeln (Empfänger/Zweck, enthält/beginnt mit/ist gleich, nur Ausgaben/Einnahmen, Priorität) mit nachvollziehbarer Begründung („Warum?“) an jeder automatisch zugeordneten Buchung.
- Beim Erfassen: Vorschau der automatischen Kategorie und Option „Künftig automatisch so zuordnen“.
- Regeln nachträglich auf vorhandene Buchungen anwenden; manuell zugeordnete Kategorien bleiben immer erhalten.
- Monatsübersicht „Ausgaben nach Kategorie“.

### Geändert
- Datenbank-Migration `finance.ledger` v2 (Herkunft und Begründung der Kategorie).

## [0.3.0] – 2026-12-08 · Phase 2, Arbeitspaket 2.1

### Hinzugefügt
- Haushaltsbuch: Konten (Girokonto, Bargeld, Sparkonto, Depot, Kreditkarte) mit Anfangssaldo und Archiv; keine Bankverbindung, keine vollständige IBAN.
- Buchungen: Ausgabe/Einnahme, geplant/gebucht, steuerlich relevant, Notiz; „Als gebucht markieren“.
- Umbuchungen zwischen eigenen Konten (zählen nicht als Einnahme/Ausgabe, werden gemeinsam geändert, gelöscht und wiederhergestellt).
- Monatsübersicht (Einnahmen, Ausgaben, Saldo), Dashboard-Kachel „Konten“, Ausgabe über die Schnellerfassung.
- Papierkorb unterstützt zusammengehörige Datensätze.

## [0.2.0] – 2026-12-08 · Phase 2, Arbeitspaket 2.0

### Sicherheit
- Vollverschlüsselung der Datenbank (E-05): Die Datenbank wird nur noch verschlüsselt gespeichert (AES-256-GCM, zwei Slots gegen Abbruch beim Schreiben). Ohne Entsperren ist keine Datenbank geöffnet; Sperren schließt sie.
- Sicherungskopien vor Migration, Update und Wiederherstellung sind jetzt verschlüsselt.
- Schlüsselbund liegt in einer eigenen Datei (nur umschlossene Schlüssel).

### Geändert
- Bestehende Daten aus 0.1 werden beim ersten Entsperren automatisch übernommen; die alten unverschlüsselten Dateien und Sicherungskopien werden danach gelöscht.
- Wiederherstellung eines Backups einer anderen Einrichtung stellt Passphrase und Wiederherstellungsschlüssel auf die des Backups um.
- Technik-Diagnose misst „Verschlüsselte Speicherung“; der Face-ID-Test öffnet die Datenbank nicht erneut.

### Behoben
- Dateiauswahl (Backup prüfen/wiederherstellen) ist robuster: Eingabefeld wird im Dokument verankert.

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
