# Modulkatalog

Stand: 08.12.2026 · Der vollständige Funktionsumfang je Modul ist im Projektauftrag v0.3 festgelegt **[BESTÄTIGT]** und in ANFORDERUNGEN.md referenziert. Hier: Zuordnung, Phase, technische Machbarkeit in Variante B (PWA) und Hinweise.

**Aktueller Umsetzungsstand je Modul (Phase 11): `docs/SOLL-IST-MATRIX.md`.**

Legende Machbarkeit PWA: ✅ voll · ⚠️ mit Einschränkung/Umweg · ❌ nur nativ (Variante C)

| Nr | Modul | ID | Tab | Phase | PWA | Hinweise / Einschränkungen |
|---|---|---|---|---|---|---|
| 01 | Dashboard | core.dashboard | Übersicht | 1 | ✅ | Kachel-API pro Modul |
| 02 | Haushaltsbuch | finance.ledger | Finanzen | 2 | ✅ | CSV-Import; Cent-Ganzzahlen; Belege über Dokumente |
| 03 | Finanzplanung | finance.planning | Finanzen | 2 | ✅ | Prognosen gekennzeichnet |
| 04 | Verträge & Abos | contracts.contracts | Finanzen | 3 | ⚠️ | Erinnerungen über ICS-Kalender statt lokaler Push |
| 05 | Versicherungen | contracts.insurance | Finanzen | 3 | ✅ | erweitert Vertrag |
| 06 | Bestellungen & Retouren | org.orders | Organisation | 4 | ✅ | Sendungsverfolgung später, extern nur nach Freigabe |
| 07 | Wunschliste | org.wishlist | Organisation | 4 | ⚠️ | Preisüberwachung braucht Hintergrund/Server → manuell oder später |
| 08 | Kalender | org.calendar | Organisation | 4 | ⚠️ | Apple-Kalender nur per ICS-Export/Abo, kein Lesezugriff |
| 09 | Aufgaben | org.tasks | Organisation | 4 | ⚠️ | Erinnerungen wie 04 |
| 10 | Einzugsplanung | home.movein | Zuhause | 5 | ✅ | keine Wohnungssuche |
| 11 | Wohnungsinventar | home.inventory | Zuhause | 5 | ✅ | nutzt Kern-Entität `item` |
| 12 | Garantieverwaltung | home.warranty | Zuhause | 5 | ✅ | Garantie und Gewährleistung getrennt |
| 13 | Bedienungsanleitungen | home.manuals | Zuhause | 5 | ✅ | PDF-Anzeige im Browser |
| 14 | Reinigung & Haushalt | household.cleaning | Haushalt | 6 | ✅ | |
| 15 | Wäschemanagement | household.laundry | Haushalt | 6 | ✅ | keine MyWardrobe-Anbindung |
| 16 | Lebensmittel & Vorräte | household.pantry | Haushalt | 6 | ⚠️ | Barcode per JS-Bibliothek; MHD ≠ Verbrauchsdatum |
| 17 | Einkaufsliste | household.shopping | Haushalt | 6 | ✅ | |
| 18 | Kochbuch & Essensplanung | household.recipes | Haushalt | 6 | ✅ | |
| 19 | Abfallkalender | org.waste | Organisation | 4 | ✅ | ICS-Import der Kommune prüfen |
| 20 | Strom & Energie | energy.power | Zuhause | 7 | ✅ | Herkunft der Werte Pflicht |
| 21 | Heizung & Raumklima | energy.climate | Zuhause | 7 | ✅ | keine abgeleiteten „Messwerte“ |
| 22 | Wasserverbrauch | energy.water | Zuhause | 7 | ✅ | |
| 23 | Smart Home | smarthome.devices | Zuhause | 8 | ⚠️ | HA per HTTPS + CORS; Fernzugriff per VPN |
| 24 | Automatisierungen | smarthome.automations | Zuhause | 8 | ⚠️ | Ausführung im Hintergrund nur in HA; NFC/Standort über Kurzbefehle |
| 25 | Wartung & Reparaturen | home.maintenance | Zuhause | 5 | ✅ | |
| 26 | Mietwohnungsverwaltung | home.lease | Zuhause | 5 | ✅ | |
| 27 | Dokumentenverwaltung | core.documents | Organisation | 1/3 | ⚠️ | Scanner/OCR per JS (langsamer als VisionKit); kein Teilen-Ziel |
| 28 | Notfallzentrale | home.emergency | Zuhause | 5 | ✅ | offline verfügbar |
| 29 | Intelligenter Assistent | core.assistant | Übersicht | 1 (Engine) / 9 | ✅ | regelbasiert, KI optional |
| 30 | iPhone-Integration | platform.ios | Einstellungen | 10 | ❌/⚠️ | Widgets, Siri, NFC, Geofencing nur nativ; Kurzbefehle-Umwege in PWA |
| 31 | Einstellungen & Sicherheit | core.settings | Profil-Symbol | 1 | ✅ | |

## Modul 30 im Detail (Prüfung je Funktion)
| Funktion | PWA (B) | Hybrid/Nativ (C/A) |
|---|---|---|
| Widgets | ❌ | ✅ WidgetKit (Swift-Erweiterung) |
| Siri | ❌ (nur „Kurzbefehl ausführen“ per Sprache) | ✅ App Intents |
| Apple-Kurzbefehle | ⚠️ URL öffnen mit Parametern | ✅ App Intents |
| Sprachsteuerung / sprachbasierte Schnellerfassung | ⚠️ iOS-Diktat in Textfeldern; Kurzbefehl „Text diktieren“ → URL | ✅ |
| Teilen-Menü | ⚠️ nur Teilen *aus* der App; Empfangen ❌ | ✅ Share Extension |
| Benachrichtigungen | ⚠️ Web Push mit Server; ICS-Alarme | ✅ lokal |
| NFC | ⚠️ über Kurzbefehle-NFC-Automation | ✅ Core NFC (bezahltes Konto) |
| Standortfunktionen | ⚠️ Vordergrund-Standort; Ankommen/Verlassen über Kurzbefehle | ✅ Geofencing |
| Kamera | ✅ | ✅ |
| Dokumentenerfassung | ⚠️ ohne native Kantenerkennung | ✅ VisionKit |
