# Abschlussbericht MyHome (Phasen 0 bis 10)

Stand: 10.12.2026 · Version 0.46.0 · https://mauricewa97.github.io/myhome/

## 1. Ergebnis
MyHome ist eine installierbare iPhone-Web-App (PWA) für eine Person, vollständig lokal und verschlüsselt, ohne laufende Kosten. Alle elf Phasen des Entwicklungsplans sind umgesetzt; alle Phasen sind abgenommen (Phase 10 am 10.12.2026). Es folgt die Praxisphase.

| Bereich | Umfang |
|---|---|
| Finanzen | Haushaltsbuch mit CSV-Import, Regeln, Serien, Berichten; Budgets, Sparziele, Rücklagen, Vermögen, Liquidität, Raten, Forderungen, Simulationen, Jahresbericht |
| Verträge & Dokumente | Verträge mit Kündigungsfristen, Versicherungen mit Schadensfällen, verschlüsselte Dokumentenablage mit Texterkennung, Kalenderdatei für Fristen |
| Organisation | Aufgaben (wiederkehrend, Checklisten), Kalender, Bestellungen/Rücksendungen, Wunschliste, Abfallkalender |
| Wohnung | Inventar, Garantie/Gewährleistung, Anleitungen, Wartung, Mietverhältnis (Kündigung, Nebenkosten, Mängel), Einzug, Notfallzentrale |
| Haushalt | Vorräte (MHD/Verbrauchsdatum), Barcode-Scan, Einkaufsliste, Kochbuch mit Wochenplan, Putz- und Wäscheplan |
| Energie | Zähler, Tarife, Kosten, Prognose, Auffälligkeiten, Raumklima mit Lüftungs- und Schimmelhinweisen, Simulator |
| Smart Home | Gerätemodell mit Sicherheitsklassen, simulierte Geräte, Home-Assistant-Anbindung (gegen Gegenstelle getestet), Szenen und Automatisierungen, Gerätewerte → Zähler/Raumklima |
| Assistent | 54 Regeln mit „Warum?“, Datenpunkten und nächstem Schritt, einstellbare Schwellen, Wochenrückblick; ohne KI |
| iPhone | Schnellerfassung mit Schnellvorlagen, Links (in Safari, siehe 3.), Kennzeichen am App-Symbol |

Qualität: 300 Einheits-/Integrationstests, 39 End-to-End-Abläufe, automatischer Test vor jedem Deploy. Sicherheits- und Leistungsprüfung: `docs/GESAMTPRUEFUNG-PHASE10.md`.

## 2. Kosten
0 € laufend (GitHub Pages, keine Dienste). Keine kostenpflichtigen Dienste gebucht.

## 3. Bekannte Grenzen
- **Kurzbefehle/Links:** Auf Ihrem iPhone öffnet iOS Links aus Kurzbefehlen in Safari, nicht in der installierten App (Test 10.12.2026). Ersatz: Schnellvorlagen im +-Menü. Siri, NFC und Standort-Automationen sind als PWA damit nicht sinnvoll möglich; das ginge nur mit einer nativen App (Variante C, 99 €/Jahr, Mac nötig).
- **Mitteilungen im Hintergrund:** keine (E-12 offen, Empfehlung: Kalenderdatei + Kennzeichen).
- **Echte Smart-Home-Geräte:** gesperrt bis zu Ihrer Freigabe F-HW-1 bis 3 und vorhandener Hardware.
- **iPhone-Prüfung:** Kamera, OCR, PDF, Barcode, Druck, Bank-CSV, Kennzeichen, Schnellvorlagen, Kalenderdatei, Backup und Face ID am 10.12.2026 bestätigt (`docs/PRUEFLISTE-IPHONE.md`).
- **Arbeitsort:** Projektordner im Firmen-OneDrive (bewusst akzeptiert, nur synthetische Daten).

## 4. Offene Entscheidungen
| Nr. | Thema | Empfehlung |
|---|---|---|
| E-06 | Backup-Ziel in der Cloud | entschieden 10.12.2026: manuell in iCloud Drive + Erinnerung |
| E-10 | Fernzugriff Home Assistant | Tailscale Serve, sobald Hardware da ist |
| E-12 | Web-Push | vorerst nicht |
| F-HW-1–3 | Echte Geräte, CSP-Öffnung, Token-Ablage | mit Hardware entscheiden |

## 5. Empfohlene nächste Schritte
1. Einige Wochen im Alltag nutzen, echte Daten nur auf dem iPhone, regelmäßig verschlüsseltes Backup.
2. Auffälligkeiten aus dem Alltag melden.
3. Mit Home-Assistant-Hardware: F-HW-1 und E-10 entscheiden.
4. Nach der Praxisphase neu bewerten, ob eine native App (Widgets, Siri, Mitteilungen) den Aufwand lohnt.
