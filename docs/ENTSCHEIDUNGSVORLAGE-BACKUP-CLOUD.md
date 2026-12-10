# Entscheidungsvorlage E-06: Automatisches Backup-Ziel in der Cloud

Stand: 10.12.2026 · Status: [BESTÄTIGT] 10.12.2026 entschieden: **Option A, manuell nach iCloud Drive + Erinnerung**. Nichts gebaut; B/C bräuchten eine neue Freigabe.

## 1. Ausgangslage
- Heute: verschlüsseltes Backup (`.myhome-backup`) auf Knopfdruck, Sicherung über das Teilen-Blatt in „Dateien“/iCloud Drive; „Backup prüfen“ testet die Datei vollständig. Auf dem iPhone am 10.12.2026 bestätigt. [BESTÄTIGT]
- Der Assistent erinnert, wenn das letzte Backup älter als 7 Tage ist (Schwelle einstellbar). [BESTÄTIGT]
- Eine PWA kann im Hintergrund nichts tun. Jede „Automatik“ läuft nur, solange MyHome geöffnet ist. iCloud Drive ist für Web-Apps nicht direkt beschreibbar (CloudKit JS bräuchte das Apple Developer Program). [BESTÄTIGT laut BACKUPKONZEPT §3]
- Der Anbieter sähe immer nur einen verschlüsselten Block; Schlüssel verlassen das iPhone nie.

## 2. Optionen

| Option | Kosten | Automatik | Aufwand für Sie | Technik | Bewertung |
|---|---|---|---|---|---|
| **A Manuell nach iCloud Drive + Erinnerung** (heute) | 0 € | keine; Erinnerung nach 7 Tagen | ein Tipp auf „Backup jetzt erstellen“, dann „In Dateien sichern“ | nichts Neues | **Empfehlung** |
| B Google Drive, versteckter App-Ordner (`drive.appdata`) | 0 € (15 GB, mit Gmail geteilt) | beim Öffnen der App, wenn letztes Backup > 24 h | Google-Cloud-Projekt + OAuth-Client anlegen (Anleitung von mir), gelegentlich neu bei Google anmelden | Anmeldung per Weiterleitung, ohne Google-Skript; CSP für `www.googleapis.com` öffnen; Zugriff nur auf den eigenen App-Ordner (Bereich laut Google „nicht sensibel“, keine Prüfung durch Google nötig) | gut, wenn Sie das manuelle Sichern vergessen |
| C Dropbox, App-Ordner | 0 € (Basic, 2 GB [UNVERIFIZIERT: aktuelles Kontingent]) | wie B | Dropbox-App in der Developer Console anlegen, gelegentlich neu anmelden | OAuth mit PKCE ohne Geheimnis (von Dropbox für Browser-Apps empfohlen), kurzlebige Zugangsschlüssel; CSP für `*.dropboxapi.com` | gleichwertig zu B, wenn Sie Dropbox schon nutzen |
| D Eigener Server/NAS/Home Assistant | 0 € bei vorhandener Hardware | wie B, nur über Tailscale | Hardware nötig | WebDAV o. Ä. über E-10 | später, zusammen mit Home Assistant |

Nicht: das Firmen-OneDrive (privates Projekt), Testangebote von Speicheranbietern.

## 3. Was B/C konkret bedeuten würden
- Anmeldung: Weiterleitung zum Anbieter und zurück; der Zugangsschlüssel liegt verschlüsselt mit dem Datenschlüssel in MyHome, nie im Repository. Browser-Apps bekommen nur kurzlebige Schlüssel; nach Ablauf fragt MyHome beim nächsten Backup erneut nach der Anmeldung (meist ein Tipp, solange Sie beim Anbieter angemeldet sind). [UNVERIFIZIERT: wie oft das auf dem iPhone tatsächlich nötig ist]
- Ablauf: beim Öffnen, wenn das letzte Cloud-Backup älter als 24 h ist; Upload im Hintergrund der geöffneten App; danach Prüfung von Größe und Kopf; die letzten 10 Backups bleiben, ältere werden gelöscht.
- Die manuelle Sicherung bleibt zusätzlich (3-2-1-Prinzip).
- Aufwand: 2–3 Sitzungen.

## 4. Empfehlung
**A beibehalten.** Der Ablauf ist geprüft, kostet nichts und öffnet keine Verbindung nach außen; die Erinnerung nach 7 Tagen fängt Vergessen ab. B lohnt erst, wenn sich im Alltag zeigt, dass Backups trotz Erinnerung liegen bleiben. Dann B (Google Drive) mit Anleitung.

## 5. Zu entscheiden
- E-06: A (manuell + Erinnerung), B (Google Drive App-Ordner) oder C (Dropbox App-Ordner).

Quellen: Google „Choose Google Drive API scopes“ (developers.google.com, `drive.appdata` als nicht sensibel geführt, abgerufen 10.12.2026); Dropbox OAuth Guide (docs.dropboxapi.com, PKCE für Browser-Apps); `docs/BACKUPKONZEPT.md`.
