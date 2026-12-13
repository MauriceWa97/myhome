# Projektstatus

Letzte Aktualisierung: 10.12.2026

| Phase | Status |
|---|---|
| 0 Planung und Architektur | abgeschlossen |
| 1 Grundgerüst und Sicherheit | **abgenommen am 08.12.2026** |
| 2 Haushaltsbuch und Finanzplanung | **abgenommen am 09.12.2026** |
| 3 Verträge, Versicherungen, Dokumente | **abgenommen am 09.12.2026** |
| 4 Persönliche Organisation | **abgenommen am 09.12.2026** |
| 5 Wohnungsverwaltung | **abgenommen am 09.12.2026** |
| 6 Haushaltsmanagement | **abgenommen am 09.12.2026** |
| 7 Energie und Raumklima | **abgenommen am 09.12.2026** |
| 8 Smart Home und Automatisierungen | **abgenommen am 09.12.2026** |
| 9 Intelligenter Assistent | **abgenommen 09.12.2026** (0.42.0; E-16: vorerst keine KI) |
| 10 Erweiterte iPhone-Integration | **abgenommen am 10.12.2026** (0.46.0; Abschlussbericht `docs/ABSCHLUSSBERICHT.md`). Projekt in der Praxisphase. iPhone-Prüfliste (12 Punkte) am 10.12.2026 bestanden. |
| 11 Vervollständigung und Systemintegration | **umgesetzt 10.12.2026** (0.50.0), Abnahme und iPhone-Prüfung ausstehend |

## Entscheidungen
- E-01 Arbeitsort: Ordner `Desktop\Neu97` (bestätigt 08.12.2026, nur synthetische Testdaten).
- E-02 Technologie: PWA, später nativ erweiterbar (bestätigt 08.12.2026).
- Phase 1 freigegeben am 08.12.2026.
- E-04 Hosting: GitHub Pages, öffentliches Repo (bestätigt 08.12.2026). Der Deploy-Workflow liegt nur im GitHub-Repository (`.github/workflows/deploy.yml`), nicht im lokalen Ordner.

## Ergebnis Phase 1 (Stand 08.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 1.1 | Vite 8, React 19, TypeScript 7 (strict), Vitest, Playwright, PWA-Plugin | fertig |
| 1.2 | Technik-Diagnose-Seite | fertig; **iPhone-Lauf 08.12.2026 bestanden** (iOS 27.2: OPFS, persist gewährt, Argon2 252 ms, Face ID mit PRF ok; WebCrypto-Testfehler in 0.1.1 behoben) |
| 1.3 | App-Shell: Dark Mode, 5 Tabs, Dashboard mit Kacheln (Reihenfolge, Größe, Ausblenden), Suche, Schnellerfassung | fertig |
| 1.4 | SQLite-WASM im Worker (opfs-sahpool), Migrationen mit Sicherungskopie, Kern-Entitäten, Papierkorb (30 Tage), Änderungshistorie, Datenräume Produktiv/Simulation | fertig |
| 1.5 | Passphrase (Argon2id 64 MiB), Wiederherstellungsschlüssel, Face ID per Passkey-PRF, Auto-Sperre, Sichtschutz, Verzögerung bei Fehlversuchen | fertig, Face ID auf dem iPhone bestätigt |
| 1.6 | Backup v1: verschlüsselt, blockweise authentifiziert, prüfen, wiederherstellen (mit Sicherung des alten Stands), Verlauf | fertig; automatisches Cloud-Ziel offen (E-06) |
| 1.7 | Modul-System (31 Module registriert, aktivierbar, Abhängigkeiten), Hinweis-Engine mit „Warum?“, Fehlerprotokoll, Einstellungen | fertig |
| 1.8 | Hosting: GitHub Pages, https://mauricewa97.github.io/myhome/ (Deploy bei jedem Push auf `main`, vorher Tests und Build) | fertig; Installation auf dem iPhone ausstehend |

## Phase 2 (Stand 08.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 2.0 | Vollverschlüsselung der Datenbank (E-05), Schlüsselbund-Datei, verschlüsselte Sicherungskopien, automatische Übernahme aus 0.1, Schlüsselumstellung bei Wiederherstellung | fertig (0.2.0); iPhone-Diagnose ausstehend |
| 2.1 | Konten (Anfangssaldo, Archiv), Buchungen (Ausgabe/Einnahme, geplant/gebucht, steuerlich relevant), Umbuchungen zwischen eigenen Konten, Monatssummen, Kachel „Konten“, Ausgabe per Schnellerfassung | fertig (0.3.0); **Belege** folgen mit der verschlüsselten Dokumentenablage |
| 2.2 | Kategorien (Standardsatz, eigene, steuerlich relevant), Buchungsregeln (Feld, Bedingung, Richtung, Priorität) mit Begründung „Warum?“, Regel lernen beim Erfassen, Regeln nachträglich anwenden (manuelle Zuordnung bleibt), Ausgaben nach Kategorie | fertig (0.4.0) |
| 2.3 | CSV-Import: Zeichensatz (UTF-8/Windows-1252), Trennzeichen, Vorspann, Spaltenerkennung, Bankprofile (Sparkasse CSV-CAMT V2, ING, DKB, Volksbank, comdirect – [UNVERIFIZIERT], mit synthetischen Beispieldateien getestet), manuelle Spaltenzuordnung, Vorschau, Dubletten (Fingerabdruck) und mögliche Dubletten (manuell erfasst), vorgemerkte Umsätze, automatische Kategorisierung, Import rückgängig | fertig (0.5.0); CAMT.053/MT940 [OFFEN], nur falls die eigene Bank kein CSV anbietet |
| 2.4 | Wiederkehrende Buchungen (wöchentlich bis jährlich, Monatsende-Regel, Ende), wiederkehrende Umbuchungen (Sparpläne), geplante Termine ca. 2 Monate im Voraus, „automatisch buchen“, Fixkosten pro Monat, Hinweis bei fälligen geplanten Buchungen, CSV-Import ersetzt passende geplante Buchungen | fertig (0.6.0) |
| 2.5 | Berichte (Monat/Jahr, Vergleich Vormonat/Vorjahr, Sparquote, Kategorien mit Anteil, Monatsverlauf, steuerlich relevante Summen), Drill-down in die Buchungsliste, „Alle Buchungen & Suche“ (Freitext, Konto, Kategorie inkl. „ohne“, Art, Status, Zeitraum, Betragsspanne, steuerlich relevant), CSV-Export (Excel/Numbers, Schutz vor Formel-Injektion), Druck/PDF über die Druckansicht, globale Suche öffnet Buchungen im Haushaltsbuch, Betragseingabe „2.000“ = 2.000 € | fertig (0.7.0); PDF auf dem iPhone über Druckansicht [UNVERIFIZIERT] |
| 2.6a | Budgets je Ausgabenkategorie und Gesamtbudget mit Warnschwelle und Hinweisen, Prognose inkl. geplanter Ausgaben, Sparziele und Rücklagentöpfe (Zielbetrag, Termin, Monatsrate, nötige Rate, Einzahlung/Entnahme, Konto-Zuordnung mit Deckungsprüfung), Kachel „Budgets & Sparziele“ | fertig (0.8.0) |
| 2.6b | Vermögen: Vermögenswerte und Schulden mit manuellen Wertständen, Nettovermögen heute und Verlauf 12 Monate; Liquiditätsprognose 30 Tage bis 12 Monate aus geplanten und wiederkehrenden Buchungen, tiefster Stand, Monatsenden, Hinweis bei Minus in 60 Tagen | fertig (0.9.0) |
| 2.6c | Ratenpläne (optional im Haushaltsbuch eingeplant, Restschuld im Vermögen), Forderungen/Auslagen und private Schulden mit Teilzahlungen und Hinweis bei Fälligkeit, Simulation Anschaffung (Sparzeit, Finanzierung mit Annuität) und Wohnkosten (Anteil am Einkommen, Einmalkosten, Kautionsgrenze), Jahresbericht (druckbar) | fertig (0.10.0) |

## Phase 3 (Stand 09.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 3.1 | Verträge & Abos: Kündigungsfrist mit Herleitung und manueller Korrektur, Kostenhistorie, Kopplung ans Haushaltsbuch, Kündigungsschreiben, Hinweise | fertig (0.11.0) |
| 3.2 | Verschlüsselte Dokumentablage (Foto/PDF, Kamera, Kategorien, einmal speichern, mehrfach verknüpfen), Belege an Buchungen und Verträgen | fertig (0.12.0) |
| 3.3 | Versicherungen (erweitern Verträge) und Schadensfälle | fertig (0.13.0) |
| 3.4 | Fristen als Kalenderdatei (ICS), OCR-Spike mit Entscheidungsvorlage | ICS fertig (0.14.0); Texterkennung mit Tesseract.js freigegeben und fertig (0.15.0) |

## Phase 8 (Stand 09.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 8.1 | Gerätemodell mit Fähigkeiten und Sicherheitsklassen, Raumzuordnung, simulierte Geräte (nur Simulationsraum) mit Live-Zeitraffer, Steuerung mit Bestätigung, Zustandsverlauf | fertig in 0.36.0 (Modul `smarthome.devices`, ADR-035) |
| 8.2 | Home-Assistant-Adapter (WebSocket, Wiederverbindung, Entitäten → Fähigkeiten), getestet gegen eine nachgebaute HA-Gegenstelle; echte Verbindung erst nach F-HW-1 | fertig in 0.37.0 (Adapter, nur gegen Gegenstelle getestet; echte Verbindung wartet auf F-HW-1, ADR-036) |
| 8.3 | Szenen und Automatisierungen: Auslöser, Bedingungen, Aktionen, Konfliktprüfung, Schleifenschutz, Trockenlauf, Historie | fertig in 0.38.0 (Modul `smarthome.automations`, Domain-Events, ADR-037) |
| 8.4 | Gerätemesswerte in Zähler/Raumklima (Herkunft „gerät“), Fernzugriffskonzept (E-10) | fertig in 0.39.0 (Messwert-Brücke, Zähler-Messgerät, Vorlage `ENTSCHEIDUNGSVORLAGE-FERNZUGRIFF.md`, ADR-038) |

## Phase 11 – Vervollständigung und Systemintegration (freigegeben 10.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 11.1 | Automatische verschlüsselte Sicherungen auf dem Gerät, Prüfung, Aufbewahrung, Warnungen (ADR-045) | fertig 0.49.0; iCloud-Ablage bleibt ein Tipp (technische Grenze); nicht auf dem iPhone verifiziert |
| 11.2 | Erinnerungszentrale, Kalender-Wecker (ADR-046) | fertig 0.49.0; Push bleibt E-12; nicht auf dem iPhone verifiziert |
| 11.3 | Kurzbefehle über die Zwischenablage (ADR-047) | fertig 0.49.0; „App öffnen“ für Web-Apps unverifiziert |
| 11.4 | Sprachbefehle lokal (ADR-048) | fertig 0.49.0; Siri nur über Kurzbefehl-Namen |
| 11.5 | Widget-Schnittstelle + Ersatzlösungen (ADR-051) | Ersatzlösung; echte Widgets nur nativ |
| 11.6 | NFC über Kurzbefehle-Automation (ADR-050) | Ersatzlösung; nicht auf dem iPhone verifiziert |
| 11.7 | Anwesenheit (ADR-049) | fertig 0.49.0; nicht auf dem iPhone verifiziert |
| 11.8 | Gerätemodell erweitert, Diagnose, Alarme, Geräte-Suche (ADR-052) | fertig 0.50.0; nur simuliert bzw. gegen Nachbau |
| 11.9 | Fernzugriff App-Seite (ADR-053) | vorbereitet 0.50.0; gesperrt bis F-HW-1, Tunnel E-10 offen |
| 11.10 | Assistent: Sparpotenzial, Automatisierungs-Vorschläge, Ermüdungsschutz (ADR-054) | fertig 0.50.0 |
| 11.11 | Soll-Ist-Matrix, Abschlussbericht, Dokumente | fertig (`docs/SOLL-IST-MATRIX.md`, `docs/ABSCHLUSSBERICHT-PHASE11.md`) |

## Phase 10 – Erweiterte iPhone-Integration (freigegeben 09.12.2026, Variante PWA)
| AP | Inhalt | Stand |
|---|---|---|
| 10.1 | Schnellerfassung per Link (Ausgabe, Aufgabe, Vorrat verbraucht, Zählerstand): Link öffnet MyHome mit vorausgefülltem Formular, gespeichert wird erst nach Entsperren und Bestätigung | fertig in 0.43.0 (`src/core/quickLink.ts`, Einstellungen → Kurzbefehle & Links, ADR-042); [BESTÄTIGT] iPhone-Test 10.12.2026: Links aus Kurzbefehlen öffnen Safari, nicht die App |
| 10.2 | Kurzbefehle-Vorlagen und Anleitung (Siri, NFC-Tag, Standort „Zuhause“) | geändert nach iPhone-Test (10.12.2026: Links aus Kurzbefehlen öffnen Safari): Schnellvorlagen im +-Menü, fertig in 0.46.0 (ADR-044) |
| 10.3 | App-Kennzeichen (Badge) mit Zahl offener wichtiger Hinweise, nur lokal | fertig in 0.44.0 (`src/platform/badge.ts`, Einstellung `badge.mode`, ADR-043); [UNVERIFIZIERT] Anzeige auf dem iPhone |
| 10.4 | Web-Push (E-12): Entscheidungsvorlage, nichts gebaut | Vorlage fertig: `docs/ENTSCHEIDUNGSVORLAGE-WEBPUSH.md` (Empfehlung: vorerst keine Push-Mitteilungen) |
| 10.5 | Gesamtprüfung: Regression, Leistung, Sicherheitsreview, Abschlussbericht | Prüfung fertig in 0.45.0 (`docs/GESAMTPRUEFUNG-PHASE10.md`); Abschlussbericht `docs/ABSCHLUSSBERICHT.md` |

## Phase 9 – Intelligenter Assistent (freigegeben 09.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 9.1 | Assistent-Grundlage: jede Empfehlung mit „Warum?“ (Datenpunkte, Schwelle, Quelle, nächster Schritt), Hinweis-Zentrale mit Später/Ausblenden, Regeln einzeln abschaltbar, Schwellen einstellbar | fertig in 0.40.0 (Kernmigration v4, `src/core/assistant.ts`, ADR-039) |
| 9.2 | Finanzregeln: Budget-Prognose, auffällige Ausgaben, Einsparpotenziale (Verträge, Abos, Versicherungen) | fertig in 0.41.0 (6 neue Regeln, `src/modules/finance/insights.ts`, ADR-040) |
| 9.3 | Haushalt, Wohnung, Energie und modulübergreifende Regeln (Wartung, Lebensmittel, Raumklima, Verbrauch), Wochenrückblick | fertig in 0.42.0 (5 neue Regeln, Datenpunkte für 8 bestehende, `src/core/weeklyReview.ts`, ADR-041) |
| 9.4 | Optionale KI-Schnittstelle: Entscheidungsvorlage (eigener API-Schlüssel, Zustimmung je Kategorie, Vorschau vor dem Senden); Umsetzung nur nach eigener Freigabe | Vorlage fertig: `docs/ENTSCHEIDUNGSVORLAGE-KI.md` (E-16, Empfehlung: vorerst keine KI); nichts gebaut |

## Phase 7 (Stand 09.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 7.1 | Zähler und Zählerstände (Strom, Wasser, Gas/Wärme) als Kern-Dienst: Herkunft je Wert, Zählerwechsel, Plausibilität, Verbrauch je Tag/Monat | **fertig (0.32.0)** |
| 7.2 | Tarife, Kosten, Abschlag, Jahresprognose (als Prognose gekennzeichnet), Auffälligkeiten | **fertig (0.33.0)** |
| 7.3 | Heizung & Raumklima: Temperatur/Feuchte je Raum, Lüftungsempfehlung und Schimmelrisiko, Heizpläne (ohne Gerätesteuerung) | **fertig (0.34.0)** |
| 7.4 | Simulator im Simulationsraum: Szenarien mit festem Seed, Fehlerfälle, Zeitraffer; Prüfung, dass der Produktivraum nie Simulationsdaten enthält | **fertig (0.35.0)**; Live-Zeitraffer folgt mit den simulierten Geräten in Phase 8 |

## Phase 6 (Stand 09.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 6.1 | Vorräte: Lagerorte, MHD getrennt von Verbrauchsdatum, Mindestbestände, Barcode manuell (Kamera-Scan und Produktdaten nur nach Freigabe) | **fertig (0.26.0)**; Kamera-Scan freigegeben (E-15) und fertig (0.27.0) |
| 6.2 | Einkaufsliste: manuell und Vorschläge aus Mindestbeständen, Preise, Übernahme als Buchung und in die Vorräte | **fertig (0.28.0)** |
| 6.3 | Kochbuch: Rezepte mit Portionen, Wochenplan, Vorratsabgleich, Kosten pro Mahlzeit, Resteverwertung | **fertig (0.29.0)** |
| 6.4 | Reinigung: Pläne und Routinen über Kern-Aufgaben | **fertig (0.30.0)** |
| 6.5 | Wäsche: Programme, Waschmittelvorrat, Waschgänge | **fertig (0.31.0)** |

## Phase 5 (Stand 09.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 5.1 | Inventar: Räume, Gegenstände mit Kaufdatum/-preis, Beleg, Fotos; Übernahme aus Bestellungen (Wunschliste läuft über die Bestellung) | **fertig (0.21.0)** |
| 5.2 | Garantie & Gewährleistung getrennt (Fristen mit Herleitung), Bedienungsanleitungen | **fertig (0.22.0)** |
| 5.3 | Wartung & Reparaturen: Intervalle, Historie, Kosten (Aufgaben/Haushaltsbuch über APIs), Reparaturen und Reklamationen | **fertig (0.23.0)**; Waschmaschinen-Durchlauf als End-to-End-Test |
| 5.4 | Mietwohnung: Mietvertrag, Nebenkosten, Mängel mit Fristen, Schriftverkehr | **fertig (0.24.0)** |
| 5.5 | Einzugsplanung (Checklisten, Übergabeprotokoll, Zählerstände, Schäden, Fotos) und Notfallzentrale (offline) | **fertig (0.25.0)** |


Abnahme: Waschmaschinen-Durchlauf (ARCHITEKTUR.md §5) ohne Doppelerfassung.

## Phase 4 (Stand 09.12.2026)
| AP | Inhalt | Stand |
|---|---|---|
| 4.1 | Bestellungen & Retouren: Lieferstatus, Rückgabe-/Widerrufsfrist mit Herleitung, Retoure, offene Erstattung (Abgleich mit Haushaltsbuch), Belege | **fertig (0.16.0)** |
| 4.2 | Wunschliste & Anschaffungsplanung: Priorität, Zielpreis, manuelle Preisbeobachtung, Budget, Übergang in Sparziel/Bestellung | **fertig (0.17.0)** |
| 4.3 | Aufgaben ausbauen: wiederkehrend, Checklisten, Historie, Verknüpfungen | **fertig (0.18.0)** |
| 4.4 | Kalender: Tag/Woche/Monat, eigene Termine, abgeleitete Einträge (Fristen, Zahlungen, Lieferungen), Kalender-Export | **fertig (0.19.0)** |
| 4.5 | Abfallkalender: Abfuhrtermine manuell/Regeln, ICS-Import der Kommune, Erinnerungen; danach Entscheidungsvorlage PWA vs. native App (Erinnerungen) | **fertig (0.20.0)**, Vorlage `docs/ENTSCHEIDUNGSVORLAGE-PWA-NATIV.md` |

## Tests
- Ab 0.50.3: 361 Einheits-/Integrationstests und 41 End-to-End-Abläufe grün (neu: Schließen-Knopf der Masken).
- Ab 0.50.2: 361 Einheits-/Integrationstests (neu: Lückenmessung unten) und 41 End-to-End-Abläufe grün.
- Ab 0.50.1: 359 Einheits-/Integrationstests und 41 End-to-End-Abläufe grün; Seitenprüfung bei 428 × 926 pt ohne seitliches Überlaufen.
- Ab 0.50.0: 359 Einheits-/Integrationstests (neu: Gerätemodell/Diagnose, Fernzugriffs-Verbinder gegen nachgebaute Gegenstelle, Assistent 11.10) und 41 End-to-End-Abläufe grün (Smart Home mit Wassermelder und Diagnose, Fernzugriff). Nur Chrome am Rechner.
- Ab 0.49.0: 348 Einheits-/Integrationstests (neu: automatische Sicherung, Erinnerungen, Sprache, Anwesenheit/NFC, Widget-Daten) und 41 End-to-End-Abläufe grün (neu: Erinnerungszentrale; Kurzbefehle, Sprache, NFC, Anwesenheit, Widgets). Nur Chrome am Rechner; iPhone-Prüfung offen.
- Ab 0.48.0: 300 Einheits-/Integrationstests und 39 End-to-End-Abläufe grün (Layout-Anpassung iPhone 14 Plus, Sichtprüfung bei 428 × 926 pt).
- Ab 0.47.0: 300 Einheits-/Integrationstests und 39 End-to-End-Abläufe grün (Nachladen der Modul-Bildschirme; der Wunschliste-Ablauf deckte einen Fehler beim Sprung zur Bestellung auf, behoben).
- Ab 0.46.0: 300 Einheits-/Integrationstests (zusätzlich Schnellvorlagen: Name, Werte, Anzahl, kaputte Einträge) und 39 End-to-End-Abläufe (Schnellvorlage anlegen und im +-Menü nutzen). Im vollen Lauf scheiterte „Altbestand“ zweimal unter Last, einzeln grün (bekannt).
- Ab 0.45.0: unverändert 298 Einheits-/Integrationstests und 39 End-to-End-Abläufe, vollständiger Lauf grün (Gesamtprüfung 10.5).
- Ab 0.44.0: 298 Einheits-/Integrationstests (zusätzlich Kennzeichen-Zählung) und 39 End-to-End-Abläufe (Kennzeichen-Einstellung im Link-Ablauf).
- Ab 0.43.0: 297 Einheits-/Integrationstests (zusätzlich Link-Format: Typen, Fälligkeit, Betrag/Menge, Längen- und Steuerzeichenschutz, Rundlauf Bauen/Lesen) und 39 End-to-End-Abläufe (zusätzlich Schnellerfassung per Link).
- Ab 0.42.0: 294 Einheits-/Integrationstests (zusätzlich Haushalt/Wohnung/Energie: Wert des Weggeworfenen aus Preis je Menge, Resteverwertung nur mit Vorräte-Modul, Unterversicherung ab 90 % bzw. über der Summe, Fenster offen bei heizendem Thermostat, schwache Batterie, Wochenrückblick mit Vorwochenvergleich und ohne Module) und 38 End-to-End-Abläufe (Assistent um Reiter „Woche“ erweitert).
- Ab 0.41.0: 289 Einheits-/Integrationstests (zusätzlich Finanzregeln: Median, auffällige Einzelausgabe nur mit ≥ 5 Vergleichswerten, Kategorie-Anstieg gegen drei Vormonate, Abo-Erkennung ohne Supermarkt-Fehlalarm, Budget-Hochrechnung, Preiserhöhung mit Sonderkündigungs-Hinweis, Doppelversicherung) und 38 End-to-End-Abläufe.
- Ab 0.40.0: 283 Einheits-/Integrationstests (zusätzlich Assistent: Kernmigration v3 → v4, Schwellen mit Grenzen, Datenpunkte und nächster Schritt, Regel abschalten, Später/Ausblenden/Wiederherstellen) und 38 End-to-End-Abläufe (zusätzlich Assistent). Behoben: Einkaufsliste scheiterte unter Last, weil der vorbelegte Kassenbon-Betrag in die laufende Eingabe sprang.
- Ab 0.39.0: 279 Einheits-/Integrationstests (zusätzlich Gerätewerte: Migration Geräte v1 → v2, Einheiten, HA-Energiezähler, Zählerstand einmal pro Tag mit Herkunft und Plausibilität, Raumklima höchstens alle 30 Minuten, Befehle erzeugen keine Messwerte, Produktivraum ohne simulierte Werte) und 37 End-to-End-Abläufe.
- Ab 0.38.0: 274 Einheits-/Integrationstests (zusätzlich Automatisierungen: keine Klasse „hoch“ in Regeln, auch nicht über Szenen, Szenen mit Bestätigung, Zeit- und Zustandsauslöser nur beim Übergang, Zeitfenster, Trockenlauf ohne Ausführung, Konflikt- und Schleifenwarnung, Schleifenschutz über Kettenlänge und Auslösungen pro Minute) und 37 End-to-End-Abläufe (zusätzlich Automatisierungen).
- Ab 0.37.0: 269 Einheits-/Integrationstests (zusätzlich Home Assistant gegen nachgebaute Gegenstelle: Adressprüfung nur https/wss, Entitäten → Gerätemodell, Befehle → Dienste, Anmeldung und abgelehntes Token, Wiederverbindung mit Backoff, Übernahme/Steuerung/Fehler, „hoch“ weiter nur mit Bestätigung, Token nie in der Datenbank) und 36 End-to-End-Abläufe.
- Ab 0.36.0: 263 Einheits-/Integrationstests (zusätzlich Smart Home: Geräte nur im Simulationsraum, Sicherheitsklassen, „hoch“ nur mit Bestätigung und nie durch Automatisierung, nicht erreichbare Geräte, Home Assistant gesperrt bis F-HW-1, Protokoll, Zeitraffer) und 36 End-to-End-Abläufe (zusätzlich Smart Home).
- Ab 0.35.0: 259 Einheits-/Integrationstests (zusätzlich Simulator: nur im Simulationsraum, Produktivraum über alle Tabellen ohne `is_simulated = 1`, Reproduzierbarkeit mit festem Seed, plausible Verbräuche/Prognose/Raumklima, Zählertausch, Fehlerfälle abgefangen, Leeren) und 35 End-to-End-Abläufe (zusätzlich Simulator).
- Ab 0.34.0: 255 Einheits-/Integrationstests (zusätzlich Raumklima: Taupunkt/absolute Feuchte nach Magnus, Bewertung Lüften/Schimmel/CO₂ in Winter, Sommer und ohne Außenwert, Solltemperatur nach Heizplan, Messwerte mit Herkunft und Plausibilität, ein aktiver Plan je Raum, Zeitraum-Prüfung, Hinweis Schimmelrisiko, simuliert nur im Simulationsraum) und 34 End-to-End-Abläufe (zusätzlich Raumklima).
- Ab 0.33.0: 249 Einheits-/Integrationstests (zusätzlich Tarife: Arbeitspreis-Eingabe, Kosten mit anteiligem Grundpreis und Tarifwechsel, Überschneidung, Gas in kWh, Jahresprognose mit Abschlag ohne Speicherung, Auffälligkeiten und Hinweise) und 33 End-to-End-Abläufe (Strom um Tarif und Prognose erweitert).
- Ab 0.32.0: 244 Einheits-/Integrationstests (zusätzlich Kernschema v3 mit Migrationstest, Zähler: Verbrauch verteilt und Monatswerte, Ø je Tag, Plausibilität (Rückgang, doppelt, Einbauzeit, Sprung, Zukunft, Stillstand), Zählerwechsel mit durchgehendem Verbrauch, Herkunft „simuliert“ nur im Simulationsraum, Hinweis „ablesen“) und 33 End-to-End-Abläufe (zusätzlich Strom).
- Ab 0.31.0: 238 Einheits-/Integrationstests (zusätzlich Wäsche: Programm mit Waschmittel und Weichspüler, Abbuchung beim Start mit Fehlmenge, Reichweite in Waschgängen, Status läuft → trocknet → erledigt, ohne Abbuchen, Auswertung, Standardprogramme, ohne Vorräte-Modul) und 32 End-to-End-Abläufe (zusätzlich Wäsche).
- Ab 0.30.0: 234 Einheits-/Integrationstests (zusätzlich Reinigung: Routine mit Kern-Aufgabe, Erledigen und nächster Termin, Übernahme aus „Aufgaben“, fester Rhythmus, Pausieren/Fortsetzen, Vorschläge je Raum, Putzmittel aus den Vorräten) und 31 End-to-End-Abläufe (zusätzlich Putzen).
- Ab 0.29.0: 231 Einheits-/Integrationstests (zusätzlich Kochbuch: Mengen skalieren, Verknüpfung nur bei gleicher Einheit, Vorratsabgleich, Kosten pro Portion mit fehlenden Preisen, Kochen bucht Vorrat ab, Wochenbedarf mit einmaligem Vorratsabzug, Resteverwertung) und 30 End-to-End-Abläufe (zusätzlich Kochbuch).
- Ab 0.28.0: 226 Einheits-/Integrationstests (zusätzlich Einkaufsliste: Zusammenfassen gleicher Einträge, Verknüpfung mit Vorräte-Produkten, Sortierung nach Gang, Vorschläge aus Mindestbestand, Abschluss mit Vorrat, Preisübernahme, Buchung „Lebensmittel“ und Übertrag offener Einträge, Betrieb ohne Vorräte/Haushaltsbuch) und 29 End-to-End-Abläufe (zusätzlich Einkauf vom Vorschlag bis zur Buchung).
- Ab 0.27.0: 222 Einheits-/Integrationstests (zusätzlich GS1-Prüfziffer) und 28 End-to-End-Abläufe (zusätzlich Barcode per Foto erkennen, Produkt wiederfinden, keine Anfragen außer an die eigene Adresse).
- Ab 0.26.0: 221 Einheits-/Integrationstests (zusätzlich Mengen als Dezimaltext, Bewertung MHD vs. Verbrauchsdatum inkl. geöffnet und eingefroren, Mindestbestand, Teilverbrauch, Verbrauch nach Ablaufreihenfolge, Weggeworfenes, drei Hinweise) und 27 End-to-End-Abläufe (zusätzlich Vorräte).
- Ab 0.25.0: 217 Einheits-/Integrationstests (zusätzlich Einzug: Zählerstand als Dezimaltext, Checkliste relativ zum Umzugstag mit Verschieben offener Punkte, Löschen behält Erledigtes, Übergabe mit Zählern/Schäden und Verbrauch zwischen Ein- und Auszug; Notfallzentrale: Vorschläge einmalig, Telefonnummernprüfung, Reihenfolge) und 26 End-to-End-Abläufe (zusätzlich Umzug, Übergabeprotokoll, Notfallblatt).
- Ab 0.24.0: 213 Einheits-/Integrationstests (zusätzlich Mietwohnung: Kündigungsrechner mit drittem Werktag und Jahreswechsel, Nebenkosten-Fristen und verspätete Abrechnung, Mietverlauf mit Kappungsgrenze und 15-Monats-Regel, Kaution über drei Kaltmieten, Miete im Haushaltsbuch mit Abgleich, Ausgleich der Abrechnung, Mängel und Schriftverkehr mit Kern-Fristen und Hinweisen) und 25 End-to-End-Abläufe (zusätzlich Mietwohnung).
- Ab 0.23.0: 207 Einheits-/Integrationstests (zusätzlich Wartung: Plan mit Aufgabe und Bezügen, Erledigen mit Kostenbuchung und nächstem Termin, fester Rhythmus mit Monatsende, Abhaken in „Aufgaben“ wird übernommen, Pausieren/Ändern/Löschen, verkaufter Gegenstand, Reklamation mit Hinweisen) und 24 End-to-End-Abläufe (zusätzlich Waschmaschine von der Wunschliste bis zur Wartung, Abnahmekriterium Phase 5).
- Ab 0.22.0: 202 Einheits-/Integrationstests (zusätzlich Fristen nach Monaten mit Monatsende und Schaltjahr, Gewährleistung mit Beweislastumkehr und Korrektur, Garantie mit Registrierung, Kern-Fristen folgen Umbenennen/Verkauf/Wiederherstellen/Löschen des Gegenstands, Übernahme aus Bestellung, drei Hinweise, Pflegehinweise und sichere Links) und 23 End-to-End-Abläufe (zusätzlich Garantie, Gewährleistung, Pflege).
- Ab 0.21.0: 195 Einheits-/Integrationstests (zusätzlich Inventar: Kernmigration v1→v2 ohne Datenverlust, Wohnung/Räume/Gegenstände, Summen mit Menge, Suche, Umziehen, Verkauf/Entsorgung mit Historie, Raum löschen, zweite Wohnung, Übernahme aus Bestellung mit Beleg-Verknüpfung) und 22 End-to-End-Abläufe (zusätzlich Inventar mit Übernahme aus Bestellung).
- Ab 0.20.0: 190 Einheits-/Integrationstests (zusätzlich Abfallkalender: ICS-Lesen mit Faltung/Escapes, Zuordnung, Rhythmus, Ausfall, Verschieben, Import und Re-Import, Hinweis am Vortag, Kalender, Kalenderdatei) und 21 End-to-End-Abläufe (zusätzlich Abfallkalender mit Datei-Import).
- Ab 0.19.0: 186 Einheits-/Integrationstests (zusätzlich Kalender: Wiederholungen mit Monatsende und Ende, mehrtägige Termine, Validierung, Zusammenführung aller Quellen, ohne Module, Kalenderdatei mit Uhrzeit/mehrtägig/neutral; ICS-Escaping korrigiert) und 20 End-to-End-Abläufe (zusätzlich Kalender inkl. Export).
- Ab 0.18.0: 181 Einheits-/Integrationstests (zusätzlich Aufgaben: Wiederholungsschritte mit Monatsende/Schaltjahr, verpasste Termine, ab Erledigung, Folgeaufgabe mit zurückgesetzter Checkliste und Historie, Bezüge zu Verträgen, Hinweis) und 19 End-to-End-Abläufe (zusätzlich Aufgaben).
- Ab 0.17.0: 173 Einheits-/Integrationstests (zusätzlich Wunschliste: Sortierung, Summen, sichere Links, Preisverlauf und Zielpreis, Sparziel über Planungs-API, Kauf als Bestellung mit Archivierung des Sparziels, ohne Bestellmodul, Hinweise) und 18 End-to-End-Abläufe (zusätzlich Wunschliste).
- Ab 0.16.0: 167 Einheits-/Integrationstests (zusätzlich Rückgabefrist: 14 Tage, Händlerfrist, Ladenkauf, Wochenende; Bestellung mit Zahlung, Kern-Frist mit Korrektur, Retoure mit Teilerstattungen, Zuordnung von Buchungen, Hinweise) und 17 End-to-End-Abläufe (zusätzlich Bestellungen).
- Ab 0.15.0: 157 Einheits-/Integrationstests und 16 End-to-End-Abläufe (zusätzlich Texterkennung: lokal geladen, Belegtext erkannt und durchsuchbar, keine Anfragen an fremde Server).
- Ab 0.14.0: 156 Einheits-/Integrationstests (zusätzlich Kalenderdatei: Aufbau, Erinnerungen, Escaping, Zeilenfaltung, Fristen neutral/mit Details) und 15 End-to-End-Abläufe (Dokumente-Ablauf prüft zusätzlich den Kalender-Export).
- Ab 0.13.0: 153 Einheits-/Integrationstests (zusätzlich Policen mit Vertrag, Schadensfall-Ablauf, Erstattung mit Buchung, Sonderkündigung nach §§ 92/111 VVG, Löschen, Hinweise) und 15 End-to-End-Abläufe (zusätzlich Versicherungen).
- Ab 0.12.0: 148 Einheits-/Integrationstests (zusätzlich Dokumentablage: nur verschlüsselt gespeichert, Manipulation/falscher Schlüssel, Dubletten, Verknüpfungen, Papierkorb und endgültiges Löschen, Backup-Dateien, Umschlüsseln, Suche, Simulationsraum) und 14 End-to-End-Abläufe (zusätzlich Dokumente; Wiederherstellung prüft jetzt auch ein Dokument).
- Ab 0.11.0: 140 Einheits-/Integrationstests (zusätzlich Kündigungsfristen mit 10 Referenzfällen inkl. Monatsende, Schaltjahr, Wochen/Tage, Monatsende-Regel, § 309 Nr. 9 BGB; Verträge mit Serie, Korrektur, Preisänderung, Kündigung, täglicher Lauf, Hinweise) und 13 End-to-End-Abläufe (zusätzlich Verträge).
- Ab 0.10.0: 119 Einheits-/Integrationstests (zusätzlich Annuität, Anschaffung, Wohnkosten, Ratenpläne inkl. Einplanung und Löschen, Forderungen mit Teilzahlung, Ausgangswerte, Jahresbericht) und 12 End-to-End-Abläufe.
- Ab 0.9.0: 108 Einheits-/Integrationstests (zusätzlich Kontostand zum Stichtag, Nettovermögen, Prognose ohne Doppelzählung, Hinweis) und 11 End-to-End-Abläufe (zusätzlich Vermögen und Liquidität).
- Ab 0.8.0: 104 Einheits-/Integrationstests (zusätzlich Budgetstatus in Cent, Monatsbedarf, Budgets aus Haushaltsbuch, Hinweise, Töpfe und Deckung, Simulationsraum) und 10 End-to-End-Abläufe (zusätzlich Finanzplanung).
- Ab 0.7.0: 96 Einheits-/Integrationstests (zusätzlich Filter, Monats- und Steuersummen, CSV-Export inkl. Formel-Schutz und Wiedereinlesen) und 9 End-to-End-Abläufe (zusätzlich Berichte, Filter, CSV-Download, Druckansicht).
- Ab 0.6.0: 89 Einheits-/Integrationstests (zusätzlich Serientermine inkl. Monatsende/Schaltjahr, Erzeugung, Änderung, automatisches Buchen, Abgleich mit Import, Hinweis) und 8 End-to-End-Abläufe.
- Ab 0.5.0: 81 Einheits-/Integrationstests (zusätzlich CSV: Beträge, Datumsformate, Zeichensätze, 4 Bankformate, Dubletten, Import/Rückgängig) und 7 End-to-End-Abläufe (zusätzlich CSV-Import).
- Ab 0.4.0: 69 Einheits-/Integrationstests (zusätzlich Kategorisierung, Migration finance.ledger v1→v2) und 6 End-to-End-Abläufe (zusätzlich Kategorien/Regeln).
- Ab 0.3.0: 61 Einheits-/Integrationstests (zusätzlich Haushaltsbuch: Kontostand in Cent, Soll/Ist, Umbuchungen, Papierkorb-Gruppen, Simulationstrennung) und 5 End-to-End-Abläufe (zusätzlich Haushaltsbuch). 
- Ab 0.2.0: 52 Einheits-/Integrationstests (zusätzlich verschlüsselte Datenbankdatei, Slots, Abbruch beim Schreiben, Schlüsselwechsel, Schlüsselbund-Datei) und 4 End-to-End-Abläufe (zusätzlich: keine Klartext-Datei im OPFS, Übernahme aus 0.1, Wiederherstellung auf neuer Einrichtung): alle grün.
- Stand 0.1: 39 Einheits-/Integrationstests (Geld, Migrationen, Papierkorb, Historie, Suche, Datenraum-Trennung, Krypto, Backup inkl. Manipulationserkennung, Module, Hinweise): alle grün.
- 2 End-to-End-Abläufe (Einrichtung → Aufgabe → Suche → Papierkorb → Backup → Module → Simulation → Sperre → Entsperren nach Neuladen; falsche Passphrase): grün in Chrome mit iPhone-Viewport. WebKit-Lauf konnte in der Cloud-Umgebung nicht installiert werden; unter Windows mit `npx playwright install webkit` möglich.

## Bekannte Einschränkungen / offen
- E-05 umgesetzt (0.2.0). Jeder Speichervorgang verschlüsselt die gesamte Datenbank; bei großen Datenbanken später seitenweise Verschlüsselung.
- `npm audit`: 4 Hinweise mittlerer Schwere in Build-Werkzeugen (workbox-build/minimatch), nicht im ausgelieferten App-Code.
- Schnellerfassung kennt in Phase 1 nur Aufgaben.

## Nächste Schritte
1. App auf dem iPhone aktualisieren (0.2.0), entsperren, Technik-Diagnose laufen lassen (neu: „Verschlüsselte Speicherung“).
2. Bitte einmal einen echten CSV-Export der eigenen Bank testen (bleibt auf dem iPhone). Falls die Bank nicht erkannt wird: Spalten zuordnen und Rückmeldung geben, welche Bank.
3. Bericht einmal auf dem iPhone über „Drucken oder als PDF sichern“ als PDF ablegen und Rückmeldung geben.
4. Phase 3 in Arbeitspaketen: 3.1 Verträge & Abos mit Kündigungsfristen, 3.2 verschlüsselte Dokumentablage (inkl. Belege), 3.3 Versicherungen & Schadensfälle, 3.4 Fristen als Kalenderdatei (ICS) und OCR-Spike.
