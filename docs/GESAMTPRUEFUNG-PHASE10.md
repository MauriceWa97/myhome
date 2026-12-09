# Gesamtprüfung (Arbeitspaket 10.5)

Stand: 09.12.2026, Version 0.45.0 · Geprüft in der Cloud-Testumgebung (Chrome, iPhone-Viewport). Ergebnisse auf dem echten iPhone sind gesondert gekennzeichnet.

## 1. Regression
- 298 Einheits-/Integrationstests und 39 End-to-End-Abläufe grün (alle Module, Verschlüsselung, Backup/Wiederherstellung, Migrationen, Altbestand 0.1 → aktuell, Simulationsraum, Assistent, Schnellerfassung per Link). [BESTÄTIGT]
- Bekannt: unter Last scheitert gelegentlich ein anderer Ablauf einmal und läuft beim zweiten Versuch durch (`retries: 1`, TESTKONZEPT §6). Kein reproduzierbarer Fehler.

## 2. Leistung
| Messung | Wert |
|---|---|
| Start bis Einrichtungs-/Sperrbildschirm, Chrome mit 4-fach gedrosselter CPU | 0,4–0,5 s |
| Haupt-JavaScript | 1,25 MB (330 KB gzip) |
| Größte Zusatzdateien, nur bei Bedarf geladen | SQLite-WASM 0,9 MB, Barcode-WASM 0,9 MB, Texterkennung (OCR) nur beim ersten Scan |
| Gesamte Auslieferung inkl. OCR-Sprachdaten | 18 MB, offline im Cache |
- [UNVERIFIZIERT] Startzeit auf dem iPhone mit vielen Daten; Diagnose-Seite zeigt Speicherbelegung.
- [EMPFEHLUNG] Später: Bildschirme der Module einzeln nachladen (Code-Splitting), um den Haupt-Download zu halbieren. Kein Handlungsbedarf, solange der Start unter 1 s bleibt.

## 3. Sicherheitsreview
| Bereich | Ergebnis |
|---|---|
| CSP | `default-src 'self'`, `connect-src 'self'`, keine Fremdskripte, kein `unsafe-eval` (nur `wasm-unsafe-eval` für SQLite/zxing/OCR), `object-src 'none'`, `form-action 'none'`. Keine Verbindung nach außen. [BESTÄTIGT] |
| Quelltext | kein `innerHTML`, kein `eval`, keine fest eingetragenen Fremdadressen (nur Beispiel-Adresse im HA-Formular). [BESTÄTIGT] |
| Geheimnisse/echte Daten im Repository | Suche nach Token-, Schlüssel- und Backup-Mustern: nichts gefunden. Testdaten synthetisch. [BESTÄTIGT] |
| Abhängigkeiten | `npm audit` für ausgelieferte Pakete: 0 Schwachstellen. 4 „moderate“ nur in Build-Werkzeugen (glob/minimatch über vite-plugin-pwa → workbox-build), nicht in der App enthalten; beobachten, beheben mit dem nächsten Plugin-Update. |
| Verschlüsselung | Datenbank AES-GCM, Schlüssel per Argon2id/Passkey-PRF; Dokumente mit eigenem Schlüssel je Datei; Backups verschlüsselt (unverändert seit Phase 2/3, Tests grün). |
| Links (10.1) | Werte streng geprüft, Anker sofort aus der Adresse entfernt, Speichern erst nach Entsperren und Bestätigung. |
| Kennzeichen (10.3) | Standard aus; Zahl ist auf dem Sperrbildschirm sichtbar, darauf wird beim Einschalten hingewiesen. |
| Smart Home | Sicherheitsklasse „hoch“ nur mit Face ID/Passphrase, nie durch Automatisierungen; **neu in 0.45.0:** fehlgeschlagene Bestätigungen werden im Fehlerprotokoll vermerkt (ohne Eingabe). Echte Geräte weiter gesperrt bis F-HW-1. |
| Simulation | Test stellt sicher, dass der persönliche Datenraum nie `is_simulated = 1` enthält. |

## 4. Offene Punkte nach Phase 10
- Auf dem iPhone ungeprüft: Link-Test aus Kurzbefehlen, Kennzeichen, Kamera/Barcode, PDF-Druck, OCR-Dauer, echte Bank-CSV.
- Offene Entscheidungen: E-06 Backup-Ziel in der Cloud, E-10 Fernzugriff (mit Hardware), E-12 Web-Push, F-HW-1 bis 3 (echte Geräte), CSP-Öffnung und Token-Ablage für Home Assistant.
- Rahmenrisiko: Projektordner liegt im Firmen-OneDrive (E-01, bewusst akzeptiert; nur synthetische Daten).
