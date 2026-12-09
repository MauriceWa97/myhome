# Backup-Konzept

Stand: 08.12.2026 · Status: **[EMPFEHLUNG]** · Es wird kein Dienst eingerichtet.

## 1. Anforderungen (bestätigt)
Clientseitige Verschlüsselung, Wiederherstellung nach Geräteverlust, automatisch soweit möglich, manuell, Versionierung, Integritätsprüfung, Überschreibschutz, einstellbare Aufbewahrung, Export, dokumentiertes Wiederherstellungsverfahren.

## 2. Backup-Format `.myhome-backup` (v1)
```
Header (Klartext, JSON): format="myhome-backup", formatVersion=1, appVersion,
  schemaVersions, createdAt, deviceLabel, dataspace ("produktiv"), kdf-Parameter,
  umschlossene Schlüssel (Passphrase-KEK, Wiederherstellungs-KEK), contentSha256
Body (verschlüsselt, AES-256-GCM, in 4-MiB-Blöcken mit eigener Nonce):
  - SQLite-Datenbank (konsistenter Snapshot)
  - Dokumente (bereits einzeln verschlüsselt)
  - Manifest mit SHA-256 je Datei
```
- Wiederherstellung benötigt nur Passphrase **oder** Wiederherstellungsschlüssel – nicht das alte Gerät und nicht den Passkey.
- Simulationsdaten werden nie in Produktiv-Backups aufgenommen.
- Umgesetzt (0.12.0): Dokumente liegen im Backup als `docs/<storage_key>.bin` (die bereits verschlüsselten Dateien, auch solche im Papierkorb). Ihre Dateischlüssel stehen umschlossen in der Datenbank. Bei der Wiederherstellung werden die Dateien vor der Datenbank abgelegt; vorhandene Dateien bleiben für die Sicherungskopie erhalten. Stammt das Backup von einer anderen Einrichtung, werden die Dateischlüssel der Simulationsdokumente auf den neuen Datenschlüssel umgeschlüsselt.
- Format offen dokumentiert, damit eine Wiederherstellung auch mit einem kleinen Skript möglich ist (Notfallweg).

## 3. Vergleich der Speicherziele

| Ziel | Kostenlos | Automatik in PWA | Automatik in nativer App | Versionierung | Bewertung |
|---|---|---|---|---|---|
| **Datei-Export nach „Dateien“ (iCloud Drive)** | 5 GB iCloud (mit anderen Daten geteilt) | ❌ nur manuell über Teilen-Blatt/Download | ✅ (nur mit Developer Program) | über Dateinamen | Basis-Lösung, immer verfügbar |
| **Dropbox App-Ordner (OAuth/PKCE)** | 2 GB Basic [ANNAHME, Stand prüfen] | ⚠️ automatisch, solange App geöffnet ist | ✅ | eigene Versionen + Dropbox-Historie (Basic: 30 Tage [UNVERIFIZIERT]) | gut, kleine Quote |
| **Google Drive `appDataFolder`** | 15 GB (mit Gmail geteilt) | ⚠️ automatisch, solange App geöffnet ist | ✅ | eigene Versionen | **empfohlen** als automatisches Ziel |
| **OneDrive privat** | 5 GB | ⚠️ wie oben | ✅ | eigene Versionen | möglich; **nicht** das Firmen-OneDrive verwenden |
| **iCloud / CloudKit** | 5 GB | ❌ (CloudKit JS braucht Developer Program) | ✅ (bezahlt) | ✅ | ideal bei Variante C |
| **Eigener Server / NAS / Home Assistant** | 0 € bei vorhandener Hardware | ⚠️ (über VPN) | ✅ | ✅ | später, wenn Wohnung/Hardware vorhanden |
| WebDAV-Anbieter, S3 Free Tiers | teils befristet | ⚠️ | ✅ | ✅ | nicht empfohlen (Testangebote ≠ dauerhaft kostenlos) |

Hinweis: Da alle Daten clientseitig verschlüsselt sind, sieht der Cloud-Anbieter nur einen verschlüsselten Block.

## 4. Empfehlung [EMPFEHLUNG]
**Zweistufig, 0 €:**
1. **Automatisch:** Verschlüsseltes Backup in den privaten **Google-Drive-App-Ordner** (alternativ Dropbox), ausgelöst beim Öffnen der App, wenn das letzte Backup älter als 24 h ist, und nach größeren Änderungen (Debounce 10 min). Läuft nur, solange die App im Vordergrund ist (PWA-Einschränkung).
2. **Manuell / zusätzlich:** Wöchentliche Erinnerung „Backup in Dateien sichern“ → Export nach iCloud Drive oder auf USB-Stick/Laptop (3-2-1-Prinzip).

Wahl des Anbieters ist offene Entscheidung **E-06** (benötigt ein privates Konto beim Anbieter; Übertragung nur verschlüsselter Daten).

## 5. Versionierung, Aufbewahrung, Überschreibschutz
- Jedes Backup ist eine neue Datei mit Zeitstempel; **es wird nie überschrieben**.
- Aufbewahrung (Standard, einstellbar): alle der letzten 7 Tage, 1 pro Woche für 8 Wochen, 1 pro Monat für 12 Monate. Löschen alter Versionen erst nach erfolgreicher Prüfung des neuen Backups.
- Wiederherstellung ersetzt lokale Daten erst, nachdem automatisch ein Backup des aktuellen Stands angelegt wurde.

## 6. Integritätsprüfung
- Nach Upload: Datei erneut herunterladen (oder Prüfsumme vom Anbieter vergleichen) und Header/Manifest prüfen.
- Monatlich: vollständige Testentschlüsselung in einen temporären Datenraum („Backup prüfen“), Ergebnis in Einstellungen sichtbar.

## 7. Wiederherstellungsverfahren (Kurzfassung)
1. MyHome auf neuem iPhone öffnen und zum Home-Bildschirm hinzufügen.
2. „Aus Backup wiederherstellen“ → Quelle wählen (Google Drive anmelden **oder** Datei aus „Dateien“).
3. Version auswählen (neueste ist vorausgewählt).
4. Passphrase oder Wiederherstellungsschlüssel eingeben.
5. App prüft Prüfsummen, entschlüsselt in temporären Bereich, führt ggf. Migrationen aus, aktiviert dann den Datenbestand.
6. Neuen Passkey für Face ID anlegen (alter Passkey ist an iCloud-Schlüsselbund gebunden und kann ggf. weiter funktionieren).

## 8. Grenzen und Risiken
- PWA: kein Backup im Hintergrund. Wird die App wochenlang nicht geöffnet, entsteht kein neues Backup (dann entstehen aber auch kaum neue Daten).
- iOS kann PWA-Speicher räumen → häufige Backups sind der Hauptschutz.
- Das Backup wird vollständig im Arbeitsspeicher erzeugt. Bei sehr vielen Dokumenten (mehrere hundert MB) kann das iPhone an Grenzen stoßen; dann Umstellung auf blockweises Schreiben [OFFEN, nur bei Bedarf].
- Verlust von Passphrase **und** Wiederherstellungsschlüssel = Daten unwiederbringlich. Das ist bei echter Ende-zu-Ende-Verschlüsselung unvermeidbar und muss bewusst akzeptiert werden.
