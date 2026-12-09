# Vorläufiges Datenmodell

Stand: 08.12.2026 · Status: **[EMPFEHLUNG – vorläufig, wird je Phase verfeinert]**

## 1. Konventionen
- Primärschlüssel: UUIDv7 (zeitlich sortierbar), Text.
- Jede Tabelle: `id`, `created_at`, `updated_at`, `deleted_at` (Papierkorb), `version` (optimistische Sperre), `is_simulated` (0/1).
- Zeitpunkte: ISO-8601 UTC. Kalendertage (Fristen, MHD): `YYYY-MM-DD` ohne Zeitzone.
- **Geld:** `amount_minor INTEGER` (Cent) + `currency TEXT` (Standard `EUR`). Niemals Gleitkomma. Prozentsätze/Tarife als Dezimal-Text (z. B. `"0.3241"` €/kWh) und Berechnung mit Dezimalbibliothek; Rundung kaufmännisch (half-up) nur am Ende, Rundungsregel pro Berechnung dokumentiert.
- **Mengen:** `quantity TEXT` (Dezimal) + `unit TEXT` (g, kg, ml, l, Stück, kWh, m³).
- Aufzählungen als Text mit CHECK-Constraint.
- Sensible Felder (IBAN, Vertragsnummern, Zugangsdaten) markiert als `sensitive` → feldweise verschlüsselt, falls keine Vollverschlüsselung der DB (Entscheidung E-05).

## 2. Kern-Entitäten (gehören keinem Fachmodul)

| Entität | Wichtige Felder | Zweck |
|---|---|---|
| `residence` | name, address, move_in, move_out, is_current | Wohnung / Umzüge |
| `room` | residence_id, name, area_m2, floor, photo_doc_id | Räume |
| `item` | name, category, room_id, manufacturer, model, serial_no, purchase_date, price_minor, status (aktiv/verkauft/entsorgt/geplant); ab Kernmigration v2 zusätzlich seller, quantity (≥ 1), received_on (Übergabe, Grundlage der Gewährleistung), disposed_on, disposal_note, notes | Gegenstand (Inventar, Geräte) |
| `document` | title, mime, size, sha256, storage_key, encrypted_key_ref, ocr_text, category, issued_at | Datei einmal gespeichert, mehrfach referenziert (Deduplizierung über sha256) |
| `contact` | name, role (Vermieter, Hausverwaltung, Handwerker, Versicherung …), phone, email, address, notes | Ansprechpartner |
| `organization` | name, type (Händler, Anbieter, Versicherer, Bank) | Firmen |
| `event` | title, start, end, all_day, source_module, source_id, recurrence (RRULE) | Kalendereinträge (auch abgeleitete) |
| `task` | title, due_date, priority, status, recurrence, checklist (JSON), source_module, source_id | Aufgaben |
| `deadline` | kind, date, basis (Berechnungsgrundlage, Text), is_manual_override, reminder_offsets, source_* | Fristen mit nachvollziehbarer Herleitung |
| `notice` | rule_id, severity, title, explanation, source_*, status (neu/gesehen/erledigt/ignoriert) | Hinweise des Assistenten |
| `link` | from_type, from_id, to_type, to_id, relation, created_at | modulübergreifende Verknüpfung |
| `tag` / `entity_tag` | name, color | Freie Schlagworte |
| `change_log` | entity_type, entity_id, field, old_value, new_value, at, actor (Nutzer/Regel/Import) | Änderungshistorie |
| `setting` | key, value (JSON) | Einstellungen, Modulaktivierung, Dashboard-Layout |
| `rule` | module, kind, definition (JSON), enabled, version | Buchungsregeln, Hinweisregeln, Automatisierungen |

## 3. Fachentitäten nach Modulgruppen (Auszug)

### Finanzen (Module 02, 03)
[BESTÄTIGT ab 0.3.0] Tabellennamen mit Präfix `fin_` (`fin_account`, `fin_category`, `fin_transaction`), Migration `finance.ledger` v1. Ausgaben negativ, Einnahmen positiv (Cent). Umbuchung = zwei Buchungen mit gemeinsamer `transfer_group_id`, ohne Kategorie (DB-Prüfregel), werden gemeinsam gelöscht und wiederhergestellt. Anfangssaldo gilt zum `opening_date`; frühere Buchungen zählen nicht zum Kontostand.
Migration `finance.ledger` v2: `category_source` (manuell | regel), `category_reason` (Begründung), `category_rule_id`. Buchungsregeln liegen in der Kern-Tabelle `rule` (module `finance.ledger`, kind `kategorie`, definition JSON: field, op, value, direction, categoryId, priority). Standardkategorien werden je Datenraum beim ersten Öffnen angelegt.
Migration `finance.ledger` v3: Tabelle `fin_import_batch` (Importlauf mit Zählern) und `fin_transaction.import_batch_id`. `import_hash` = SHA-256 über Konto, Datum, Betrag, normalisierte Texte und laufende Nummer identischer Zeilen (gekürzt auf 128 Bit). Die Importdatei selbst wird nicht gespeichert.
Migration `finance.ledger` v4: Tabelle `fin_recurrence` (Konto, optional Zielkonto für Umbuchungen, Betrag, Rhythmus, Start/Ende, `next_date` = erster noch nicht erzeugter Termin, `auto_book`, `is_active`). Erzeugte Termine sind Buchungen mit `status = geplant` und `recurrence_id`. Noch nicht gebuchte geplante Termine werden bei Änderung der Serie oder beim Ersetzen durch einen importierten Umsatz endgültig entfernt (protokolliert in `change_log`), da sie abgeleitete Daten sind.
[BESTÄTIGT ab 0.8.0] Finanzplanung, Präfix `plan_`, Migration `finance.planning` v1: `plan_budget` (category_id oder NULL = Gesamtbudget, amount_minor > 0 pro Monat, warn_percent 1–100, is_active), `plan_goal` (Sparziel und Rücklagentopf in einer Tabelle, kind sparziel | ruecklage; target_minor, target_date, monthly_minor, optional account_id), `plan_goal_entry` (Einzahlung positiv, Entnahme negativ; Stand eines Topfs = Summe, nie negativ). Töpfe sind gedankliche Aufteilungen, es entstehen keine Buchungen. Verbrauch, Kategorien und Kontostände liest das Modul nur über die Haushaltsbuch-API (`Ledger`, für Hinweisregeln `Ledger.reader`, nur lesend).
Migration `finance.planning` v2 (0.9.0): `plan_asset` (Depot, Altersvorsorge, Immobilie, Fahrzeug, Sonstiges, Kredit = Verbindlichkeit), `plan_asset_value` (Wertstand je Datum, value_minor ≥ 0, Restschuld bei Krediten positiv, `source` manuell | gerät | simuliert, derzeit immer manuell). Nettovermögen = gebuchte Kontostände zum Stichtag (`Ledger.balancesAt`) + letzter Wert je Vermögenswert − Restschulden. Liquiditätsprognose = heutiger Stand der gewählten Konten + `Ledger.projectedFlows` (offene geplante Buchungen, überfällige auf heute gelegt, plus Serientermine ab `next_date`); wird nie gespeichert und immer als Prognose gekennzeichnet.
Migration `finance.planning` v3 (0.10.0): `plan_installment` (Rate, Anzahl, abweichende letzte Rate, Rhythmus, erste Rate; optional `account_id` → im Haushaltsbuch als Serie (`recurrence_id`) plus ggf. Einzelbuchung für die letzte Rate (`last_transaction_id`) eingeplant; fällige Raten gelten laut Plan als bezahlt; Restschuld zählt ab Anlage bzw. erster Rate als Schuld), `plan_receivable` (forderung | schuld, Betrag, `paid_minor` für Teilzahlungen, Fälligkeit, `settled_date`; Zahlungen optional als Buchung im Haushaltsbuch; Teilzahlungen sind nicht einzeln datiert), `plan_scenario` (anschaffung | wohnkosten, Parameter als JSON mit Cent als Text). Simulationen rechnen in Cent mit exakten Brüchen (Annuität per Festkomma 10^24, Tilgungsplan centgenau, letzte Rate gleicht aus) und schreiben nie Buchungen.
- `account` (Girokonto, Bargeld, Sparkonto, Depot, Kreditkarte; opening_balance_minor)
- `transaction` (account_id, booking_date, value_date, amount_minor, counterparty, purpose, category_id, status: **geplant | tatsächlich**, import_hash für Duplikaterkennung, transfer_group_id für Umbuchungen, recurrence_id)
- `category` (Baum, Typ Einnahme/Ausgabe, steuerrelevant ja/nein)
- `recurrence` (RRULE, Betrag, Konto, Kategorie, nächstes Datum)
- `import_batch` (Datei-Dokument, Format, Bank-Profil, Anzahl, Duplikate)
- `budget` (Zeitraum, Kategorie, Betrag), `savings_goal`, `reserve_pot`, `asset_snapshot` (manueller Depotwert je Datum), `installment_plan`, `receivable` (Forderung/Auslage), `simulation_scenario` (Anschaffung, Wohnkosten)

### Verträge und Versicherungen (04, 05)
- `contract` (organization_id, contract_no*, start, min_term, renewal_term, notice_period, notice_rule, cost_minor, interval, status, cancellation_status) → erzeugt `deadline` (Kündigungsfrist) mit Herleitung
- `contract_price_history`
- **Umgesetzt (0.11.0, Migration `contracts.contracts` v1):** `con_contract` (name, provider, category, contract_no, customer_no, start_date, min_term_months, renewal `verlaengerung|unbefristet|keine`, renewal_months, notice_value, notice_unit `tage|wochen|monate`, to_month_end, is_consumer, cost_minor, cost_interval, account_id, recurrence_id → Serie im Haushaltsbuch über dessen API, ledger_category_id, status `aktiv|gekuendigt|beendet`, cancelled_on, cancellation_confirmed, end_date, manual_deadline, manual_end, manual_note, reminder_days, cancel_address, notes) und `con_price` (contract_id, valid_from, cost_minor, note). Die gültige Kündigungsfrist steht als Kern-`deadline` (kind `kuendigung`, basis = Herleitung, is_manual_override) mit source_module `contracts.contracts`.
- `insurance` erweitert `contract` 1:1 (coverage, deductible_minor, policy_no*)
- `claim` (Schadensfall: Datum, Beschreibung, Status, Erstattung)
- **Umgesetzt (0.13.0, Migration `contracts.insurance` v1):** `ins_policy` (contract_id → Vertrag aus Modul 04, nur über dessen API gelesen/geändert; kind, policy_no, insured_sum_minor, deductible_minor, coverage, hotline, claim_contact, notes; eindeutig je Vertrag) und `ins_claim` (policy_id, title, description, occurred_on, reported_on, claim_no, status `offen|gemeldet|in_bearbeitung|reguliert|abgelehnt|zurueckgezogen`, damage_minor, paid_minor, paid_on, transaction_id → Erstattung im Haushaltsbuch über dessen API, closed_on, last_contact_on, notes). Fotos und Belege über Kern-`link` (from_type `ins_claim` bzw. `ins_policy`).

### Organisation (06, 07, 08, 09, 19)
- **Aufgaben (0.18.0, ohne Migration):** Kern-`task` nutzt `recurrence` als JSON `{every, unit: tage|wochen|monate|jahre, basis: faellig|erledigt, day?}` und `checklist` als JSON `[{t, d}]`; `priority` 1 hoch, 2 normal, 3 niedrig. Folgeaufgaben verweisen per `link` (from `task` neu → to `task` alt, relation `vorgaenger`); Bezüge per `link` (from `task`, relation `bezug`) auf beliebige registrierte Einträge.
- `order` (merchant, order_date, total_minor, delivery_status, tracking_no, return_deadline, return_status, refund_open_minor)
- `order_line` (→ item nach Lieferung)
- **Umgesetzt (0.16.0, Migration `org.orders` v1):** `ord_order` (merchant, description, order_no, order_date, total_minor, payment_tx_id → Buchung im Haushaltsbuch über dessen API, delivery_status `bestellt|versendet|geliefert|storniert`, carrier, tracking_no, expected_on, received_on, is_distance, merchant_return_days, manual_return_deadline, manual_note, return_status `keine|angemeldet|versendet|erhalten|erstattet|abgelehnt`, return_started_on, return_sent_on, return_tracking, refund_expected_minor, refund_received_minor, refund_on, refund_tx_id, notes). Positionen (`order_line`) folgen mit dem Inventar (Phase 5). Rückgabefrist als Kern-`deadline` (kind `rueckgabe`, source_module `org.orders`); Rechnung und Retourenschein über Kern-`link` (from_type `ord_order`).
- `wish_item` (priority, target_price_minor, url, budget_minor, status) + `price_observation`
- **Umgesetzt (0.17.0, Migration `org.wishlist` v1):** `wish_item` (name, category, priority `hoch|mittel|niedrig`, target_price_minor, url (nur http/https), shop, wanted_by, status `offen|gekauft|verworfen`, goal_id → Sparziel über Planungs-API, order_id → Bestellung über Bestell-API, bought_on, bought_price_minor, closed_note, notes) und `wish_price` (item_id, observed_on, price_minor, shop, origin `manuell|gerät|simuliert` (derzeit immer manuell), note). Das Budget eines Wunsches ist das verknüpfte Sparziel.
- `waste_type`, `waste_pickup` (→ event)
- **Umgesetzt (0.20.0, Migration `org.waste` v1):** `waste_type` (name, color, rule_start, rule_weeks 1–52, rule_until, remind, notes) und `waste_pickup` (type_id, date, origin `manuell|import|ausfall`, import_uid, note). Rhythmus-Termine werden berechnet, nicht gespeichert; `ausfall` blendet einen berechneten Termin aus.
- **Umgesetzt (0.19.0, Migration `org.calendar` v1):** `cal_event` (title, start_date, end_date (einschließlich, mehrtägig), start_time/end_time `HH:MM` (ohne = ganztägig), location, repeat JSON `{every, unit, day?}`, repeat_until, reminder_minutes (nur für die Kalenderdatei), notes). Abgeleitete Einträge werden nicht gespeichert.

### Wohnung (10, 11, 12, 13, 25, 26, 28)
- **Umgesetzt (0.21.0, Kernmigration v2):** Das Inventar (Modul 11) nutzt nur die Kern-Entitäten `residence`, `room`, `item`; keine eigenen Tabellen. Übernahme aus einer Bestellung als `link` ord_order → item (relation `inventar`); die Belege der Bestellung werden zusätzlich als item → document (`beleg`) verknüpft, nicht kopiert. Wert = Summe Kaufpreis × Menge der vorhandenen Gegenstände (ohne Wertverlust).
- `move_project` (Umzug: Checklisten, Kosten), `handover_protocol` (Zählerstände, Mängel, Fotos)
- **Umgesetzt (0.22.0, Migrationen `home.warranty` v1, `home.manuals` v1):** `war_guarantee` (item_id, label = Name des Gegenstands, kind `hersteller|haendler|verlaengert`, provider, start_date, months, manual_end + manual_note, conditions, registration_required, registered_on, cost_minor, notes) und getrennt `war_statutory` (item_id, label, seller, handover_date, months 24 oder bei gebrauchter Ware 12, is_used, manual_end + manual_note, notes). Enden als Kern-`deadline` (kind `garantie` bzw. `gewaehrleistung`) mit Herleitung; Fristen entfallen, solange der Gegenstand verkauft, entsorgt oder gelöscht ist. `man_care` (item_id, label, care, support_phone, support_url, manual_url; höchstens einer je Gegenstand); die Anleitung selbst ist ein `document` mit Link item → document (`anleitung`). Keine Fremdschlüssel auf `item`, damit endgültiges Löschen aus dem Papierkorb nicht blockiert.
- `warranty` (item_id, kind: **herstellergarantie**, provider, start, end, conditions) und `statutory_warranty` (item_id, **gesetzliche Gewährleistung**, seller, start = Übergabe, end, Hinweis auf Beweislastumkehr – getrennte Tabellen)
- **Umgesetzt (0.23.0, Migration `home.maintenance` v1):** `mnt_plan` (item_id oder leer für die Wohnung, title, every, unit `tage|wochen|monate|jahre`, basis `erledigt|faellig`, next_due, last_done, task_id → offene Kern-Aufgabe, active, instructions, notes) und `mnt_log` (plan_id, item_id, kind `wartung|reparatur|reklamation`, title, date, provider, cost_minor, tx_id → Buchung über Haushaltsbuch-API, coverage `keine|garantie|gewaehrleistung|versicherung|kulanz`, status `offen|in-bearbeitung|erledigt|abgelehnt`, resolved_on, description, notes). Reparaturen und Reklamationen sind Einträge in `mnt_log`, keine eigenen Tabellen.
- `repair` / `complaint`
- `manual` = document mit Link zu item
- `maintenance_plan` (item_id, interval, action) und `maintenance_log`
- **Umgesetzt (0.24.0, Migration `home.lease` v1):** `lease_contract` (residence_id, landlord, landlord_contact, manager, manager_contact, start_date, fixed_until, ended_on, deposit_minor, deposit_paid_on, deposit_form, deposit_note, deposit_returned_minor/_on, rent_kind `normal|staffel|index`, recurrence_id → Haushaltsbuch-Serie, notes), `lease_rent` (contract_id, valid_from, cold_minor, utilities_minor, heating_minor, reason, note; Mietverlauf, erster Eintrag = Vertrag), `lease_statement` (Zeitraum, received_on, costs_minor, prepaid_minor, due_on, settled_on, tx_id, objection_sent_on), `lease_defect` (title, description, room_id, noticed_on, reported_on, fix_by, status, fixed_on, reduction_note), `lease_letter` (date, direction `ein|aus`, channel, subject, summary, answer_by, answered_on; Bezug per `link` „betrifft“). Kern-Fristen: `einwendung`, `mangel`, `antwort`. Vermieter als Text statt `contact` [ANNAHME: genügt für einen Mietvertrag].
- `lease` (Mietvertrag: Kaltmiete, Nebenkosten, Kaution, Vermieter-contact), `utility_statement` (Nebenkostenabrechnung), `defect` (Mangel), `correspondence`
- `emergency_info` (Sicherungskasten, Absperrhahn, Notfallkontakte) – immer offline verfügbar, optional ohne Face ID lesbar (Entscheidung E-09)
- **Umgesetzt (0.25.0, Migration `home.emergency` v1):** `emg_entry` (kind `kontakt|ort|info`, title, phone, detail, sort). Nur nach Entsperren lesbar (E-09, ADR-024); Notfallblatt per Druckansicht.
- **Umgesetzt (0.25.0, Migration `home.movein` v1):** `mov_project` (title, move_date, to_residence_id, from_residence_id, status `planung|abgeschlossen`, notes; Checkliste = Kern-`task` mit `link` task→mov_project), `mov_handover` (residence_id, kind `einzug|auszug`, date, participants, keys, notes, signed; Fotos per `link` „dokument“), `mov_meter` (handover_id, kind, meter_no, reading als Dezimaltext, unit, origin `manuell|gerät|simuliert`, note), `mov_damage` (handover_id, room_id, description, responsible `vorhanden|mieter|vermieter|offen`, fixed).

### Haushalt (14, 15, 16, 17, 18)
- `cleaning_plan`, `cleaning_log`, `supply` (Reinigungs-/Waschmittel mit Bestand und Mindestbestand)
- `laundry_program`, `laundry_run`
- `food_item` (product_id, location: Kühlschrank/Gefrier/Vorrat, quantity, unit, **best_before** (MHD) und **use_by** (Verbrauchsdatum) als getrennte Felder, opened_at)
- `product` (Barcode, Name, Standardeinheit, Kategorie, letzter Preis)
- `shopping_list`, `shopping_list_item` (→ transaction nach Einkauf)
- `recipe`, `recipe_ingredient` (product_id, quantity, unit), `meal_plan_entry`
- **Umgesetzt (0.26.0, Migration `household.pantry` v1):** `pan_product` (name, barcode EAN/GTIN eindeutig, category, unit, location, min_qty, opened_days, price_minor + price_qty + price_on, notes), `pan_stock` (product_id, location `kuehlschrank|gefrierschrank|vorrat|sonstiges`, quantity Dezimaltext, **best_before** (MHD), **use_by** (Verbrauchsdatum), opened_on, frozen_on, added_on, note), `pan_usage` (product_id, date, quantity, kind `verbraucht|weggeworfen`, reason).
- **Umgesetzt (0.28.0, Migration `household.shopping` v1):** `shop_list` (name, shop, status `offen|erledigt`, done_on, total_minor, tx_id → Haushaltsbuch, notes), `shop_item` (list_id, product_id → Vorräte-Produkt optional, name, quantity Dezimaltext, unit, category, checked, price_minor, source `manuell|mindestbestand|rezept`, note, sort).
- **Umgesetzt (0.29.0, Migration `household.recipes` v1):** `rec_recipe` (title, servings, minutes, category, tags, instructions, source, favorite, notes), `rec_ingredient` (recipe_id, product_id → Vorräte-Produkt bei gleicher Einheit, name, quantity Dezimaltext, unit, note, optional, sort), `rec_plan` (date, meal `fruehstueck|mittag|abend|snack`, recipe_id oder title, servings, cooked_on, note).
- **Umgesetzt (0.30.0, Migration `household.cleaning` v1):** `cln_routine` (room_id → Kern-Raum, title, every, unit, basis, next_due, last_done, task_id → Kern-Aufgabe, active, minutes, supplies, instructions), `cln_log` (routine_id, date, minutes, note). Putzmittel: Vorräte-Produkte der Kategorie „Reinigungsmittel“ (statt `supply`, ADR-029).
- **Umgesetzt (0.31.0, Migration `household.laundry` v1):** `lau_program` (name, temperature 0–95, spin, minutes, detergent_id/softener_id → Vorräte-Produkt, dose/softener_dose als Dezimaltext, favorite, notes), `lau_run` (program_id, title, date, started_at, ends_at, status `laeuft|trocknet|erledigt`, drying `leine|trockner|keins`, load, detergent (Text), used (JSON der gebuchten Mengen), missing, done_on, note).

### Energie und Smart Home (20–24)
- `meter` (Strom/Wasser/Gas/Wärme, residence_id, meter_no), `meter_reading` (Datum, Wert, **source: manuell | gerät | simuliert**)
- `tariff` (Arbeitspreis, Grundpreis, gültig ab/bis)
- **Umgesetzt (0.40.0, Kern-Migration v4):** `notice` zusätzlich facts (JSON `[{label, value}]`), next_step, action_module (Modul-ID oder `settings:<seite>`), snoozed_until.
- **Umgesetzt (0.32.0, Kern-Migration v3):** `meter` (residence_id, room_id, kind `strom|wasser_kalt|wasser_warm|gas|waerme|heizkosten`, label, meter_no, unit, installed_on, removed_on, predecessor_id → Vorgänger bei Zählerwechsel, conversion = kWh je m³ bei Gas, notes), `meter_reading` (meter_id, date, value als Dezimaltext, source `manuell|gerät|simuliert`, reading_kind `ablesung|einbau|ausbau|abrechnung`, note), `tariff` (kind, residence_id, provider, valid_from/valid_to, unit_price als Dezimaltext €/Einheit, base_minor_year, advance_minor je Monat, contract_id, notes; genutzt ab 7.2). Verbräuche werden nicht gespeichert.
- **Umgesetzt (0.34.0, Migration `energy.climate` v1):** `clm_reading` (room_id → Kern-Raum, leer = außen; measured_at lokal `JJJJ-MM-TTTHH:MM`, temperature als Dezimaltext, humidity % ganzzahlig, co2 ppm, source `manuell|gerät|simuliert`, note), `clm_schedule` (room_id, name, active, base_temp, periods als JSON `[{days:[1..7], from, to, temp}]`, notes). Taupunkt, Lüftungsempfehlung und Schimmelrisiko werden nicht gespeichert.
- **Umgesetzt (0.36.0, Migration `smarthome.devices` v1):** `sh_device` (name, kind `licht|steckdose|thermostat|fenster|sensor|saugroboter|waschmaschine|schloss|ventil`, room_id → Kern-Raum, item_id → Inventar, adapter `simulator|homeassistant`, external_id, capabilities/state als JSON, available, last_seen, notes), `sh_event` (device_id, at, kind `befehl|ereignis|fehler`, command, data, security `niedrig|mittel|hoch`, actor, result `ok|abgelehnt|fehler`, message).
- **Umgesetzt (0.39.0, Migration `smarthome.devices` v2):** `sh_device.meter_id` → Kern-Zähler, `sh_device.record_climate` (0/1); neue Geräteart `zaehler` (Zustand value/unit).
- `device` (residence_id, room_id, item_id?, adapter, external_id, capabilities JSON, is_simulated)
- `sensor_sample` (device_id, metric, value, at, **source**) – verdichtet (Stundenmittel) nach 30 Tagen
- **Umgesetzt (0.38.0, Migration `smarthome.automations` v1):** `sa_scene` (name, actions als JSON `[{deviceId, cmd}]`, notes), `sa_rule` (name, enabled, trigger JSON `zeit|zustand|manuell`, conditions JSON `zeitfenster|zustand`, actions JSON inkl. `{sceneId}`, last_run_at, notes), `sa_run` (rule_id oder scene_id, at, mode `ausfuehrung|trockenlauf`, trigger, result `ok|teilweise|uebersprungen|abgelehnt|fehler`, details JSON je Aktion).
- `scene`, `automation` (Trigger, Bedingungen, Aktionen, Sicherheitsklasse), `automation_run` (Ausführungshistorie, Ergebnis, Fehler)

## 4. Herkunftskennzeichnung von Messwerten (Pflicht)
Jeder Messwert hat `source`. Diagramme und Prognosen zeigen die Herkunft sichtbar an. Prognosen sind als **Prognose** beschriftet und werden nie in `meter_reading` gespeichert. Simulierte Werte existieren nur im Simulationsraum.

## 5. Dokumentspeicher
- Dateien liegen verschlüsselt im Origin Private File System (OPFS) unter zufälligem `storage_key`; jede Datei mit eigenem Dateischlüssel, der mit dem Datenschlüssel umschlossen wird.
- Deduplizierung über SHA-256 des Klartexts (nur lokal berechnet).
- OCR-Text wird in den FTS-Index übernommen (nur lokal).
- **Umgesetzt (0.12.0):** Kern-Tabelle `document` (bestehendes Schema, keine Migration): title, mime (PDF, JPEG/PNG/WebP/HEIC/GIF, Text), size, sha256, storage_key, wrapped_file_key, ocr_text (bis 3.4: vom Nutzer eingetragene Stichworte), category (`rechnung|vertrag|versicherung|bank|steuer|garantie|wohnung|gesundheit|ausweis|sonstiges`), issued_at. Höchstens 25 MB je Datei; Fotos werden auf 2400 px Kantenlänge verkleinert. Dubletten (gleiche SHA-256, nicht im Papierkorb) werden nicht neu gespeichert, sondern verknüpft. Verknüpfung über Kern-`link`: from_type = Tabelle des Eintrags (z. B. `fin_transaction`, `con_contract`), to_type = `document`, relation `beleg|vertrag|dokument`.

## 6. Migrationen
Jedes Modul liefert nummerierte Migrationen (`0001_init.sql` …). Migrationen sind nur vorwärts; vor Ausführung automatisches lokales Backup; Tests prüfen Migration von jeder veröffentlichten Version.
