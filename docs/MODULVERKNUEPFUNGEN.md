# Modulgrenzen und Modulverknüpfungen

Stand: 08.12.2026 · Status: **[EMPFEHLUNG]**

## 1. Grundsätze
- **Besitz:** Jede Tabelle gehört genau einem Modul oder dem Kern. Nur der Besitzer schreibt.
- **Verknüpfung statt Kopie:** Andere Module referenzieren über `link` oder Fremdschlüssel auf Kern-Entitäten.
- **Kommunikation:** Lesen über Modul-API, Reagieren über Domain-Events. Keine direkten Tabellenzugriffe.
- **Deaktivierte Module:** Events werden nicht zugestellt, Links bleiben erhalten, UI zeigt „Modul deaktiviert“.

## 2. Modulgruppen und Kern

| Gruppe | Module | Besitzt |
|---|---|---|
| Kern | 01 Dashboard, 27 Dokumente, 31 Einstellungen, Suche, Hinweise, Kalender-Basis, Aufgaben-Basis | residence, room, item, document, contact, organization, event, task, deadline, notice, link, rule |
| Finanzen | 02 Haushaltsbuch, 03 Finanzplanung | account, transaction, category, budget, … |
| Verträge | 04 Verträge, 05 Versicherungen | contract, insurance, claim |
| Organisation | 06 Bestellungen, 07 Wunschliste, 08 Kalender (Ansichten), 09 Aufgaben (Ansichten), 19 Abfall | order, wish_item, waste_* |
| Wohnung | 10 Einzug, 11 Inventar (Ansichten auf item), 12 Garantie, 13 Anleitungen, 25 Wartung, 26 Mietwohnung, 28 Notfall | move_project, warranty, maintenance_*, lease, … |
| Haushalt | 14 Reinigung, 15 Wäsche, 16 Vorräte, 17 Einkauf, 18 Kochbuch | food_item, product, shopping_*, recipe, … |
| Energie | 20 Strom, 21 Heizung/Klima, 22 Wasser | meter, meter_reading, tariff |
| Smart Home | 23 Smart Home, 24 Automatisierungen | device, sensor_sample, scene, automation |
| Querschnitt | 29 Assistent, 30 iPhone-Integration | Hinweisregeln, Kurzbefehl-Endpunkte |

## 3. Verknüpfungsmatrix (geforderte und ergänzte)

| Von | Nach | Art | Mechanismus |
|---|---|---|---|
| Verträge | Finanzplanung | Fixkosten, Budget | Event `ContractCostChanged` → Fixkostenliste liest Vertrags-API |
| Verträge | Haushaltsbuch | wiederkehrende geplante Buchung | `contract` erzeugt `recurrence`; Abgleich tatsächlicher Buchungen über Regel (Gegenpartei + Betrag) |
| Verträge | Kalender | Kündigungsfrist, Verlängerung | `deadline` → abgeleitetes `event` |
| Versicherungen | Verträge, Dokumente | 1:1-Erweiterung, Policen-PDF | FK `contract_id`, `link` |
| Bestellungen | Haushaltsbuch | Ausgabe, Rückerstattung | Event `OrderPlaced` → geplante Buchung; `RefundReceived` → Einnahme |
| Bestellungen | Inventar | Übernahme | Aktion erzeugt `item`, Link `order_line → item` |
| Bestellungen | Garantie | Kaufdatum, Händler | Gewährleistung startet mit Lieferdatum |
| Wunschliste | Finanzplanung, Bestellungen | Anschaffungsbudget, Kauf | Link `wish_item → order` |
| Garantie | Inventar, Aufgaben | Fristende | `deadline` + Aufgabe „Garantie läuft ab – prüfen“ |
| Wartung | Inventar/Geräte, Kalender | Intervall | `maintenance_plan.item_id`, erzeugt `task` + `event` |
| Anleitungen | Inventar | Handbuch | `link item → document (manual)` |
| Vorräte | Rezepte, Einkaufsliste | Bestand, Mindestbestand | Event `StockBelowMinimum` → Vorschlag; Rezept-API liefert Zutatenbedarf |
| Einkaufsliste | Haushaltsbuch | Einkauf → Ausgabe | Aktion „Einkauf abschließen“ erzeugt Buchung mit Summe |
| Energie | Finanzplanung | Verbrauchskosten, Prognose | Energie-API liefert Monatskosten (mit Herkunft) |
| Mietwohnung | Finanzplanung, Verträge, Kontakte | Miete, Kaution, Vermieter | `lease` als Vertragstyp, Kontakte im Kern |
| Abfall | Kalender | Abholtermine | erzeugt `event` |
| Einzug | Inventar, Wunschliste, Finanzen | Erstausstattung | Checkliste verlinkt auf wish_item, Kosten auf Buchungen |
| Smart Home | Inventar, Räume, Energie | Gerät = Gegenstand | `device.item_id`, Messwerte → `meter_reading (source=gerät)` |
| Notfall | Kontakte, Versicherungen, Mietwohnung | Lesesicht | aggregiert über APIs, Offline-Snapshot |
| Assistent | alle aktiven Module | Hinweise | Hinweisregeln je Modul im Manifest; Engine läuft zentral |
| Dokumente | alle | Belege, Fotos | `link` |

## 4. Vermeidung unkontrollierter Abhängigkeiten
- Abhängigkeitsrichtung: Module → Kern erlaubt; Modul → Modul nur über deklarierte API im Manifest (`requires: ['finance.ledger@^1']`).
- Optional-Abhängigkeiten (z. B. Bestellungen → Haushaltsbuch) müssen auch funktionieren, wenn das Zielmodul deaktiviert ist.
- Architekturtest im CI bricht bei verbotenen Importen ab.

## 5. Abgeleitete Kalender- und Aufgabeneinträge
Fristen, Zahlungen, Wartungen, Abfuhr und Mahlzeiten erzeugen keine Kopien, sondern **abgeleitete** Einträge (`source_module`, `source_id`). Ändert sich die Quelle, wird der Eintrag neu berechnet. Manuelle Überschreibungen werden mit `is_manual_override` gespeichert und bleiben erhalten.
