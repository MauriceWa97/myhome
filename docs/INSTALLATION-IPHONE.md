# Installation auf dem iPhone

Stand: 08.12.2026 · Status: **Gehostet auf GitHub Pages: https://mauricewa97.github.io/myhome/**

## Warum ein Hosting nötig ist
Eine Web-App kann nur über eine **HTTPS-Adresse** zum Home-Bildschirm hinzugefügt werden und erst dann Face ID (Passkeys), dauerhaften Speicher und Offline-Betrieb nutzen. Gehostet wird **nur der App-Code** (HTML, JavaScript, SQLite-WASM). Persönliche Daten verlassen das iPhone nicht.

Wichtig: Die Daten der App sind an die Adresse gebunden. Ein späterer Adresswechsel ist nur über Backup und Wiederherstellung möglich. Darum die Adresse einmal festlegen.

## Optionen (kostenlos)
| Option | Adresse | Voraussetzung | Bewertung |
|---|---|---|---|
| **GitHub Pages** (öffentliches Repository) | `https://<benutzer>.github.io/myhome/` | GitHub-Konto; Code wird öffentlich sichtbar (enthält keine Daten/Geheimnisse) | einfach, Deploy per GitHub Actions |
| Cloudflare Pages (privates Repository möglich) | `https://<projekt>.pages.dev` | Cloudflare-Konto | Code bleibt privat |
| GitHub Pages mit privatem Repository | – | kostenpflichtiges GitHub Pro | nicht empfohlen |

Die Datenbank nutzt das SQLite-VFS „opfs-sahpool“, das **keine** besonderen HTTP-Header (COOP/COEP) braucht. Damit funktionieren alle Optionen.

## Installation (nach dem Hosting)
1. Adresse in **Safari** auf dem iPhone öffnen.
2. Teilen-Symbol → **„Zum Home-Bildschirm“** → Hinzufügen.
3. MyHome **vom Home-Bildschirm** öffnen (nicht in Safari weiterverwenden).
4. Einrichten: Passphrase, Wiederherstellungsschlüssel notieren, Face ID aktivieren.
5. Einstellungen → **Technik-Diagnose** → „Diagnose starten“ → „Bericht kopieren“ und an die Entwicklung schicken.
6. Einstellungen → Backup → „Backup jetzt erstellen“ → „In Dateien sichern“ (iCloud Drive).

## Updates
Neue Versionen werden beim Öffnen erkannt. Eingespielt wird erst nach Tippen auf „Jetzt aktualisieren“; vorher legt MyHome eine lokale Sicherungskopie an.
