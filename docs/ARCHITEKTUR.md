# Systemarchitektur

Stand: 08.12.2026 · Status: **[EMPFEHLUNG – setzt Freigabe der Technologie voraus]**
Grundlage: Variante B „PWA-first, Capacitor-ready“ (siehe TECHNOLOGIEVERGLEICH.md). Die Schichten sind so geschnitten, dass sie auch bei Variante A/C gelten; nur die Adapter ändern sich.

## 1. Leitprinzipien
1. **Local-first:** Die Datenbank auf dem iPhone ist die einzige Wahrheit. Kein Server hält Nutzdaten.
2. **Offline-first:** Alle Grundfunktionen arbeiten ohne Netz. Netz ist nur für Backup-Upload, Smart Home und optionale Dienste nötig.
3. **Einmal erfassen, mehrfach verknüpfen:** Gemeinsame Kern-Entitäten (Gegenstand, Dokument, Termin, Buchung, Kontakt) gehören dem Kern, Module referenzieren sie.
4. **Ports & Adapter:** Fachlogik kennt keine Plattform-APIs. Plattformzugriffe laufen über Schnittstellen.
5. **Module sind Plugins:** Jedes Modul registriert sich mit Manifest; deaktivierte Module laden keinen Code und erzeugen keine Hinweise.
6. **Regeln vor KI:** Intelligente Funktionen sind deterministische, erklärbare Regeln. KI ist ein optionaler Adapter.
7. **Simulation ist ein eigener Datenraum**, nie Teil der Produktivdaten.

## 2. Schichtenmodell

```
┌──────────────────────────────────────────────────────────┐
│ UI-Schicht: App-Shell, Navigation, Dashboard, Modul-Views │
├──────────────────────────────────────────────────────────┤
│ Anwendungsschicht: Use Cases je Modul, Schnellerfassung,  │
│ Globale Suche, Hinweis-Engine, Regel-Engine, Undo/Papierkorb│
├──────────────────────────────────────────────────────────┤
│ Domänenschicht: Entitäten, Wertobjekte (Geld, Menge,      │
│ Zeitraum, Frist), Fachregeln, Domain-Events                │
├──────────────────────────────────────────────────────────┤
│ Kern-Dienste: Event-Bus, Verknüpfungsdienst (Links),      │
│ Änderungshistorie, Validierung, Protokollierung, Migration │
├──────────────────────────────────────────────────────────┤
│ Ports (Interfaces)                                        │
│ Storage · Crypto/KeyStore · Auth · Notifications · Files ·│
│ Camera/Scanner · BackupTarget · SmartHome · AI · Clock     │
├──────────────────────────────────────────────────────────┤
│ Adapter (austauschbar)                                    │
│ Web: SQLite-WASM/OPFS, WebCrypto, WebAuthn, ICS-Export,   │
│      Web Push (optional), Dropbox/GDrive/Datei-Export,     │
│      Home Assistant (WS), Simulator                        │
│ Später Capacitor: SQLite nativ, Keychain, LocalAuth,      │
│      UNNotification, iCloud, Core NFC, WidgetKit           │
└──────────────────────────────────────────────────────────┘
```

## 3. Modul-System
Jedes Modul ist ein Ordner `src/modules/<modulname>/` mit:
- `manifest.ts`: ID (z. B. `finance.ledger`), Name, Version, Abhängigkeiten (nur zu Kern oder deklarierten Modul-Schnittstellen), Navigationseinträge, Dashboard-Kacheln, Suchanbieter, Hinweisregeln, Berechtigungen, DB-Migrationen.
- `domain/`, `application/`, `ui/`, `migrations/`, `tests/`.

Regeln:
- Module greifen **nie** direkt auf Tabellen anderer Module zu. Zugriff nur über veröffentlichte Modul-API (`api.ts`) oder Domain-Events.
- Kern-Entitäten (siehe DATENMODELL.md) dürfen alle Module lesen und verknüpfen.
- Zyklische Modulabhängigkeiten werden durch einen automatisierten Architekturtest verhindert (z. B. dependency-cruiser).
- Deaktivieren eines Moduls löscht keine Daten. Verknüpfungen zu deaktivierten Modulen werden als „ausgeblendet“ angezeigt.

## 4. Kern-Dienste
| Dienst | Aufgabe |
|---|---|
| Event-Bus | Synchron in einer DB-Transaktion (z. B. `BookingCreated`, `ItemPurchased`) plus asynchrone Folgereaktionen. |
| Verknüpfungsdienst | Typisierte Links zwischen beliebigen Entitäten (Tabelle `link`), mit erlaubten Link-Typen pro Paar. |
| Änderungshistorie | Jede Änderung schreibt einen Eintrag in `change_log` (Entität, Feld, alt, neu, Zeitpunkt, Quelle). |
| Papierkorb | Soft-Delete mit `deleted_at`; endgültiges Löschen nach konfigurierbarer Frist (Standard 30 Tage). |
| Hinweis-Engine | Sammelt Hinweise aller aktiven Module (Fristen, Budget, MHD, Wartung) in `notice`, priorisiert, dedupliziert. |
| Regel-Engine | Wenn-Dann-Regeln für Buchungskategorisierung, Hinweise und Automatisierungen; deklarativ als JSON gespeichert, versioniert. |
| Planer (Scheduler) | Berechnet Fälligkeiten (wiederkehrende Buchungen, Aufgaben, Wartung). Läuft beim App-Start und bei Rückkehr in den Vordergrund (kein Hintergrund in PWA). |
| Benachrichtigungs-Port | Zentral. Web: Hinweis in App + Export als ICS-Kalender mit Alarmen; optional Web Push. |
| Suche | Globale Suche über FTS5-Index, in den jedes Modul seine Einträge einspeist. |
| Protokoll | Strukturiertes lokales Log (Level, Modul, Ereignis, keine personenbezogenen Inhalte), Ringpuffer. |
| Automatische Sicherung (11.1) | `core/backup/autoBackup.ts`: verschlüsselte, zurückgelesene und geprüfte Versionen in OPFS `autobackup/`, Auslöser Start/Änderung/Verlassen/Zeitplan, Aufbewahrung; kein Hintergrund. |
| Erinnerungszentrale (11.2) | `core/notify.ts`: sammelt Termine, Fristen, Aufgaben, Vorräte, Forderungen und Hinweise über Modul-APIs; Prioritäten, Ruhezeit, Verlauf, Entdoppelung; Kalenderdatei mit Weckern. |
| Befehlsweg (11.3/11.4/11.6) | `core/quickLink.ts` (Befehle `myhome:…`, geprüft), `core/spoken.ts` (lokale Spracherkennung), `core/nfc.ts` (Tag-Kennungen). Alles mündet in ein vorausgefülltes Formular; gespeichert wird erst nach Entsperren und Bestätigung. |
| Anwesenheit (11.7) | `core/presence.ts`: Status mit Quelle, Verzögerungen gegen Flattern, Verlauf; löst Automatisierungen aus. Keine Dauerortung. |
| Widget-Schnittstelle (11.5) | `core/widgetData.ts`: Format myhome-widget/1, standardmäßig ohne Beträge und Namen. |
| Migration | Versionierte, vorwärtsgerichtete SQL-Migrationen pro Modul; vor jeder Migration automatisches lokales Backup. |

## 5. Datenfluss-Beispiel „Waschmaschine“
1. Wunschliste: `WishItem` „Waschmaschine“ (Budget 600 €).
2. Kauf: Aktion „Gekauft“ erzeugt `Order` (Händler, Preis, Rückgabefrist) und eine geplante `Transaction` (Haushaltsbuch). WishItem → Status „gekauft“, Link `wish → order`.
3. Lieferung: Aktion „Ins Inventar übernehmen“ erzeugt `Item` (Kern-Entität) mit Kaufdatum/Preis aus der Bestellung; Link `order → item`.
4. Rechnung wird einmal als `Document` gespeichert und mit Order, Transaction und Item verknüpft (keine Kopie).
5. Garantie: `Warranty` (Hersteller, 2 Jahre) und `StatutoryWarranty` (Gewährleistung, 2 Jahre ab Übergabe) referenzieren das Item.
6. Anleitung (PDF) als Document, Link `item → manual`.
7. Wartung: `MaintenancePlan` „Trommelreinigung alle 30 Tage“ am Item, erzeugt `Task` und Kalendereintrag.
8. Smart Home: optional `Device` mit `item_id`; Simulationsgerät nur im Simulationsraum.

## 6. Datenräume (Profile)
| Datenraum | Inhalt | Speicher |
|---|---|---|
| `produktiv` | echte persönliche Daten | eigene DB-Datei, eigener Datenschlüssel |
| `simulation` | Simulationswohnung, -geräte, -messwerte | getrennte DB-Datei, deutlich markierte UI (Banner, Farbe) |
| `demo` (optional) | Beispieldaten für Screenshots/Tests | getrennte DB-Datei |

Wechsel nur über Einstellungen mit Bestätigung. Kein Export/Import zwischen Räumen ohne ausdrückliche Bestätigung; simulierte Datensätze tragen zusätzlich `is_simulated = 1`.

## 7. Wohnungen und Umzüge
`Residence` (Wohnung) ist eine Kern-Entität mit Zeitraum (Einzug/Auszug). Räume, Zähler, Mietvertrag, Abfallkalender und Smart-Home-Geräte hängen an der Wohnung. Inventar-Gegenstände haben einen aktuellen Standort (Raum), der beim Umzug umgehängt wird. Historische Daten bleiben der alten Wohnung zugeordnet.

## 8. Smart Home
Siehe SMART-HOME-KONZEPT.md. Kurz: einheitliches Geräte-/Fähigkeitsmodell (15 Gerätearten seit 11.8, Melder nur lesend), Adapter für Home Assistant (bevorzugt, Geräte-Suche mit Begründung für nicht unterstützte Entitäten), Simulator und später direkte Herstellerschnittstellen. Diagnose je Gerät (Erreichbarkeit, letzte Meldung, Batterie, Fehler 24 h). Fernzugriff App-Seite (`modules/devices/remote.ts`): Verbinder mit Heimnetz- und Fern-Adresse, lokal zuerst, Wiederverbindung mit Wartezeiten, gesperrt bis F-HW-1; Tunnel/VPN liegt außerhalb der App (E-10).

## 9. Updates und Versionierung
- Semantische Versionierung der App; DB-Schemaversion pro Modul.
- Service Worker installiert neue Versionen erst nach Bestätigung („Update verfügbar – jetzt neu laden“), vorher automatisches lokales Backup.
- Modul-APIs und Backup-Format sind versioniert (`backupFormatVersion`).
- Reproduzierbare Builds: gesperrte Abhängigkeiten (Lockfile), festgelegte Node-Version, CI-Build aus Git-Tag.

## 10. Fehlerbehandlung und Wiederanlauf
- Alle Schreibvorgänge in Transaktionen. Fehler → Rollback, nutzerfreundliche Meldung, Log-Eintrag.
- Beim Start Integritätsprüfung (`PRAGMA integrity_check` periodisch, Schema-Version, Schlüsselprüfung).
- Abgebrochene Migration → Wiederherstellung aus dem Vor-Migrations-Backup.
- „Sicherer Modus“: Start nur mit Kernmodulen, wenn ein Modul beim Start wiederholt fehlschlägt.
