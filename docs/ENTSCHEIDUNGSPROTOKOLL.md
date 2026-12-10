# Entscheidungsprotokoll

Format je Eintrag: Kontext · Optionen · Empfehlung · Status · Datum.
Status: **BESTÄTIGT** (vom Auftraggeber) · **EMPFOHLEN** (wartet auf Freigabe) · **OFFEN** (Entscheidung nötig) · **ABGELEHNT**.

## Bestätigte Festlegungen (aus dem Projektauftrag v0.3, 08.12.2026)
| ID | Festlegung |
|---|---|
| B-01 | Name MyHome, nur iPhone, nur persönliche Nutzung, Oberfläche Deutsch, nur Dark Mode |
| B-02 | Lokale Datenhaltung primär, Offline-First, verschlüsseltes Cloud-Backup |
| B-03 | Ziel 0 € laufende Kosten; kostenpflichtige Dienste nur nach Genehmigung |
| B-04 | Home Assistant als bevorzugte Smart-Home-Zentrale; Simulationsmodus |
| B-05 | Ausgeschlossen: Wohnungssuche, Bankanbindung, Trade Republic, MyWardrobe, Pflicht-KI, Pflicht-Hardware, Mehrbenutzer, Windows-/iPad-App |
| B-06 | Freigabepflicht für Technologie, Kosten, Architekturänderungen, Umfang, Sicherheitskompromisse, Datenverlust, Deployment, Datenübermittlung, destruktive Änderungen, reale kritische Gerätesteuerung |

## Architekturentscheidungen (ADR)

### ADR-001 Technologie – BESTÄTIGT am 08.12.2026 (Variante B, PWA, später nativ erweiterbar)
Kontext: Windows-Laptop, kein Mac, 0 €. Optionen: Native (A), PWA (B), Hybrid Capacitor (C), React Native (D).
Empfehlung: **B „PWA-first, Capacitor-ready“** mit Entscheidungspunkt nach Phase 4. Begründung: TECHNOLOGIEVERGLEICH.md (Matrix B 412, C 382, A 346).

### ADR-002 Local-first ohne eigenen Server – EMPFOHLEN
Keine Nutzdaten auf Servern; Hosting nur für statischen Code.

### ADR-003 Datenbank SQLite-WASM auf OPFS – UMGESETZT 08.12.2026
VFS `opfs-sahpool` im Web-Worker: benötigt keine COOP/COEP-Header (Hosting auf GitHub/Cloudflare Pages möglich), Safari ab 16.4. Fallback: flüchtige In-Memory-DB mit deutlicher Warnung.

### ADR-004 Geld als ganzzahlige Cent-Werte – EMPFOHLEN

### ADR-005 Envelope-Verschlüsselung mit Passkey-PRF, Passphrase, Wiederherstellungsschlüssel – EMPFOHLEN

### ADR-006 Modul-Manifest, Kern-Entitäten, Link-Tabelle, Domain-Events – EMPFOHLEN

### ADR-007 Datenräume Produktiv/Simulation physisch getrennt – EMPFOHLEN

### ADR-008 Navigation mit 5 Tabs (Wohnung + Smart Home = „Zuhause“) – EMPFOHLEN

### ADR-009 Schlüsselhierarchie – UMGESETZT 08.12.2026
Hauptgeheimnis 32 Byte; umschlossen (AES-256-GCM) mit Argon2id(Passphrase, 64 MiB/3/1), HKDF(Wiederherstellungsschlüssel) und HKDF(Passkey-PRF). Im Speicher nur nicht exportierbare, per HKDF abgeleitete Schlüssel. Backups enthalten nur Passphrase- und Wiederherstellungs-Umschläge.

### ADR-011 Vollverschlüsselung der Datenbankdatei (E-05) – UMGESETZT in 0.2.0 (08.12.2026)
In-Memory-SQLite im Worker; nach jeder Änderung Export → AES-256-GCM (Schlüssel per HKDF `myhome/db/v1`) → einer von zwei Slots im OPFS. Schlüsselbund in eigener Datei. Begründung: keine zusätzliche Krypto-Bibliothek nötig (nur WebCrypto), keine Klartextdatei auf dem Gerät, robuste Wiederherstellung durch zwei Slots. Nachteil: Speicheraufwand wächst mit der Datenbankgröße; Wechsel auf seitenweise Verschlüsselung bei Bedarf. Details: SICHERHEITSKONZEPT.md §2.

### ADR-010 Übergangslösung DB-Verschlüsselung (E-05) – ABGELÖST durch ADR-011
Bis zur Messung auf dem iPhone: SQLite-Datei unverschlüsselt im privaten App-Speicher (iOS-Datenschutz), App-Sperre, Backups und künftige Dokumente verschlüsselt, sensible Felder per `sealString`. Endgültige Entscheidung nach Diagnosebericht.

### ADR-012 Berechnung von Kündigungsfristen – UMGESETZT in 0.11.0 (09.12.2026)
Fristen werden lokal und nachvollziehbar berechnet (Monatsrechnung nach §§ 187, 188 BGB: fehlt der Tag im Zielmonat, gilt der Monatsletzte). Laufzeitende T_k = Beginn + Mindestlaufzeit + k × Verlängerung − 1 Tag; Frist = (Ende + 1 Tag) − Kündigungsfrist − 1 Tag; bei unbefristeten Verträgen frühestes Ende = (Zugang + 1 Tag) + Frist − 1 Tag, wahlweise zum Monatsende. Jede Berechnung speichert ihre Schritte als Herleitung in der Kern-Frist; eine manuelle Korrektur braucht eine Begründung, hat Vorrang und bleibt bei Änderungen erhalten. § 309 Nr. 9 BGB (Verbraucherverträge ab 01.03.2022: nach der Erstlaufzeit höchstens ein Monat Frist) wird nur als Hinweis gezeigt, nicht automatisch angewendet [UNVERIFIZIERT für Einzelfälle; keine Rechtsberatung]. Feiertage und Wochenenden verschieben die Frist nicht (§ 193 BGB gilt für Willenserklärungen nach h. M. nicht für Kündigungsfristen) [ANNAHME]. Feiertage und Postlaufzeiten berücksichtigt der Nutzer über den Erinnerungsvorlauf.

### ADR-013 Versicherungen als Erweiterung von Verträgen – UMGESETZT in 0.13.0 (09.12.2026)
Eine Police (`ins_policy`) verweist 1:1 auf einen Vertrag aus Modul 04; Laufzeit, Beitrag, Kündigungsfrist und Kündigung werden nur dort gepflegt (Zugriff ausschließlich über die Verträge-API). Damit gibt es eine Stelle für alle Fristen und Fixkosten. Hinweise zum Schadensfall: Meldung „unverzüglich“ (§ 30 VVG; Regel 3 Tage [ANNAHME]), Kündigungsrecht nach dem Versicherungsfall bis einen Monat nach Abschluss der Regulierung bzw. Ablehnung (§ 92 VVG Sachversicherung, § 111 VVG Haftpflicht; Quellen: gesetze-im-internet.de) – nur als Hinweis, Details regeln die Versicherungsbedingungen [UNVERIFIZIERT im Einzelfall].

### ADR-014 Texterkennung mit Tesseract.js (E-13) – BESTÄTIGT 09.12.2026, UMGESETZT in 0.15.0
tesseract.js 7.0.0 (Apache-2.0) mit tesseract.js-core 6.1.2 und deutschen Sprachdaten `@tesseract.js-data/deu` (best_int). Alle Dateien werden beim Build nach `ocr/` kopiert und vom eigenen Hosting geladen (Pfade fest gesetzt, keine CDN-Voreinstellung), erst beim Tippen auf „Text erkennen“. Kein Zwischenspeicher in IndexedDB (`cacheMethod: none`); Offline-Verfügbarkeit über den Laufzeit-Cache des Service Workers. Ergebnis nur als editierbarer Suchtext, nie automatisch für Beträge oder Fristen. Vorlage und Messung: `docs/OCR-ENTSCHEIDUNGSVORLAGE.md`.

### ADR-015 Rückgabefristen bei Bestellungen – UMGESETZT in 0.16.0
Rückgabefrist = Erhalt der Ware + 14 Tage bei Fernabsatz (§ 355 Abs. 2, § 356 Abs. 2 Nr. 1a BGB; Erhaltstag zählt nicht, § 187 Abs. 1 BGB), oder die längere Händlerfrist. Ladenkauf ohne Händlerfrist: keine Frist. Fällt das Ende auf ein Wochenende, nennt MyHome das frühere Datum und weist auf § 193 BGB hin (sichere Seite). Herleitung und manuelle Korrektur (mit Pflicht-Begründung) liegen als Kern-`deadline` (kind `rueckgabe`, source_module `org.orders`); die Frist verschwindet, sobald die Rückgabe erklärt ist. Erstattung gilt 14 Tage nach Widerruf als fällig (§ 357 Abs. 1 BGB), Hinweis mit Erläuterung zum Zurückbehaltungsrecht des Händlers. Zahlungen und Erstattungen nur über die Haushaltsbuch-API (buchen oder vorhandene Buchung zuordnen). Nicht umgesetzt: Sonderfälle (verspätete/fehlerhafte Widerrufsbelehrung, Teillieferungen, Ausnahmen nach § 312g BGB); dafür gibt es die manuelle Korrektur.

### ADR-016 Wunschliste: Preise nur manuell, Sparziel und Bestellung über Modul-APIs – UMGESETZT in 0.17.0
Preise werden ausschließlich selbst eingetragen (Herkunft `manuell`); MyHome ruft keine Shop-Seiten oder Preisvergleichsdienste ab (keine externen Dienste, keine Weitergabe von Wünschen). Links werden nur als http(s) gespeichert und nie automatisch geöffnet. „Sparziel anlegen“ nutzt `Planning.createGoal`, „Gekauft“ optional `Orders.create` (Rückgabefrist und Zahlung wie bei jeder Bestellung); ein verknüpftes Sparziel wird beim Kauf archiviert, sein Guthaben bleibt erhalten. Modul 07 benötigt Finanzplanung; das Bestellmodul ist optional.

### ADR-017 Aufgaben: Wiederholung als Folgeaufgabe, ohne Schemaänderung – UMGESETZT in 0.18.0
Die Kern-Tabelle `task` hatte bereits `recurrence`, `checklist`, `category`, `priority`; beide JSON-Spalten werden jetzt genutzt (keine Migration nötig). Wiederholung: alle n Tage/Wochen/Monate/Jahre, entweder fester Rhythmus ab Fälligkeit (verpasste Termine werden übersprungen, nicht nachgeholt; Monatsende-Regel mit gemerktem Tag) oder ab dem Tag der Erledigung. Beim Erledigen bleibt die Aufgabe als erledigt stehen und eine neue offene Aufgabe entsteht (Checkliste zurückgesetzt, Bezüge übernommen, Kern-`link` „vorgaenger“ für die Historie). So bleibt jede Erledigung nachvollziehbar. Bezüge zu Einträgen anderer Module über Kern-`link` (Relation „bezug“); Logik als Kern-Dienst `src/core/tasks.ts`. Hinweis bei Überfälligkeit nur für Aufgaben mit hoher Priorität, um Hinweisflut zu vermeiden. Erinnerungen per Mitteilung bleiben Thema der Entscheidungsvorlage PWA vs. nativ (4.5).

### ADR-018 Kalender: eigene Termine plus abgeleitete Einträge zur Laufzeit – UMGESETZT in 0.19.0
Modul 08 speichert nur eigene Termine (`cal_event`). Fristen (Kern-`deadline`), Aufgaben (Kern-Dienst), erwartete Zahlungen (`Ledger.projectedFlows`, als Prognose gekennzeichnet, nur ab heute, ohne Umbuchungen) und erwartete Lieferungen (`Orders.list`) werden bei jeder Anzeige über die jeweilige API gelesen und nie kopiert; bearbeitet wird im Quellmodul. Wiederholungen nutzen dieselbe Datumslogik wie Aufgaben (Monatsende-Regel). Kalenderdatei: Wiederholungen werden für 12 Monate als Einzeltermine mit stabiler UID ausgeschrieben statt als RRULE, weil RRULE kürzere Monate überspringt und damit von der App abweichen würde. Uhrzeiten werden als „floating“ Ortszeit geschrieben (ohne Zeitzone), passend für ein einzelnes iPhone. Nebenbei behoben: Semikolons wurden im ICS-Text nicht maskiert.

### ADR-019 Abfallkalender: Rhythmus, Ausnahmen und Import als Datei – UMGESETZT in 0.20.0
Abfallarten mit festem Wochenrhythmus; Feiertagsverschiebungen als Ausfall plus Einzeltermin, damit der Rhythmus erhalten bleibt. Der Kalender der Kommune wird als .ics-Datei ausgewählt und nur lokal gelesen (kein Abruf von URLs, kein Abo-Link). Erneuter Import ersetzt künftige importierte Termine; Vergangenes bleibt. Fällt ein importierter Termin auf einen Rhythmus-Tag derselben Art, erscheint er einmal. Erinnerung als Hinweis am Vortag und in der Kalenderdatei am Vorabend 19 Uhr. Die Abfuhr erscheint im Kalender (Modul 08) über die Modul-API.

### ADR-020 Inventar auf Kern-Entitäten, Übernahme aus Bestellungen – UMGESETZT in 0.21.0
Gegenstände, Räume und Wohnungen sind Kern-Entitäten, weil Garantie, Wartung, Anleitungen, Mietwohnung und Smart Home sie gemeinsam nutzen. Das Inventar-Modul legt deshalb keine eigenen Tabellen an; die Kernmigration v2 ergänzt `item` um Händler, Menge, Übergabedatum, Verbleib und Notiz. Verkaufte oder entsorgte Gegenstände bleiben als Historie erhalten (kein Löschen nötig). „Ins Inventar übernehmen“ ist nur für gelieferte Bestellungen möglich und übernimmt Kaufdatum, Preis, Händler und Lieferdatum über die Bestell-API; die Rechnung wird verknüpft statt kopiert. Ein Wunsch wird über „Gekauft → Bestellung“ zum Gegenstand, daher kein eigener Weg von der Wunschliste. Der Inventarwert ist bewusst die Summe der Kaufpreise ohne Abschreibung [ANNAHME: reicht als Orientierung für die Hausratversicherung].

### ADR-021 Garantie und Gewährleistung getrennt, Fristen nach BGB – UMGESETZT in 0.22.0
Zwei Tabellen, weil Rechtsgrundlage, Ansprechpartner und Dauer verschieden sind. Gewährleistung: 2 Jahre ab Übergabe (§ 438 BGB), bei gebrauchter Ware auf 1 Jahr verkürzbar (§ 476 Abs. 2 BGB); Beweislastumkehr 1 Jahr (§ 477 BGB). Fristende nach § 187 Abs. 1 und § 188 Abs. 2/3 BGB (gleicher Kalendertag, sonst Monatsletzter), ohne Verschiebung bei Wochenende oder Feiertag (das frühere Datum ist das sichere). Garantie: Beginn und Dauer frei, Hinweis auf die Garantiebedingungen. Manuelle Korrektur nur mit Quellenangabe, berechneter Wert bleibt sichtbar. Übernahme aus Bestellung und neue Gegenstände mit Händler und Kaufdatum legen die Gewährleistung auf Wunsch automatisch an (Häkchen, vorausgewählt). Das Inventar benachrichtigt Garantie über einen übergebenen Rückruf, statt dass Module fremde Tabellen lesen. Wiederherstellen aus dem Papierkorb berechnet Fristen neu (auch für Bestellungen). Anleitungen sind Dokumente mit eigener Beziehung „anleitung“; Pflegehinweise und Kundendienst in einer kleinen Tabelle; Links nur http(s), nichts wird automatisch abgerufen. Reklamationen und Reparaturen folgen mit Wartung (5.3).

### ADR-022 Wartung über Kern-Aufgaben, Reparaturen im selben Verlauf – UMGESETZT in 0.23.0
Ein Wartungsplan hält genau eine offene Kern-Aufgabe (ohne eigene Wiederholung), damit Aufgaben, Kalender und Erinnerungen ohne Sonderweg funktionieren. Erledigen im Plan schreibt den Verlauf (optional mit Kosten, gebucht über die Haushaltsbuch-API) und legt die nächste Aufgabe an; wird die Aufgabe in „Aufgaben“ abgehakt, übernimmt der Plan das beim nächsten Öffnen (Datum des Abhakens, ohne Kosten). Gelöschte Aufgaben werden nicht stillschweigend neu angelegt. Verkaufte oder entsorgte Gegenstände verlieren ihre offenen Wartungsaufgaben über denselben Rückruf wie bei Garantien. Reparaturen und Reklamationen stehen mit Stand und Abwicklung (Garantie, Gewährleistung, Versicherung, Kulanz) im selben Verlauf; beim Anlegen zeigt MyHome laufende Garantie/Gewährleistung über deren API an. Hinweis nach 14 Tagen offener Reklamation mit Orientierung zur Nacherfüllungsfrist, ausdrücklich keine Rechtsberatung.

### ADR-023 Mietwohnung: Mietverlauf statt Einzelbeträge, Rechtsfristen als Orientierung – UMGESETZT in 0.24.0
Mietbeträge stehen als Verlauf (gültig ab), damit Erhöhungen, Vorauszahlungsanpassungen und Minderungen nachvollziehbar bleiben. Prüfungen: Kaution höchstens drei Nettokaltmieten (§ 551 BGB), Kappungsgrenze 20 %/15 % in drei Jahren und 15-Monats-Regel bei Erhöhung auf die Vergleichsmiete (§ 558 BGB, nicht bei Staffel-/Indexmiete). Kündigungsrechner nach § 573c Abs. 1 BGB: dritter Werktag, Samstag zählt (BGH VIII ZR 206/04), Feiertage unberücksichtigt, also das frühere, sichere Datum; Befristung/Kündigungsverzicht als „frühestens zum“. Nebenkosten nach § 556 Abs. 3 BGB: Abrechnungsfrist und Einwendungsfrist je Ablauf des 12. Monats, Zeitraum höchstens ein Jahr, Hinweis bei verspäteter Nachforderung. Einwendungs-, Mängel- und Antwortfristen als Kern-Fristen (Kalender). Miete optional als monatliche Serie im Haushaltsbuch; bei Mietänderung bietet MyHome den Abgleich an statt still zu ändern. Alles ausdrücklich keine Rechtsberatung.

### ADR-024 Einzug über Kern-Aufgaben, Notfallzentrale nur nach Entsperren (E-09) – UMGESETZT in 0.25.0
Die Umzugs-Checkliste besteht aus Kern-Aufgaben (Kategorie „Umzug“, verknüpft mit dem Umzug), damit Erinnerungen, Kalender und Kalenderdatei ohne Sonderweg funktionieren; Termine sind relativ zum Umzugstag, vergangene Vorbereitungspunkte landen auf heute, offene Punkte wandern bei Terminänderung mit. Wohnungen und Räume bleiben Kern-Entitäten (aus dem Inventar). Zählerstände werden als Dezimaltext mit Herkunft „manuell“ gespeichert und nur ganzzahlig skaliert verrechnet; sie sind Übergabe-Belege, keine Verbrauchsmessung (die kommt mit Phase 7). E-09 nach Empfehlung umgesetzt: Die Notfallzentrale liegt in der verschlüsselten Datenbank und ist nur nach Entsperren lesbar; statt einer unverschlüsselten Kopie gibt es das Notfallblatt zum Ausdrucken/als PDF. Die 112 ist auf dem iPhone ohnehin vom Sperrbildschirm erreichbar. Notrufnummern Stand 12/2026, Giftnotruf je Bundesland zum Selbsteintragen.

### ADR-025 Vorräte: Mengen als Dezimaltext, MHD und Verbrauchsdatum getrennt bewertet – UMGESETZT in 0.26.0
Mengen werden wie Geld nie als Gleitkommazahl gespeichert, sondern als Dezimaltext (höchstens drei Nachkommastellen) und ganzzahlig in Tausendsteln gerechnet (`src/core/quantity.ts`, auch für Einkauf und Rezepte). Ein Bestand hat immer die Einheit seines Produkts; Umrechnungen (g ↔ kg) gibt es bewusst nicht [ANNAHME: genügt im Alltag]. Bewertung: Verbrauchsdatum überschritten = „nicht mehr essen“ (kritischer Hinweis), MHD abgelaufen = „prüfen“, Haltbarkeit nach dem Öffnen als eigene Grenze; im Gefrierschrank sind beide Daten nur informativ. Verbrauch für Rezepte nimmt zuerst, was am frühesten abläuft. Einkaufsliste und Kochbuch greifen nur über die Vorräte-API zu (`belowMinimum`, `consumeProduct`, `expiring`). Barcodes zunächst eingetippt; Kamera-Scan siehe ADR-026.

### ADR-026 Barcode-Scanner mit zxing-wasm, ohne Produktdaten (E-15) – UMGESETZT in 0.27.0
Safari unterstützt die BarcodeDetector-API nicht (WebKit-Bug 281848), daher liest MyHome Handels-Barcodes (EAN-13, EAN-8, UPC-A, UPC-E) mit zxing-wasm 3.1.8 (MIT, Lesemodul ca. 0,95 MB WebAssembly). Die Datei wird mit der App ausgeliefert und vorab gecacht (offline nutzbar), das JavaScript erst beim ersten Scan geladen; die voreingestellte CDN-Adresse der Bibliothek wird überschrieben (CSP bleibt `'self'`). Live-Scan über die Rückkamera (Bildausschnitt im Rahmen, alle 300 ms), Fallback per Foto. Es werden keine Bilder oder Barcodes übertragen und keine Produktdaten abgefragt (Open Food Facts ausdrücklich abgelehnt); ein bekannter Barcode findet das eigene Produkt wieder. Lizenztext unter `licenses/`.

### ADR-027 Einkaufsliste über Vorräte- und Haushaltsbuch-API – UMGESETZT in 0.28.0
Einträge sind frei oder mit einem Vorräte-Produkt verknüpft (über `Pantry.product`/`products`, gleicher Name verknüpft automatisch); gleiche offene Einträge werden zusammengefasst statt doppelt geführt. Vorschläge kommen aus `Pantry.belowMinimum` (kein Domain-Event nötig, da Abfrage beim Öffnen). Beim Abschluss: eine Ausgabe in Höhe des Kassenbons über `Ledger.addTransaction` (Kategorie „Lebensmittel“, falls vorhanden), abgehakte verknüpfte Einträge mit Menge per `Pantry.addStock` in die Vorräte, Preis je Menge per `Pantry.setPrice` (Grundlage für Kosten pro Mahlzeit). Nicht Abgehaktes wandert auf die nächste offene Liste. Vorräte und Haushaltsbuch sind optional; ohne sie bleibt eine einfache Liste. Preise werden nur selbst eingetragen.

### ADR-028 Kochbuch: Zutaten mit Vorratsbezug nur bei gleicher Einheit – UMGESETZT in 0.29.0
Eine Zutat wird mit einem Vorräte-Produkt verknüpft, wenn Name und Einheit übereinstimmen (oder keine Einheit angegeben ist); andere Einheiten bleiben unverknüpft, weil MyHome bewusst nicht umrechnet (ADR-025). Mengen werden ganzzahlig skaliert (Tausendstel, kaufmännisch gerundet). Kosten = zuletzt bezahlter Preis je Menge aus den Vorräten × benötigte Menge, auf Cent gerundet; Zutaten ohne Preis werden genannt statt geschätzt. „Gekocht“ bucht über `Pantry.consumeProduct` ab; fehlende Mengen werden nur gemeldet. Der Wochenbedarf summiert alle ungekochten Rezepte und zieht den Vorrat einmal ab, Einträge gehen mit Herkunft „rezept“ und den Rezeptnamen als Notiz auf die Einkaufsliste. Resteverwertung nutzt `Pantry.expiring` (3 Tage), ohne Lebensmittel mit überschrittenem Verbrauchsdatum.

### ADR-029 Reinigung wie Wartung über Kern-Aufgaben; Putz- und Waschmittel in den Vorräten – UMGESETZT in 0.30.0
Eine Putzroutine hält genau eine offene Kern-Aufgabe (Kategorie „Putzen“), wie Wartungspläne (ADR-022): Erledigen im Modul oder Abhaken in „Aufgaben“ schreibt den Verlauf und plant den nächsten Termin (nach Erledigung oder fester Rhythmus). Räume sind Kern-Räume aus dem Inventar. Statt einer eigenen Tabelle `supply` werden Reinigungs- und Waschmittel als Vorräte-Produkte (Kategorien „Reinigungsmittel“, „Waschmittel“) geführt; so gelten Bestand, Mindestbestand und Einkaufsvorschläge ohne doppelte Logik. Das Datenmodell-Entwurfsfeld `supply` entfällt [BESTÄTIGT durch Umsetzung, änderbar].

### ADR-030 Wäsche: Programme mit Dosierung, Abbuchung über die Vorräte-API – UMGESETZT in 0.31.0
- Kontext: Paket 6.5 verlangt Programme, Waschmittelvorrat und Waschgänge. Ein eigener Waschmittelbestand würde die Vorräte doppeln.
- Entscheidung: Waschmittel und Weichspüler bleiben Vorräte-Produkte (Kategorie „Waschmittel“, ADR-029). Ein Programm speichert Produkt-IDs und Dosierung als Dezimaltext; `start()` bucht über `Pantry.consumeProduct` ab und legt die tatsächlich gebuchten Mengen als JSON im Waschgang ab (`used`), damit Auswertungen nicht von späteren Dosierungsänderungen abhängen. Fehlmengen blockieren den Start nicht. Löschen eines Waschgangs bucht nicht zurück (bewusst einfach, Korrektur in den Vorräten). Endzeit nur geschätzt aus der Programmdauer; keine Benachrichtigung (keine Push-Infrastruktur, siehe E-14) und keine Gerätesteuerung (Smart Home erst Phase 9). Ohne Modul „Vorräte“ funktionieren Programme und Waschgänge ohne Dosierung.
- Folgen: keine neuen Abhängigkeiten; Statusanzeige auf Kachel und in der Liste.

### ADR-031 Zähler als Kern-Dienst, Verbrauch nur berechnet – UMGESETZT in 0.32.0
- Kontext: Strom, Wasser und Heizung (Module 20–22) brauchen dieselben Zähler; später liefern Smart-Home-Geräte Messwerte (`meter_reading.source = gerät`, MODULVERKNUEPFUNGEN). Ein Modul als Eigentümer würde die anderen von ihm abhängig machen.
- Entscheidung: `meter`, `meter_reading` und `tariff` sind Kern-Entitäten (Kern-Migration v3), Zugriff über `src/core/meters.ts`. Die drei Module sind Sichten nach Zählerart. Werte als Dezimaltext (Tausendstel, BigInt). Gespeichert werden nur Zählerstände mit Herkunft; Verbräuche je Zeitraum werden zur Laufzeit aus den Ablesungen berechnet, zwischen zwei Ablesungen linear auf die Tage verteilt und als „verteilt“ gekennzeichnet (keine Speicherung, kein Messwert). Zählerwechsel als Kette (`predecessor_id`) mit Aus- und Einbaustand, Verbrauch läuft durchgehend. Plausibilität: Rückgang/Doppelt/außerhalb der Einbauzeit sind Fehler, Sprung (> 3× Median der bisherigen Tagesraten, ab zwei Intervallen), Zukunft und Stillstand (> 30 Tage ohne Verbrauch bei Strom/Kaltwasser) sind Warnungen mit Bestätigung. Herkunft „simuliert“ wird im Produktivraum abgewiesen. Die Übergabe-Zählerstände aus „Umzug“ bleiben dort (Belege), eine Übernahme ist [OFFEN].
- Folgen: Phase 8 schreibt Gerätewerte in dieselbe Tabelle; Tarife und Prognosen (7.2) bauen auf `consumption()`/`perDay()` auf.

### ADR-032 Kosten und Prognose als Rechenwerte – UMGESETZT in 0.33.0
- Entscheidung: `src/core/energyCosts.ts` rechnet Kosten exakt als Bruch (Tausendstel × Arbeitspreis-Dezimal) und rundet erst am Ende kaufmännisch auf Cent; Grundpreis taggenau (Tage/365) je Tarifabschnitt. Tarif passend zur Wohnung des Zählers, sonst ohne Wohnung; überlappende Tarife gleicher Art werden abgewiesen. Die Jahresprognose gilt für das Abrechnungsjahr ab dem Jahrestag von „gültig ab“ [ANNAHME: Vertragsbeginn = Abrechnungsbeginn, in der App erklärt]: abgelesener Teil exakt, Rest mit Ø je Tag der letzten 365 Tage zum aktuellen Arbeitspreis, Grundpreis für das ganze Jahr, Abschläge = 12 × Monatsabschlag. Keine Speicherung, Anzeige „Prognose, kein Messwert“ mit Rechenweg. Auffällig: +30 % zum Vorjahresmonat, sonst +50 % zum Schnitt der 6 Monate davor (mind. 3 Werte). Keine Saisonbereinigung und keine Wetterdaten (externer Dienst, Freigabe nötig).

### ADR-033 Raumklima: Messwerte gespeichert, Bewertungen berechnet – UMGESETZT in 0.34.0
- Entscheidung: Modul `energy.climate` mit `clm_reading` (Raum = Kern-Raum, ohne Raum = außen; Temperatur als Dezimaltext mit einer Nachkommastelle, Feuchte/CO₂ ganzzahlig, Herkunft Pflicht, „simuliert“ nur im Simulationsraum) und `clm_schedule` (Zeiträume als JSON, Absenktemperatur, höchstens ein aktiver Plan je Raum). Bewertungen werden nur zur Laufzeit berechnet: Magnus-Formel (DWD-Koeffizienten 6,112/17,62/243,12), absolute Feuchte; Lüften sinnvoll, wenn außen mindestens 0,5 g/m³ trockener; Dauer nach UBA-Faustwerten je Monat; Schimmel über abgeschätzte Wandoberflächentemperatur mit f_Rsi = 0,70 (DIN 4108-2) und 80 % Oberflächenfeuchte, ohne Außenwert grob über die Raumfeuchte; Werte älter als 24 h (außen 3 h) werden nicht bewertet. Gleitkomma ist hier zulässig, weil keine Geldbeträge betroffen sind und nichts davon gespeichert wird. Keine Wetterdaten (externer Dienst) und keine Thermostat-Steuerung (Phase 8, F-HW).

### ADR-034 Simulator schreibt über die Fach-APIs – UMGESETZT in 0.35.0
- Entscheidung: `src/sim/simulator.ts` verweigert den Start außerhalb des Simulationsraums. Szenarien sind Code-Objekte mit festem Seed (PRNG mulberry32, Normalverteilung per Box-Muller) und laufen über Inventar-, Zähler-, Tarif- und Raumklima-API mit Herkunft „simuliert“, damit dieselben Plausibilitätsprüfungen greifen wie bei echten Eingaben. Fehlerfälle werden absichtlich eingespeist und im Bericht als „abgefangen/nicht abgefangen“ ausgewiesen. „Leeren“ löscht endgültig, aber nur Zeilen mit `is_simulated = 1` der Simulator-Tabellen im Simulationsraum. Gleitkomma nur zur Erzeugung von Testwerten; gespeichert wird Dezimaltext. [OFFEN] Live-Zeitraffer und simulierte Geräte (Licht, Thermostat, Saugroboter, Programmlauf) folgen mit dem Geräte-Modell in Phase 8; eingefrorene Sensoren werden noch nicht erkannt.

### ADR-035 Gerätemodell, Sicherheitsklassen und Simulator-Adapter – UMGESETZT in 0.36.0
- Modul `smarthome.devices` mit `sh_device` (Fähigkeiten und Zustand als JSON, Adapter `simulator|homeassistant`) und `sh_event` (Befehle, Ereignisse, Fehler mit Auslöser `nutzer|automatisierung|simulator|gerät`, Klasse und Ergebnis).
- Sicherheitsklasse wird je Befehl im Code festgelegt (`securityOf`), nicht vom Gerät gemeldet; Unbekanntes = „hoch“. „Hoch“: Bestätigung über `confirmIdentity` (Face ID oder Passphrase, gleiche Prüfung wie beim Entsperren) direkt vor der Ausführung; Auslöser „automatisierung“ wird immer abgelehnt. Jeder Versuch (auch abgelehnt) wird protokolliert.
- Zustandsänderungen (Telemetrie) werden ohne Änderungsprotokoll direkt geschrieben, damit Zeitraffer und spätere Gerätewerte die Historie nicht fluten; Befehle stehen im Gerätprotokoll.
- Simulierte Geräte nur im Simulationsraum; Adapter `homeassistant` lehnt bis zur Freigabe F-HW-1 jeden Befehl ab.
- [OFFEN] Fehlgeschlagene Bestätigungen (falsche Passphrase) werden noch nicht im Geräteprotokoll vermerkt.

### ADR-036 Home-Assistant-Adapter über die WebSocket-API – UMGESETZT (ohne echte Verbindung) in 0.37.0
- Eigener schlanker Client (`src/modules/devices/homeassistant.ts`) statt der Bibliothek `home-assistant-js-websocket`: Es werden nur Anmeldung, `get_states`, `subscribe_events` (state_changed), `call_service` und `ping` gebraucht; keine neue Abhängigkeit.
- Die Socket-Erzeugung ist austauschbar; Tests laufen gegen eine nachgebaute Gegenstelle (`tests/haMock.ts`) nach der offiziellen Nachrichtenform.
- Entitäten werden über Domäne und `device_class` abgebildet; nicht unterstützte Entitäten werden ignoriert. Zustände werden wie beim Simulator ohne Änderungshistorie geschrieben.
- Sicherheitsklassen gelten unverändert; Home Assistant erhält einen Befehl erst, nachdem MyHome die Klasse geprüft hat. Der Befehlsweg ist in der App nicht gesetzt (Freigabe F-HW-1 fehlt).
- [BESTÄTIGT durch Test] Nur https-Adressen (wss): Die App läuft auf GitHub Pages über HTTPS, ws:// zu einer lokalen IP würde der Browser als gemischten Inhalt blockieren. Für die echte Verbindung braucht Home Assistant daher eine HTTPS-Adresse mit gültigem Zertifikat (z. B. über Tailscale, siehe 8.4) und eine CSP-Öffnung `connect-src` genau für diese Adresse.
- [OFFEN] Ablage des Tokens: Vorschlag verschlüsselt mit dem Datenschlüssel in den Einstellungen, nie im Backup im Klartext. Wird mit F-HW-1 entschieden.

### ADR-037 Automatisierungen über Domain-Events, nur bei geöffneter App – UMGESETZT in 0.38.0
- Modul `smarthome.automations` (`sa_scene`, `sa_rule`, `sa_run`) nutzt nur die Geräte-API. Zustandsänderungen kommen über den neuen Kern-Baustein `DomainEvents` (`src/core/events.ts`, nur im Speicher), den `Devices` bei jeder Zustandsänderung auslöst.
- Regeln dürfen keine Aktion der Klasse „hoch“ enthalten, auch nicht über eine Szene (Prüfung beim Speichern, beim Aktivieren, beim Ändern einer genutzten Szene und zusätzlich in `Devices.execute`).
- Zustandsauslöser feuern nur beim Übergang „nicht erfüllt → erfüllt“. Schleifenschutz: Kettenlänge (`depth`) ab 3 und mehr als 3 Ausführungen pro Regel und Minute werden abgelehnt und protokolliert. Konflikt- und Schleifenprüfung (Graph über gesteuerte Geräte und Zustandsauslöser) als Warnung vor dem Aktivieren.
- Ausführung nur bei geöffneter, entsperrter App (Zeitprüfung alle 20 s). Dauerhafte Automatisierungen sollen später in Home Assistant laufen (SMART-HOME-KONZEPT §7); das Anlegen in HA über die API wird erst nach F-HW-2 betrachtet.

### ADR-038 Gerätewerte als Messwerte über eine Brücke – UMGESETZT in 0.39.0
- `DeviceValueBridge` (`src/modules/devices/bridge.ts`) hört auf `device.state` und schreibt über die Kern-API `Meters` bzw. die Modul-API `Climate`; keine direkten Tabellenzugriffe auf fremde Module. Nur gemessene Änderungen (Auslöser Gerät/Simulator), nie Befehle.
- Zähler: höchstens ein Stand je Tag (erster Wert des Tages), Umrechnung Wh→kWh, L→m³; Warnungen der Plausibilitätsprüfung werden nicht automatisch bestätigt. Raumklima: höchstens alle 30 Minuten je Gerät.
- Herkunft „gerät“, im Simulationsraum oder bei Simulator-Geräten „simuliert“. Prognosen werden weiterhin nie gespeichert.
- Neue Geräteart `zaehler` (HA: `sensor` mit device_class energy/gas/water und state_class total/total_increasing). Migration `smarthome.devices` v2: `meter_id`, `record_climate`.
- E-10 als Entscheidungsvorlage vorbereitet; Entscheidung erst mit realer Hardware.

### ADR-039 Assistent auf der bestehenden Hinweis-Engine – UMGESETZT in 0.40.0
- Kein neues Regelsystem: Der Assistent erweitert die vorhandenen Modul-Hinweisregeln (`NoticeRule`) um Datenpunkte (`facts`), nächsten Schritt, Ziel (`actionModule`, auch `settings:<seite>`) und einstellbare ganzzahlige Schwellen (`params` mit Grenzen).
- Kernmigration v4: `notice.facts`, `next_step`, `action_module`, `snoozed_until`. Zurückgestellte Hinweise bleiben offen, werden aber bis zum Zeitpunkt nicht angezeigt; eine erneute Auswertung holt sie nicht vorzeitig zurück.
- Einstellungen (abgeschaltete Regeln, Schwellen) liegen je Datenraum in `setting` unter `assistant.prefs`; ungültige Werte fallen auf den Standard zurück.
- Bereich einer Regel = Bereich ihres Moduls. Alles läuft lokal; eine KI-Anbindung ist davon getrennt (9.4, eigene Freigabe).

### ADR-040 Finanzregeln als reine Auswertungen – UMGESETZT in 0.41.0
- Auswertungen in `src/modules/finance/insights.ts` als reine Funktionen über Buchungen (ganzzahlige Cent, bigint); Regeln lesen nur über `Ledger.reader`, `Planning`, `Contracts`, `Insurance`.
- Vergleichsmaß ist der Median (robust gegen einzelne Ausreißer), Mindestanzahl 5 Vergleichsbuchungen; Kategorie-Anstieg nur für den letzten vollen Monat (kein Fehlalarm durch halbe Monate) und nur, wenn in mindestens zwei der drei Vormonate gebucht wurde.
- Abo-Erkennung: gleiche Gegenpartei (Firmenzusätze entfernt) in ≥ 3 von 4 Monaten mit ±10 % um den Median, höchstens eine Zusatzbuchung (sonst Einkäufe); Buchungen aus Serien zählen nicht; Abgleich mit Anbieter/Name der Verträge.
- Budget-Hochrechnung linear (Ausgaben ÷ Tage × Monatstage + geplante Ausgaben) und ausdrücklich als Hochrechnung gekennzeichnet.
- Rechtliche Hinweise (§ 41 Abs. 5 EnWG, § 57 TKG) nur als „oft/in der Regel“ mit Verweis auf das Anbieterschreiben, keine Rechtsberatung.
- Doppelversicherung ohne Kfz, Kranken, Tier, Sonstige (dort sind mehrere Verträge üblich).

### ADR-041 Modulübergreifende Regeln und Wochenrückblick – UMGESETZT in 0.42.0
- `NoticeRule.needs` nennt weitere Module, deren API eine Regel liest; `ModuleRegistry.activeNoticeRules()` lässt die Regel weg, wenn eins fehlt. Die Regel gehört dem Modul, das den Hinweis „besitzt“ (Resteverwertung → Kochbuch, Unterversicherung → Versicherungen).
- Wert von Weggeworfenem: letzter eingetragener Preis × Menge ÷ Preismenge, ganzzahlig auf Cent abgerundet (`Pantry.wasted`); Produkte ohne Preis werden gezählt, aber nicht bewertet. Rückblick immer für den letzten vollen Monat.
- Unterversicherung vergleicht Kaufpreise (Inventar) mit der Versicherungssumme aktiver Hausratpolicen; ausdrücklich als Untergrenze gekennzeichnet, weil der Neuwert meist höher ist. Ab 90 % Info, darüber Warnung.
- Smart-Home-Regeln lesen nur den zuletzt gemeldeten Zustand und schalten nichts (keine Automatik aus Hinweisen).
- Wochenrückblick (`src/core/weeklyReview.ts`) bekommt nur schmale Lese-Schnittstellen der aktiven Module, rechnet zur Laufzeit und speichert nichts; Zeitraum sind die letzten 7 Tage einschließlich heute, Vergleich mit den 7 Tagen davor.

### ADR-042 Schnellerfassung per Link – UMGESETZT in 0.43.0
- Format im Adress-Anker (`#/neu?typ=…`), damit GitHub Pages und der Service Worker immer `index.html` ausliefern und nichts davon in Server-Protokollen landet (der Anker wird nicht übertragen).
- Ein Link schreibt nie selbst: er wird beim Start gelesen, sofort aus der Adresse entfernt (`history.replaceState`) und erst nach dem Entsperren als vorausgefülltes Formular gezeigt. Damit kann ein fremder Link weder ohne Entsperren noch ohne Bestätigung Daten anlegen.
- Strenge Prüfung (`src/core/quickLink.ts`): feste Typen, Betrag 0,01 bis 100.000 €, Mengen als Dezimaltext, Fälligkeit heute/morgen/Datum, Texte ohne Steuer- und Richtungszeichen, max. 120 Zeichen, Link max. 1.000 Zeichen.
- [UNVERIFIZIERT] iOS öffnet Links aus Kurzbefehlen nach bisherigen Berichten in Safari, nicht in der Home-Bildschirm-App; Safari hat einen getrennten Speicher. Deshalb Link-Test in den Einstellungen und ein Hinweis auf der Einrichtungsseite, statt dort versehentlich einen zweiten Datenbestand anzulegen.

### ADR-043 App-Kennzeichen ohne Push – UMGESETZT in 0.44.0
- Badging API (`navigator.setAppBadge`), auf iOS nur in der Home-Bildschirm-App ab 16.4 und nur mit Mitteilungs-Erlaubnis (WebKit-Blog „Badging for Home Screen Web Apps“). Die Erlaubnis wird nur beim Einschalten aus einer Nutzeraktion angefragt; MyHome zeigt selbst keine Mitteilungen.
- Standard „aus“, weil die Zahl auch bei gesperrtem iPhone sichtbar ist. Zählt offene, nicht zurückgestellte Hinweise des persönlichen Datenraums (nie Simulation), „nur wichtige“ = Warnung und kritisch.
- Aktualisierung nach jeder Hinweis-Auswertung (`AppService.updateBadge`), also nur bei geöffneter App; im Hintergrund bräuchte es Web-Push (E-12, nur Vorlage).

### ADR-044 Schnellvorlagen statt Kurzbefehle – UMGESETZT in 0.46.0
- [BESTÄTIGT] Link-Test des Auftraggebers am 10.12.2026: Ein Kurzbefehl mit „URL öffnen“ startet Safari, nicht die Home-Bildschirm-App. Safari hat getrennte Daten; Kurzbefehle-Vorlagen (Siri, NFC, Standort) sind als PWA damit nicht nutzbar.
- Ersatz innerhalb der App: Schnellvorlagen im +-Menü. Gespeichert als geprüfte Link-Parameter (gleiches Format und gleiche Prüfung wie ADR-042) in den Einstellungen des jeweiligen Datenraums, höchstens 12; ungültige Einträge werden beim Laden verworfen. Eine Vorlage füllt nur vor, gespeichert wird mit „Speichern“.
- Link-Format und Link-Test bleiben erhalten, falls iOS das Verhalten ändert.

### ADR-045 Automatische Sicherungen auf dem Gerät – UMGESETZT in 0.49.0
- [BESTÄTIGT, Recherche 12/2026] Eine Web-App auf dem iPhone kann weder im Hintergrund laufen (keine Background/Periodic Sync) noch selbst in iCloud Drive schreiben (keine File System Access API). Ein vollautomatisches iCloud-Backup ist als PWA nicht möglich; E-06 (manuell nach iCloud + Erinnerung) bleibt gültig.
- Umgesetzt: automatische, verschlüsselte Versionen im privaten App-Speicher (OPFS `autobackup/`), ausgelöst beim Start, bei Änderungen (höchstens alle 60 Minuten), beim Verlassen der App (nur bei aktiver Auto-Sperre) und nach Zeitplan (täglich/wöchentlich/nur manuell). Gleiches Format wie das manuelle Backup (ADR-007), Schlüssel aus der Sitzung, keine Passphrase-Eingabe.
- Jede Version wird zurückgelesen, per SHA-256 verglichen und vollständig entschlüsselt geprüft; scheitert die Prüfung, wird die Datei gelöscht und der Fehler gemeldet. Aufbewahrung: 7 Versionen bzw. 30 Tage, die neueste geprüfte Version wird nie gelöscht.
- „Neueste Sicherung in iCloud ablegen“ (Teilen → In Dateien sichern) bleibt ein bewusster Tipp. Der Assistent warnt bei Fehlern, veralteten Versionen und überfälliger iCloud-Ablage. Diese Versionen schützen vor Bedienfehlern und defekten Daten, **nicht** vor Verlust des iPhones.

### ADR-046 Erinnerungszentrale ohne Push – UMGESETZT in 0.49.0
- Ohne Push-Server (E-12 offen) kann eine Web-App bei geschlossener App nicht benachrichtigen. Zuverlässige Wecker kommen deshalb aus der **Kalenderdatei** mit Alarmen (VALARM, relative Auslöser); Text standardmäßig neutral („MyHome: Frist“), ausführlich nur auf Wunsch.
- In der App: zentrale Einstellungen je Kategorie (17 Kategorien, Vorlauf in Tagen), Mindest-Priorität, Uhrzeit, Ruhezeit, tägliche und wöchentliche Zusammenfassung, Verlauf (max. 200, Entdoppelung über Schlüssel), Glocke mit Zähler auf der Übersicht, Sprung zum Eintrag. Quellen nur über Modul-APIs (Kalender-Ableitung, Vorräte, Forderungen, Hinweise).

### ADR-047 Kurzbefehle über die Zwischenablage – UMGESETZT in 0.49.0
- Ersetzt für Kurzbefehle den Link-Weg (ADR-044): Text → In Zwischenablage → MyHome öffnen → „Aus Kurzbefehl einfügen“. Gleiche Prüfung wie ADR-042 (Befehl `myhome:…`, max. 1.500 Zeichen), erst nach Entsperren und mit Bestätigung. Neue Typen: Einnahme, Termin, Bestellung, Öffnen (14 Ziele), Backup, Dokument, Anwesenheit, Szene, Gerät (nur Licht/Steckdose), Tag, Text.
- Öffnet sich ein Link in Safari, bietet die Einrichtungsseite „Eintrag kopieren“ als Übergabe an.
- [UNVERIFIZIERT] Ob die Aktion „App öffnen“ Home-Bildschirm-Web-Apps anbietet.

### ADR-048 Sprachbefehle lokal und regelbasiert – UMGESETZT in 0.49.0
- Keine Web-Speech-Erkennung (sendet Audio an Apple-Server) und keine KI (E-16). Eingabe per Diktat der Tastatur oder Kurzbefehl „Text diktieren“; Auswertung lokal in `src/core/spoken.ts` (Beträge, Zahlwörter, Mengen mit Einheit, Datum/Uhrzeit, Kategorie-Hinweise). Bei geringer Sicherheit Rückfrage „Was meinst du?“; gespeichert wird nur nach Bestätigung.

### ADR-049 Anwesenheit ohne Dauerortung – UMGESETZT in 0.49.0
- Quellen: manuell, Kurzbefehl (iOS-Automation Ankommen/Verlassen), Standort einmalig, NFC, später Home Assistant, Simulation. Schutz gegen Flattern: Verzögerung beim Verlassen (5 min), Gegenmeldung verwirft, Mindestabstand 10 min; Hysterese am Radius. Koordinaten der Wohnung gerundet (4 Nachkommastellen); Prüfpositionen werden nicht gespeichert. Automatisierungen haben den Auslöser „Anwesenheit“; Klasse „hoch“ bleibt ausgeschlossen.

### ADR-050 NFC über Kurzbefehle-Automation – UMGESETZT in 0.49.0
- [BESTÄTIGT] Kein Web NFC in WebKit. Tags tragen nur eine zufällige Kennung im Kurzbefehl; die Aktion liegt verschlüsselt in MyHome (max. 30 Tags, Verlauf, Simulation). Unbekannte Kennungen werden abgelehnt.

### ADR-051 Widget-Schnittstelle statt Widgets – UMGESETZT in 0.49.0
- [BESTÄTIGT] Widgets brauchen WidgetKit (native App, E-03). Umgesetzt: Datenformat `myhome-widget/1`, Vorschau, Kurzbefehle-Widget als Schnellzugriff, exportierbare Momentaufnahme (Standard ohne Beträge und Namen, unverschlüsselt, aktualisiert sich nicht selbst). Keine echten Widgets.

### ADR-052 Erweitertes Gerätemodell und Diagnose – UMGESETZT in 0.50.0
- Neue Gerätearten ohne Schemaänderung (`kind` ist Text): Rauchmelder, Wassermelder, Bewegungsmelder (nur lesend), Geschirrspüler (wie Waschmaschine), Rollladen (Position, Klasse mittel). Home Assistant: binary_sensor smoke/moisture/motion/occupancy/presence, cover mit Position; Garagentore/Tore/Türen bewusst nicht. Hersteller-Geschirrspüler haben in HA keinen einheitlichen Bereich und werden nicht geraten, sondern als „nicht unterstützt“ mit Grund angezeigt (Geräte-Suche).
- Diagnose je Gerät (nicht erreichbar > meldet sich nicht (nur HA) > Batterie > Fehler 24 h), Hinweise „Rauch-/Wasseralarm“ (kritisch) und „Verbindung“ (Warnung, Schwelle einstellbar). MyHome ersetzt keinen zertifizierten Melder.

### ADR-053 Fernzugriff, App-Seite – UMGESETZT in 0.50.0 (gesperrt)
- Zwei Adressen (Heimnetz, unterwegs), nur https; Verbinder probiert lokal vor fern, erkennt Abbrüche, verbindet mit Wartezeiten 2 s → 5 min neu, stoppt bei abgelehntem Token. Ohne F-HW-1 baut er keine Verbindung auf. Token wird nicht gespeichert, solange F-HW-1 fehlt; danach nur im verschlüsselten Datenbestand [EMPFEHLUNG]. CSP-Öffnung für die HA-Adresse bleibt eine eigene Freigabe. Tunnel/VPN (E-10, Empfehlung Tailscale) ist nicht Teil der App.

### ADR-054 Assistent 11.10 – UMGESETZT in 0.50.0
- Neue Regeln `finance.kleinausgaben` (Sparpotenzial mit Jahreshochrechnung, Schwellen einstellbar) und `smarthome.automation-vorschlag` (nur Vorschläge; Regeln legt der Nutzer an). Ermüdungsschutz: mehr als zwei Info-Hinweise derselben Regel werden gebündelt; nach drei Ausblendungen in 90 Tagen schlägt der Assistent vor, die Regel abzuschalten – automatisch abgeschaltet wird nichts. Weiterhin keine KI (E-16).

### Abnahme Phase 10 und Projektabschluss (10.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 10 (bis Version 0.46.0) und damit alle Phasen abgenommen. Es beginnt die Praxisphase. Offen bleiben E-06, E-10, E-12 und F-HW-1 bis F-HW-3; eine native App wird erst nach Praxiserfahrung neu bewertet.

### Abnahme Phase 9 und Freigabe Phase 10 (09.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 9 (bis Version 0.42.0) abgenommen und Phase 10 (Erweiterte iPhone-Integration) freigegeben. E-16 ist entschieden: vorerst keine KI-Schnittstelle, der Assistent bleibt regelbasiert und sendet nichts. Phase 10 wird als PWA umgesetzt (E-14); Web-Push (E-12) nur als Vorlage.

### Abnahme Phase 8 und Freigabe Phase 9 (09.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 8 (bis Version 0.39.0) abgenommen und Phase 9 (Intelligenter Assistent) freigegeben. Die echte Home-Assistant-Verbindung (F-HW-1 bis F-HW-3), E-10 und die CSP-Öffnung bleiben offen bis zur Hardware. Eine KI-Schnittstelle (externer Dienst, private Daten) wird nur nach eigener Freigabe gebaut.

### Abnahme Phase 7 und Freigabe Phase 8 (09.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 7 (bis Version 0.35.0) abgenommen und Phase 8 (Smart Home und Automatisierungen) freigegeben. Reale Geräte und eine echte Home-Assistant-Verbindung bleiben an die Freigaben F-HW-1 bis F-HW-3 gebunden; die dafür nötige Öffnung der CSP für die eigene HA-Adresse wird gesondert vorgelegt.

### Abnahme Phase 6 und Freigabe Phase 7 (09.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 6 (bis Version 0.31.0) abgenommen und Phase 7 (Energie und Raumklima) freigegeben. Wetterdaten oder andere externe Dienste brauchen eine eigene Freigabe; Außenwerte werden bis dahin manuell erfasst.

### Abnahme Phase 5 und Freigabe Phase 6 (09.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 5 (bis Version 0.25.0) abgenommen und Phase 6 (Haushaltsmanagement) freigegeben. E-09 bleibt wie umgesetzt (Notfallzentrale nur nach Entsperren, Notfallblatt zum Drucken). Barcode-Erkennung per Kamera und Produktdaten aus Open Food Facts brauchen in Phase 6 eine eigene Freigabe (Bibliothek bzw. externer Dienst).

### Abnahme Phase 4 und Freigabe Phase 5 (09.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 4 (bis Version 0.20.0) abgenommen und Phase 5 (Wohnungsverwaltung) freigegeben. Damit gilt E-14 wie empfohlen: Erinnerungen weiter über die Kalenderdatei, Neubewertung nach Praxiserfahrung.

### Abnahme Phase 3 und Freigabe Phase 4 (09.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 3 (bis Version 0.15.0) abgenommen und Phase 4 (Persönliche Organisation) freigegeben. Praxisprüfungen auf dem iPhone (Kamera, PDF-Vorschau, Kalender-Import, Tempo der Texterkennung) bleiben als Rückmeldung erwünscht.

### Abnahme Phase 2 und Freigabe Phase 3 (09.12.2026)
[BESTÄTIGT] Der Auftraggeber hat Phase 2 (Version 0.10.0) abgenommen und Phase 3 (Verträge, Versicherungen, Dokumente) freigegeben. Offene Praxisprüfungen auf dem iPhone (echter Bank-CSV-Export, PDF über Druckansicht, Diagnose ab 0.2.0) bleiben als Rückmeldung erwünscht.

## Offene Entscheidungen

| ID | Frage | Empfehlung | Benötigt bis |
|---|---|---|---|
| ~~E-01~~ | Wo wird entwickelt? | **entschieden 08.12.2026: Ordner `Desktop\Neu97` (Firmen-OneDrive) bleibt Projektordner.** Risiko R-01 vom Auftraggeber akzeptiert; Regel: keine echten persönlichen Daten im Ordner. | erledigt |
| ~~E-02~~ | Freigabe Technologie (ADR-001) | **entschieden 08.12.2026: Variante B** | erledigt |
| E-03 | Jährlich 99 € für Apple Developer Program akzeptabel (jetzt oder später)? | Jetzt nein; Neubewertung nach Phase 4 | Phase 4 |
| ~~E-04~~ | Hosting | **entschieden 08.12.2026: GitHub Pages, öffentliches Repo `MauriceWa97/myhome`, Adresse https://mauricewa97.github.io/myhome/** | erledigt |
| ~~E-05~~ | DB-Vollverschlüsselung vs. feldweise | **entschieden 08.12.2026: Vollverschlüsselung der SQLite-Datei, umzusetzen als erstes Arbeitspaket von Phase 2 (vor Finanzdaten)** | erledigt |
| ~~E-06~~ | Automatisches Backup-Ziel | **entschieden 10.12.2026: manuell nach iCloud Drive + Erinnerung** (Option A, `docs/ENTSCHEIDUNGSVORLAGE-BACKUP-CLOUD.md`) | erledigt |
| E-07 | 5 Tabs oder 6 Hauptbereiche | 5 Tabs | Phase 1 |
| E-08 | Anrede in der App (Du/Sie) | Du | Phase 1 |
| ~~E-09~~ | Notfallzentrale ohne Entsperrung lesbar? | **umgesetzt nach Empfehlung 09.12.2026: nein, dafür Notfallblatt zum Drucken/als PDF** (ADR-024); Änderung auf Wunsch möglich | erledigt |
| E-10 | Fernzugriff Smart Home | Tailscale | Phase 8 |
| E-11 | Git-Repository: lokal only oder privates GitHub-Repo (Push erst nach Freigabe) | lokal + später privates Repo | Phase 1 |
| E-12 | Optionaler Web-Push-Dienst für Erinnerungen (anonyme Zeitpunkte an kostenlosen Worker) | vorerst keine Push-Mitteilungen (`docs/ENTSCHEIDUNGSVORLAGE-WEBPUSH.md`) | Phase 10 |
| ~~E-13~~ | Texterkennung (OCR) für Dokumente | **entschieden 09.12.2026: Tesseract.js selbst gehostet, nur auf Abruf** (ADR-014) | erledigt |
| ~~E-14~~ | Erinnerungen: PWA + Kalenderdatei, eigener Push-Dienst oder native App? | **entschieden 09.12.2026: PWA + Kalenderdatei beibehalten**, Neubewertung nach Praxis | erledigt |
| ~~E-15~~ | Barcodes per Kamera, Produktdaten aus Open Food Facts? | **entschieden 09.12.2026: Scanner mit zxing-wasm (MIT) selbst gehostet, ohne Produktdatenabfrage** (ADR-026) | erledigt |
| ~~E-16~~ | Optionale KI-Schnittstelle im Assistenten | **entschieden 09.12.2026: vorerst keine KI** (Option A, `docs/ENTSCHEIDUNGSVORLAGE-KI.md`) | erledigt |
