# Entwicklungsplan

Stand: 08.12.2026 · Status: **[EMPFEHLUNG]** · Jede Phase startet erst nach Freigabe.

Aufwand: in **Arbeitssitzungen** (eine Sitzung ≈ ein halber Tag KI-gestützte Entwicklung) plus **Ihre Testzeit** auf dem iPhone. Schätzungen sind grob (±50 %) [ANNAHME]. Kosten beziehen sich auf Variante B (PWA); bei Variante C kommen 99 €/Jahr hinzu.

## Übersicht und Abhängigkeiten

| Phase | Inhalt | Hängt ab von | Sitzungen | Testzeit | Kosten |
|---|---|---|---:|---:|---:|
| 0 | Planung und Architektur | – | erledigt | 1–2 h Lesen | 0 € |
| 1 | Grundgerüst und Sicherheit | Freigabe Technologie | 10–14 | 3–4 h | 0 € |
| 2 | Haushaltsbuch, Finanzplanung | 1 | 12–18 | 4–6 h | 0 € |
| 3 | Verträge, Versicherungen, Dokumente | 1 (Dokumente), 2 | 10–14 | 3–4 h | 0 € |
| 4 | Persönliche Organisation (Kalender, Aufgaben, Bestellungen, Wunschliste, Abfall) | 1, 2, 3 | 10–14 | 3–4 h | 0 € |
| 5 | Wohnungsverwaltung (Mietwohnung, Einzug, Inventar, Garantie, Anleitungen, Wartung, Notfall) | 3, 4 | 12–16 | 3–5 h | 0 € |
| 6 | Haushaltsmanagement (Vorräte, Einkauf, Kochbuch, Reinigung, Wäsche) | 2, 4, 5 | 12–16 | 3–5 h | 0 € |
| 7 | Energie und Raumklima | 2, 5, Simulator | 8–12 | 2–3 h | 0 € |
| 8 | Smart Home und Automatisierungen | 5, 7 | 12–18 | 3–5 h + Hardware | 0 € Software; Hardware optional |
| 9 | Intelligenter Assistent | alle aktiven | 8–12 | 2–3 h | 0 € (KI optional) |
| 10 | Erweiterte iPhone-Integration | Entscheidung PWA/C | 6–14 | 2–4 h | 0 € (PWA) / 99 €/Jahr (C) |

### Früher zu berücksichtigende Grundlagen (Vorzieh-Analyse)
Diese Grundlagen werden **bereits in Phase 1** angelegt, weil spätere Nachrüstung teuer wäre:
- Kern-Entitäten `item`, `document`, `link`, `event`, `task`, `deadline`, `notice`, `residence`, `room`, `contact` (genutzt ab Phase 2–5).
- Geld-, Mengen- und Datums-Wertobjekte (Phase 2, 6, 7).
- Regel-Engine-Grundgerüst (Buchungsregeln Phase 2, Hinweise, Automatisierungen).
- Hinweis-Engine und Benachrichtigungs-Port inkl. ICS-Export (Fristen ab Phase 3).
- Datenräume Produktiv/Simulation (Simulator erst Phase 7, Trennung von Anfang an).
- Modul-Manifest, Modulaktivierung, Dashboard-Kachel-API, globale Suche, Papierkorb, Änderungshistorie, Migrationen, Backup.
- Dokumentspeicher mit Verschlüsselung (Belege in Phase 2).

---

## Phase 1 – Grundgerüst und Sicherheit

| AP | Ziel | Umfang | Tests / Abnahme | Risiken | Aufwand |
|---|---|---|---|---|---|
| 1.1 Projekt-Setup | reproduzierbare Umgebung | Git lokal, Node LTS, Vite/React/TS, Lint, Format, Vitest, Playwright-WebKit, gitleaks, CI-Vorlage (ohne Push) | `npm test` grün; Build reproduzierbar | Firmengerät-Richtlinien (R-01) | 1 |
| 1.2 Technik-Spikes | offene Technikfragen klären | SQLite-WASM+OPFS auf iPhone, DB-Verschlüsselung (E-05), WebAuthn-PRF auf iPhone, Argon2-Dauer, persist() | Messprotokoll im Entscheidungsprotokoll | PRF nicht verfügbar → Fallback | 2 |
| 1.3 App-Shell | Navigation, Dark-Theme, Tabs, Dashboard-Raster | Design-Tokens, Komponentenbibliothek, Barrierefreiheit | Playwright-Screens, axe ohne Fehler | – | 2 |
| 1.4 Datenhaltung | Kern-DB | Migrationen, Repositories, Kern-Entitäten, Papierkorb, Änderungshistorie, Datenräume | Integrations- und Migrationstests | OPFS-Eigenheiten in Safari | 2 |
| 1.5 Sicherheit | Sperre und Verschlüsselung | Passphrase, Wiederherstellungsschlüssel, Passkey/Face ID, Auto-Sperre, Schlüsselhierarchie | Krypto-Testvektoren, manuelle iPhone-Tests | Nutzer verliert Passphrase | 2 |
| 1.6 Backup v1 | Datenverlust verhindern | Export/Import `.myhome-backup`, Prüfung, Versionen; Cloud-Ziel nach E-06 | Roundtrip-Test, Manipulationstest | OAuth-Einrichtung | 2 |
| 1.7 Modul-System | Erweiterbarkeit | Manifest, Aktivierung, Kachel-API, Suche, Hinweis-Engine, Schnellerfassung-Gerüst, Fehlerprotokoll, Einstellungen | Architekturtest | – | 1–2 |
| 1.8 Hosting & Installation | App auf iPhone | Deploy nach Freigabe (E-04), Installationsanleitung, Update-Flow | Installation und Offline-Start auf iPhone | Domainwahl bindet Daten an Origin | 1 |

**Abnahme Phase 1:** App startet offline auf dem iPhone, Face-ID-Entsperrung funktioniert, Daten verschlüsselt, Backup erstellt und auf einem zweiten Browserprofil wiederhergestellt, Module ein-/ausschaltbar, Dashboard konfigurierbar (mit Platzhalterkacheln).

## Phase 2 – Haushaltsbuch und Finanzplanung
| AP | Umfang | Abnahme |
|---|---|---|
| 2.1 Konten & Buchungen | Konten, Bargeld, manuelle Buchung, geplant/tatsächlich, Umbuchungen, Belege | exakte Salden, Umbuchungen neutral |
| 2.2 Kategorien & Regeln | Kategoriebaum, Regeln (Gegenpartei/Text/Betrag), automatische Kategorisierung mit Erklärung | Regeltests |
| 2.3 Import | CSV mit Bank-Profilen (Mapping-Assistent), Prüfung CAMT.053/MT940 [Formate prüfen], Duplikaterkennung, Import-Vorschau | Doppelter Import erzeugt keine Dubletten |
| 2.4 Wiederkehrend | Wiederholungen, Abgleich mit tatsächlichen Buchungen | – |
| 2.5 Auswertungen & Export | Monat/Jahr, Filter, Suche, CSV/PDF-Export | Summen stimmen mit Testdaten |
| 2.6 Finanzplanung | Budgets, Warnungen, Fixkosten, Sparziele, Rücklagentöpfe, Vermögen/Depot manuell, Raten, Forderungen/Auslagen, steuerrelevant, Liquiditätsprognose, Anschaffungs- und Wohnkostensimulation, Jahresbericht | Prognose als Prognose gekennzeichnet |
Risiken: Bank-CSV-Formate uneinheitlich; Umfang von 03 groß → ggf. Aufteilung 2a/2b.

## Phase 3 – Verträge, Versicherungen, Dokumente
Dokumentenverwaltung (Scanner über Kamera, Kantenerkennung/OCR-Spike, Kategorien, Volltext, Export), Verträge mit nachvollziehbarer Kündigungsfrist-Berechnung + manueller Korrektur, Kündigungsschreiben-Vorlage, Kostenhistorie, Versicherungen mit Schadensfällen, Fristerinnerungen über ICS-Kalender-Abo/Export. Abnahme: Fristberechnung für 10 Referenzfälle korrekt; Dokument einmal gespeichert, mehrfach verknüpft. Risiko: OCR in PWA langsam/ungenau.

## Phase 4 – Persönliche Organisation
Kalender (Tag/Woche/Monat, abgeleitete Einträge), Aufgaben (wiederkehrend, Checklisten, Historie), Bestellungen/Retouren, Wunschliste/Anschaffungsplanung, Abfallkalender (manuell, ICS-Import prüfen). Optional Apple-Kalender: ICS-Abo-Datei/Export (Kalender-Lesezugriff ist in PWA nicht möglich). **Entscheidungspunkt PWA vs. Wechsel zu C** nach Praxiserfahrung mit Erinnerungen.

## Phase 5 – Wohnungsverwaltung
Mietwohnung, Einzugsplanung (Checklisten, Übergabeprotokoll, Zählerstände, Schäden, Fotos, Kosten), Inventar, Garantie/Gewährleistung getrennt, Anleitungen, Wartung, Notfallzentrale (offline). Abnahme: Waschmaschinen-Durchlauf (ARCHITEKTUR.md §5) vollständig ohne Doppelerfassung.

## Phase 6 – Haushaltsmanagement
Vorräte (MHD/Verbrauchsdatum, Barcode per Kamera, Mindestbestände), Einkaufsliste (automatische Vorschläge, Preise, → Buchung), Kochbuch (Portionen, Wochenplan, Vorratsabgleich, Kosten/Mahlzeit, Resteverwertung), Reinigung, Wäsche. Risiko: Produktdaten zu Barcodes (Open Food Facts nur nach Freigabe, da externer Dienst).

## Phase 7 – Energie und Raumklima
Zähler/Zählerstände, Tarife, Kosten, Prognosen, Auffälligkeiten (Strom, Wasser, Heizung), Raumklima, Lüftungsempfehlungen, Heizpläne; **Simulator** mit Szenarien. Abnahme: keine Prognose als Messwert gespeichert.

## Phase 8 – Smart Home und Automatisierungen
Gerätemodell, HA-Adapter (gegen HA-Testinstanz, z. B. in Docker auf dem Laptop, sofern erlaubt), Raumzuordnung, Steuerung mit Sicherheitsklassen, Szenen, Automatisierungen mit Konfliktprüfung und Historie, Fernzugriffskonzept. Reale Geräte nur nach F-HW-Freigaben.

## Phase 9 – Intelligenter Assistent
Regelkatalog (Budget, Fristen, auffällige Ausgaben, Verbrauch, Einsparpotenziale, Wartung, Lebensmittel, Raumklima, modulübergreifend), jede Empfehlung mit „Warum?“. Optionale KI-Schnittstelle (eigener API-Schlüssel, Zustimmung pro Kategorie, Vorschau).

## Phase 10 – Erweiterte iPhone-Integration
PWA: Kurzbefehle-Vorlagen (URL-Schema für Schnellerfassung, NFC- und Standort-Automationen über Kurzbefehle), Web Push (optional, nach Freigabe), Badges. Variante C: Widgets, App Intents/Siri, Core NFC, Geofencing, lokale Benachrichtigungen, Teilen-Erweiterung.

## Phase 11 – Vervollständigung und Systemintegration (freigegeben 10.12.2026)
11.1 automatische Sicherungen · 11.2 Erinnerungszentrale · 11.3 Kurzbefehle · 11.4 Sprache · 11.5 Widgets · 11.6 NFC · 11.7 Anwesenheit · 11.8 Smart-Home-Modell · 11.9 Fernzugriff (App-Seite) · 11.10 Assistent · 11.11 Gesamtprüfung mit Soll-Ist-Matrix. Umgesetzt in 0.49.0 und 0.50.0; Ergebnis `docs/ABSCHLUSSBERICHT-PHASE11.md`. Nicht Teil: native App, Push-Server, reale Geräte/VPN (eigene Freigaben).

## Querschnitt in jeder Phase
Tests, Dokumentation, CHANGELOG, Projektstatus, Backup-Kompatibilität, Barrierefreiheit, Performance-Messung, Sicherheitsreview der Änderungen.
