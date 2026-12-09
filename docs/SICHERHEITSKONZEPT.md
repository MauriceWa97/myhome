# Sicherheitskonzept

Stand: 08.12.2026 · Status: **[EMPFEHLUNG]** · Gilt für Variante B (PWA); Abweichungen für A/C sind markiert.

## 1. Schutzziele und Bedrohungen
| Schutzgut | Bedrohung | Wichtigste Maßnahme |
|---|---|---|
| Finanz-, Vertrags-, Wohnungsdaten | Verlust/Diebstahl des iPhones | Gerätesperre + App-Sperre + Verschlüsselung |
| | Unbefugter Blick bei entsperrtem Gerät | Auto-Sperre, Sichtschutz im App-Umschalter |
| | Datenverlust (iOS räumt Speicher, Defekt) | Verschlüsselte Backups, Integritätsprüfung |
| | Manipulierter App-Code über Hosting (Lieferkette) | Strikte CSP, keine Fremdskripte, signierte Deploys, Update-Bestätigung |
| Zugangsdaten (Home Assistant Token, Cloud-OAuth) | Abfluss | Verschlüsselt gespeichert, minimale Rechte, widerrufbar |
| Smart-Home-Geräte | Fehlsteuerung, Fremdzugriff | VPN statt offener Ports, Bestätigung kritischer Aktionen |
| Privatsphäre | Übertragung an externe Dienste/KI | Standard „aus“, Zustimmung pro Dienst, Datenminimierung |

## 2. Verschlüsselung und Schlüsselverwaltung
Etablierte Verfahren, keine eigene Kryptografie. Implementierung ausschließlich über **WebCrypto** (bzw. CryptoKit/Keychain bei A/C) und geprüfte Bibliotheken (Argon2id-WASM, z. B. `hash-wasm`; Auswahl in Phase 1).

Schlüsselhierarchie (Envelope Encryption):
```
Datenschlüssel DEK (AES-256-GCM, zufällig, einmalig erzeugt)
 ├─ umschlossen mit KEK-Passkey  (HKDF aus WebAuthn-PRF-Ausgabe, Face ID)
 ├─ umschlossen mit KEK-Passphrase (Argon2id aus Master-Passphrase)
 └─ umschlossen mit KEK-Wiederherstellung (zufälliger Wiederherstellungsschlüssel, ausgedruckt/offline)
Dateischlüssel je Dokument (AES-256-GCM) – umschlossen mit DEK
Backup-Schlüssel – abgeleitet aus DEK per HKDF (Kontext "backup-v1")
```
- Klartext-DEK liegt nur im Arbeitsspeicher, solange die App entsperrt ist; als nicht exportierbarer `CryptoKey`, wo möglich.
- Passphrase-Ableitung: Argon2id (m ≥ 64 MiB, t ≥ 3, p = 1) [Parameter auf iPhone in Phase 1 messen]; Fallback PBKDF2-SHA-256 ≥ 600.000 Iterationen.
- Jede Verschlüsselung mit zufälligem 96-Bit-Nonce; Zuordnungsdaten (Datensatz-ID, Version) als Additional Authenticated Data.
- **E-05 umgesetzt (Version 0.2.0, [BESTÄTIGT]): Vollverschlüsselung der Datenbankdatei.**
  - Die SQLite-Datenbank liegt nur im Arbeitsspeicher des Datenbank-Workers. Nach jeder Änderung wird sie exportiert, mit AES-256-GCM verschlüsselt und im privaten Dateisystem (OPFS, Ordner `myhome/`) gespeichert. Eine unverschlüsselte Datenbankdatei wird nie geschrieben.
  - Datenbankschlüssel: HKDF-SHA-256 aus dem Hauptgeheimnis, Kontext `myhome/db/v1`, nicht exportierbar. Er existiert nur, solange die App entsperrt ist; beim Sperren wird die Datenbank geschlossen.
  - Dateiformat: `MYHOMEDB` | Version | Generation (u64) | Nonce + Chiffrat. Zusatzdaten (AAD) binden Datenraum und Generation; vertauschte oder manipulierte Dateien werden abgelehnt.
  - Zwei abwechselnd beschriebene Slots je Datenraum (`produktiv.a/b.db.enc`, `simulation.a/b.db.enc`). Bricht ein Schreibvorgang ab, bleibt der vorherige Stand lesbar. Sind Dateien vorhanden, aber keine entschlüsselbar, startet die App nicht mit leerer Datenbank, sondern meldet einen Fehler (kein stiller Datenverlust).
  - Sicherungskopien (vor Migration, vor Update, vor Wiederherstellung) werden ebenso verschlüsselt (`myhome/snapshots/`).
  - Schlüsselbund (nur umschlossene Geheimnisse) liegt in `myhome/keyring.json`, zusätzlich als Kopie im lokalen Speicher der App.
  - Übernahme aus Version 0.1: Beim ersten Entsperren werden die unverschlüsselten Altdateien übernommen, verschlüsselt gespeichert und anschließend samt alter Klartext-Sicherungskopien gelöscht.
  - Wiederherstellung eines Backups einer anderen Einrichtung: Schlüsselbund und Datenbankschlüssel werden auf die des Backups umgestellt; der alte Schlüsselbund bleibt neben der Sicherungskopie erhalten, damit diese lesbar bleibt. Restrisiko: Abbruch genau zwischen Schlüsselwechsel der Datenbank und Speichern des neuen Schlüsselbunds (wenige Millisekunden) → Wiederherstellung dann erneut aus dem Backup.
  - **Dokumentablage (umgesetzt 0.12.0, [BESTÄTIGT]):** je Dokument ein zufälliger 256-Bit-Dateischlüssel (AES-256-GCM, AAD `myhome/doc/v1|<storage_key>`), umschlossen mit dem Datenschlüssel (`myhome/data/v1`, AAD `myhome/doc-key/v1|<storage_key>`) und in der verschlüsselten Datenbank gespeichert. Datei unter `myhome/docs/<Datenraum>/<storage_key>.bin` im OPFS. Beim Lesen wird zusätzlich die SHA-256-Prüfsumme des Inhalts geprüft. Entschlüsselte Inhalte existieren nur im Arbeitsspeicher. Endgültiges Löschen (Papierkorb) entfernt auch die Datei.
  - Leistung: Jeder Speichervorgang verschlüsselt die ganze Datenbank. Bei kleinen Datenbanken (wenige MB) unkritisch; Messwert in der Technik-Diagnose („Verschlüsselte Speicherung“). Wird die Datenbank groß (z. B. > 20 MB), wird auf seitenweise Verschlüsselung (SQLite3MultipleCiphers) umgestellt [OFFEN, nur bei Bedarf].

## 3. Authentifizierung und App-Sperre
- Erststart: Master-Passphrase festlegen (≥ 12 Zeichen oder 5 Wörter), Wiederherstellungsschlüssel anzeigen und Ablage bestätigen lassen.
- Danach Entsperren per **Face ID über einen Passkey** (WebAuthn, plattformgebunden, `userVerification: required`). Mit PRF-Erweiterung wird daraus der Schlüssel abgeleitet → Face ID schützt tatsächlich die Daten, nicht nur die Oberfläche. Ohne PRF-Unterstützung: Face ID nur als Komfortsperre und Passphrase für den Schlüssel (dokumentierter Sicherheitskompromiss, Freigabe nötig).
- Auto-Sperre: beim Wechsel in den Hintergrund nach konfigurierbarer Zeit (Standard sofort bis 1 Minute), DEK wird verworfen.
- Beim Verlassen der App wird der Inhalt ausgeblendet (Sichtschutz im App-Umschalter, soweit technisch möglich; bei PWA eingeschränkt → [ANNAHME], in Phase 1 testen).
- Fehlversuche: Verzögerung nach wiederholten falschen Passphrasen.
- A/C: LocalAuthentication + Keychain mit `.biometryCurrentSet` und `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`.

## 4. API-Zugangsdaten
- Home-Assistant-Token, OAuth-Refresh-Tokens werden mit dem DEK verschlüsselt in der DB gespeichert, nie im Klartext in `localStorage`.
- Eigener HA-Benutzer „myhome“ ohne Administratorrechte; Token pro Gerät, jederzeit widerrufbar.
- OAuth nur mit PKCE und minimalem Scope (z. B. Google Drive `drive.appdata` / Dropbox „App-Ordner“).
- **Keine Geheimnisse im Git-Repository:** `.gitignore`, Secret-Scanning (gitleaks) als Pre-Commit-Hook und im CI. Die App benötigt keine eigenen Server-Geheimnisse.

## 5. Netzwerk
- Nur HTTPS/WSS. Content-Security-Policy: `default-src 'self'`; `frame-src blob:` nur für die PDF-Vorschau entschlüsselter Dokumente (temporäre, app-eigene Adressen, werden nach dem Schließen freigegeben); `connect-src` nur für konfigurierte HA-Adresse und gewählte Backup-Anbieter; keine Inline-Skripte, keine CDNs, keine Analytics, keine Fremd-Fonts.
- Subresource Integrity für alle gebündelten Assets, HSTS beim Hosting.
- Hosting-Konto mit Hardware-/App-2FA, Deploy nur aus geprüftem Git-Tag über CI.
- Service-Worker-Updates erst nach Bestätigung; Versionsnummer und Build-Hash in Einstellungen sichtbar.

## 6. Datenintegrität und Schutz vor Datenverlust
- AES-GCM-Authentisierung erkennt Manipulation jeder verschlüsselten Einheit.
- Backups mit SHA-256-Prüfsumme über den Inhalt und Manifest; Testwiederherstellung („Backup prüfen“) ohne Überschreiben.
- `navigator.storage.persist()` anfordern; wird es verweigert, deutliche Warnung und kürzeres Backup-Intervall.
- Vor Migrationen, Importen und Massenänderungen automatisches lokales Snapshot-Backup.
- Papierkorb (30 Tage) und Änderungshistorie.

## 7. Berechtigungen
Nur bei Bedarf und im Kontext anfragen: Kamera (Scanner), Mitteilungen (falls Web Push), Standort (nur falls später benötigt), keine Kontakte-Vollzugriffe. Übersicht in Einstellungen → Berechtigungen.

## 8. Externe Schnittstellen und KI
- Standard: **keine** Datenübertragung an Dritte außer verschlüsselten Backups an das gewählte Ziel.
- Jeder externe Dienst (Preisüberwachung, Sendungsverfolgung, KI) einzeln aktivierbar, mit Anzeige welcher Datenumfang übertragen wird.
- KI: nur nach ausdrücklicher Zustimmung pro Anfrage oder pro Kategorie; Finanzdaten, Dokumente und Personendaten standardmäßig ausgeschlossen; Vorschau der zu sendenden Daten; Protokoll jeder Übertragung.

## 9. Smart-Home-Fernsteuerung
- Fernzugriff ausschließlich über VPN (Tailscale/WireGuard) oder Home Assistant Link (kostenpflichtig, nur nach Freigabe). Keine Portfreigabe am Router.
- Sicherheitsklassen für Aktionen: **niedrig** (Licht), **mittel** (Steckdosen, Saugroboter), **hoch** (Heizung aus, Türschlösser, Herd, Wasserventile, Alarmanlagen). Hoch = erneute Face-ID-Bestätigung, keine Ausführung durch Automatisierungen ohne Freigabe, Protokollierung.
- Reale Steuerung sicherheitskritischer Geräte erst nach separater Freigabe (Freigabepunkt F-HW).

## 10. Schutz vor versehentlicher Offenlegung
- Datenschutz-Modus: Beträge auf dem Dashboard ausblendbar (Tippen zum Anzeigen).
- Exporte immer verschlüsselt, unverschlüsselter Export nur mit Warnhinweis. Umgesetzt (0.7.0): CSV-Export und Druck/PDF im Haushaltsbuch sind bewusst unverschlüsselt (Weitergabe an Steuerberatung, Excel/Numbers); die Ansicht weist direkt am Export-Knopf darauf hin. CSV-Felder werden gegen Formel-Injektion geschützt (vorangestelltes Apostroph bei = + - @).
- Texterkennung (0.15.0, ADR-014): Tesseract.js läuft vollständig im Browser; Programm und Sprachdaten kommen nur vom eigenen Hosting (`ocr/`). Bilder verlassen das Gerät nicht; der Test prüft, dass keine fremden Server angefragt werden.
- Dokumente (0.12.0): „Öffnen / Teilen“ erzeugt bewusst eine unverschlüsselte Kopie außerhalb der App (Teilen-Blatt bzw. Download); der Hinweis steht in der Dokumentansicht. Fotos werden vor dem Speichern neu kodiert, dadurch entfallen Ortsdaten (EXIF/GPS).
- Fehlerprotokoll enthält keine Inhalte (nur IDs, Codes); Export des Logs zeigt Vorschau.
- Keine personenbezogenen Daten in URLs (wichtig für Kurzbefehle-Umwege).

## 11. Rahmenrisiko Firmengerät
Entwicklung findet derzeit auf einem Firmen-Laptop in einem Firmen-OneDrive statt. **Echte persönliche Daten dürfen niemals in den Projektordner, in Testdaten oder in Git gelangen.** Testdaten sind ausschließlich synthetisch. Siehe RISIKEN.md R-01.
