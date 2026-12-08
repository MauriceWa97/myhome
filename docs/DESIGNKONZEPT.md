# Designkonzept und Navigation

Stand: 08.12.2026 · Status: **[EMPFEHLUNG]**

## 1. Gestaltungsprinzipien
- Ausschließlich Dark Mode, angelehnt an iOS-Systemoptik (Apple Human Interface Guidelines), ohne Apple-Markenelemente zu kopieren.
- Klare Hierarchie: eine Hauptaussage pro Kachel, Details per Tippen.
- Einhandbedienung: Primäraktionen im unteren Drittel, Tab-Leiste unten, Schnellerfassung als „+“ unten rechts.
- Möglichst wenige Eingaben: Vorschläge, Vorbelegung aus Verlauf, Kamera/Barcode statt Tippen.
- Animationen nur zur Orientierung (Übergänge, Bestätigungen), respektiert „Bewegung reduzieren“.

## 2. Design-Tokens
| Token | Wert (Vorschlag) |
|---|---|
| Hintergrund | `#000000` (OLED), Ebene 1 `#1C1C1E`, Ebene 2 `#2C2C2E` |
| Text | primär `#FFFFFF`, sekundär `rgba(235,235,245,0.6)`, tertiär `0.3` |
| Akzent | Blau `#0A84FF` |
| Status | Positiv `#30D158`, Warnung `#FFD60A`, Kritisch `#FF453A`, Info `#64D2FF` |
| Bereichsfarben | Finanzen Grün, Organisation Blau, Haushalt Orange `#FF9F0A`, Wohnung Lila `#BF5AF2`, Energie Gelb, Smart Home Türkis `#40C8E0` |
| Simulation | Magenta-Banner `#FF375F` + gestreifter Rand |
| Schrift | Systemschrift (`-apple-system`, SF Pro), Größen nach iOS-Textstilen, Ziffern tabellarisch für Beträge |
| Radien | Kacheln 16 px, Eingaben 10 px |
| Abstände | 4-px-Raster (4/8/12/16/24/32) |
| Icons | eine Linien-Icon-Bibliothek, z. B. Lucide (MIT-Lizenz), einheitliche Strichstärke; SF Symbols dürfen in Web-Apps nicht frei verwendet werden [ANNAHME, Lizenz prüfen] |

Kontraste: mindestens WCAG AA (4,5:1 für Text), Farben nie als einziges Unterscheidungsmerkmal.

## 3. Navigationsstruktur
iOS-Tab-Leisten zeigen sinnvoll höchstens 5 Einträge. Sechs Hauptbereiche würden einen „Mehr“-Tab erzwingen. Empfehlung:

| Tab | Inhalt (Module) |
|---|---|
| **Übersicht** | 01 Dashboard, Hinweise (29), Kalender-Kurzansicht (08), heutige Aufgaben (09) |
| **Finanzen** | 02 Haushaltsbuch, 03 Finanzplanung, 04 Verträge, 05 Versicherungen |
| **Organisation** | 08 Kalender, 09 Aufgaben, 06 Bestellungen, 07 Wunschliste, 27 Dokumente, 19 Abfall |
| **Haushalt** | 16 Vorräte, 17 Einkaufsliste, 18 Kochbuch, 14 Reinigung, 15 Wäsche |
| **Zuhause** | 26 Mietwohnung, 11 Inventar, 12 Garantie, 13 Anleitungen, 25 Wartung, 10 Einzug, 28 Notfall, 20–22 Energie, 23 Smart Home, 24 Automatisierungen |

- „Zuhause“ fasst die vorgeschlagenen Bereiche **Wohnung** und **Smart Home** zusammen; Smart-Home-Steuerung ist zusätzlich als Dashboard-Kachel direkt erreichbar. (Offene Entscheidung E-07: 5 Tabs wie hier oder 6 Bereiche.)
- **Einstellungen** (31): Profil-Symbol oben rechts in der Übersicht.
- **Globale Suche:** Suchfeld oben in jedem Tab (nach unten ziehen), durchsucht alle aktiven Module.
- **Schnellerfassung:** „+“-Knopf in jedem Tab → Auswahl: Ausgabe, Aufgabe, Einkauf, Dokument scannen, Zählerstand, Notiz; letzte Auswahl zuerst.
- Jeder Tab beginnt mit einer **Bereichsübersicht** (Kacheln der Module mit Kennzahl), darunter Modullisten. Deaktivierte Module verschwinden; ist ein Bereich leer, verschwindet sein Tab.
- Tiefe maximal 3 Ebenen: Bereich → Modul → Detail.
- Verknüpfungen werden im Detail als Abschnitt „Verknüpft mit“ angezeigt (z. B. Waschmaschine → Rechnung, Garantie, Anleitung, Wartung, Gerät).

## 4. Dashboard
- Raster mit 2 Spalten; Kachelgrößen klein (1×1), breit (2×1), groß (2×2).
- Kacheln: Kontostand gesamt, Monatsbudget, nächste Fristen, Aufgaben heute, Hinweise, Einkaufsliste, ablaufende Lebensmittel, Abfall morgen, Raumklima, Smart-Home-Schnellschalter, Energie diesen Monat, Schnellzugriffe.
- Bearbeitungsmodus: lange drücken → verschieben, Größe ändern, entfernen; „Kachel hinzufügen“ zeigt nur Kacheln aktiver Module.
- Datenschutz-Schalter: Beträge ausblenden.

## 5. Formulare
Einheitliche Komponenten (Betrag mit Ziffernblock, Datum mit Schnellwahl „heute/morgen“, Kategorie mit Vorschlag, Anhänge), Pflichtfelder minimal, Validierung inline, „Speichern“ immer an derselben Stelle.

## 6. Diagramme
Linien für Verläufe, Balken für Monatsvergleiche, Ring nur für Budgetauslastung. Herkunft der Daten (gemessen/manuell/Prognose/simuliert) durch Linienstil und Legende. Achsen in deutschen Formaten (1.234,56 €, TT.MM.).

## 7. Sprache und Formate
Gesamte Oberfläche Deutsch, Du-Ansprache [ANNAHME, E-08], Zahlen/Datum nach `de-DE`, Zeitzone Europe/Berlin.
