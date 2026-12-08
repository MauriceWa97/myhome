# Abschlussbericht Phase 0 – MyHome

Datum: 08.12.2026 · Kennzeichnung: **[ANNAHME]**, **[UNVERIFIZIERT]**, **[EINSCHRÄNKUNG]**

## 1. Empfohlene App-Technologie
**Installierbare Web-App (PWA) in TypeScript, gebaut als „PWA-first, Capacitor-ready“.** MyHome wird über Safari zum Home-Bildschirm hinzugefügt, läuft offline, speichert alles verschlüsselt lokal. Die Architektur erlaubt später ohne Neuentwicklung eine native Hülle (Capacitor) für Widgets, Siri, NFC und lokale Benachrichtigungen. Entscheidung noch **nicht** getroffen – Freigabe nötig (E-02).

## 2. Begründung
- Native iPhone-Apps lassen sich nur mit Xcode auf macOS bauen. Ohne Mac bleibt nur ein Cloud-Build, und dafür ist praktisch das Apple Developer Program nötig (99 €/Jahr [UNVERIFIZIERT für den Euro-Betrag]).
- Mit kostenlosem Apple-Konto laufen selbst installierte Apps nach **7 Tagen** ab, und iCloud, NFC und Push sind gesperrt [VERIFIZIERT]. Für eine Alltags-App mit Finanzdaten ist das nicht tragfähig.
- Die PWA ist vollständig unter Windows entwickel- und testbar (inkl. Safari-Engine-Tests mit Playwright-WebKit), kostet 0 € und läuft unbegrenzt.
- Entscheidungsmatrix: PWA 412, Hybrid 382, Native 346 von 500 Punkten (TECHNOLOGIEVERGLEICH.md).

## 3. Alternativen und ihre Nachteile
| Alternative | Nachteile |
|---|---|
| Native Swift/SwiftUI | Mac oder Cloud-Build nötig, 99 €/Jahr, langsame Feedbackschleife ohne Mac, Zertifikatspflege |
| Hybrid (Capacitor) sofort | gleiche Apple-Kosten/Build-Probleme wie nativ; Vorteil erst bei Widgets/NFC/Benachrichtigungen – darum als späterer Schritt vorgesehen |
| React Native / Expo | Installation aufs iPhone nur mit bezahltem Konto; kein 0-€-Weg |

## 4. Entwicklung unter Windows
PWA: vollständig (Editor, Node.js, Browser, automatische Tests). Native/Hybrid: Code schreiben ja, bauen nur über Cloud-Mac (Xcode Cloud 25 h/Monat im Programm enthalten; GitHub Actions ca. 190 macOS-Minuten/Monat im kostenlosen Kontingent für private Repos [VERIFIZIERT]). **[EINSCHRÄNKUNG]** Der Laptop ist ein Firmengerät mit Firmen-OneDrive – Installationsrechte und Richtlinien sind ungeklärt (E-01).

## 5. Installation und dauerhafte Nutzung auf dem iPhone
PWA: Adresse in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Kein Ablaufdatum, Updates kommen beim Öffnen (mit Bestätigung). Native: Installation über Xcode/TestFlight; TestFlight-Builds 90 Tage, Profile 1 Jahr, ohne Mitgliedschaft 7 Tage.
**[EINSCHRÄNKUNG]** Die PWA-Daten hängen an der Web-Adresse. Diese muss daher früh festgelegt werden (E-04).

## 6. Kosten
Empfohlener Pfad: **0 € einmalig, 0 € laufend** (kostenloses Hosting, kostenloser Cloud-Speicher, Tailscale kostenlos). Optional: eigene Domain ca. 10–15 €/Jahr [UNVERIFIZIERT]. Späterer nativer Ausbau: 99 €/Jahr. Smart-Home-Hardware optional ab ca. 100–150 € für die Zentrale [UNVERIFIZIERT]. Details: KOSTENUEBERSICHT.md.

## 7. Technische Architektur
Schichten UI → Anwendung → Domäne → Kern-Dienste → Ports → Adapter. Module sind Plugins mit Manifest und greifen nur über APIs und Ereignisse aufeinander zu. Gemeinsame Kern-Objekte (Gegenstand, Dokument, Frist, Aufgabe, Termin, Kontakt, Wohnung/Raum) und eine Verknüpfungstabelle sorgen dafür, dass Daten nur einmal erfasst werden. Getrennte Datenräume für Produktiv- und Simulationsdaten. Details: ARCHITEKTUR.md, MODULVERKNUEPFUNGEN.md.

## 8. Datenbank- und Backup-Konzept
SQLite (WebAssembly) im privaten Dateisystem des Browsers, Geld als Cent-Ganzzahlen, versionierte Migrationen, Papierkorb, Änderungshistorie. Verschlüsselung mit AES-256-GCM; Schlüssel per Face-ID-Passkey, Passphrase oder Wiederherstellungsschlüssel. Backups clientseitig verschlüsselt, versioniert, nie überschrieben: automatisch in einen privaten Google-Drive-App-Ordner (Vorschlag, E-06) plus manuell nach iCloud Drive. **[EINSCHRÄNKUNG]** Automatische Backups nur, während die App geöffnet ist; iOS kann PWA-Speicher bei Platzmangel räumen – Backups sind daher Pflicht.

## 9. Smart-Home-Architektur
Home Assistant als Zentrale, MyHome als Bedien- und Auswertungsoberfläche. Einheitliches Fähigkeitenmodell, Adapter für Home Assistant, Simulator und später Hersteller. Fernzugriff über VPN (Tailscale, 0 €), keine Portfreigaben. Sicherheitsklassen und Freigabestufen für kritische Geräte. **[EINSCHRÄNKUNG]** Home Assistant muss per HTTPS erreichbar sein; Hintergrund-Automatisierungen laufen in Home Assistant, nicht in der PWA.

## 10. Technische Einschränkungen (PWA)
Keine Widgets, kein echtes Siri, kein direktes NFC, kein Geofencing, keine lokal geplanten Benachrichtigungen, keine Hintergrundprozesse, kein Empfang über das Teilen-Menü, Dokumentenscanner/OCR weniger komfortabel als nativ. Umwege: Erinnerungen als Kalender mit Alarmen, Kurzbefehle für NFC/Standort/Sprache. Face ID über Passkeys funktioniert; Schlüsselableitung (PRF) ab iOS 18.4 zuverlässig [VERIFIZIERT über Sekundärquelle, Test auf Ihrem iPhone in Phase 1].

## 11. Entwicklungsphasen und Aufwand
Phase 1 bis 10 mit zusammen ca. **100–150 Arbeitssitzungen** (halbe Tage KI-gestützte Entwicklung) plus ca. 30–45 Stunden Ihrer Testzeit [ANNAHME, ±50 %]. Grundlagen wie Kern-Objekte, Hinweis-Engine, Datenräume und Dokumentspeicher werden in Phase 1 vorgezogen. Details: ENTWICKLUNGSPLAN.md.

## 12. Erstellte Dokumentationsdateien
README.md, CLAUDE.md, CHANGELOG.md, .gitignore und in `docs/`: PROJEKTKONZEPT, ANFORDERUNGEN, MODULKATALOG, TECHNOLOGIEVERGLEICH, ARCHITEKTUR, DATENMODELL, MODULVERKNUEPFUNGEN, DESIGNKONZEPT, SICHERHEITSKONZEPT, BACKUPKONZEPT, SMART-HOME-KONZEPT, SIMULATIONSKONZEPT, TESTKONZEPT, ENTWICKLUNGSPLAN, KOSTENUEBERSICHT, RISIKEN, ENTSCHEIDUNGSPROTOKOLL, PROJEKTSTATUS, PHASE0-ABSCHLUSSBERICHT.

## 13. Offene Entscheidungen
Vor Phase 1 nötig: **E-01 Arbeitsort** (Firmen-OneDrive/Firmen-Laptop) und **E-02 Technologie**. In Phase 1: E-04 Hosting/Adresse, E-05 Art der DB-Verschlüsselung (nach Test), E-06 Backup-Ziel, E-07 Navigation 5 Tabs, E-08 Du/Sie, E-11 Git. Später: E-03 Developer Program, E-09, E-10, E-12. Liste: ENTSCHEIDUNGSPROTOKOLL.md.

## 14. Größte Projektrisiken
1. Entwicklung auf Firmengerät im Firmen-OneDrive (R-01, R-16).
2. iOS räumt PWA-Speicher → Datenverlust ohne Backup (R-02).
3. Erinnerungen ohne lokale Benachrichtigungen werden übersehen (R-03).
4. Projektumfang von 31 Modulen (R-09).
5. Fehler in Geld-/Fristberechnungen (R-10).

## 15. Konkrete Empfehlung für Phase 1
1. Arbeitsort klären: privaten Projektordner außerhalb des Firmen-OneDrive (oder privates Gerät) festlegen und Git/Node.js prüfen.
2. Technologie B freigeben.
3. Phase 1 starten, beginnend mit den Technik-Spikes auf Ihrem iPhone (SQLite-Speicher, Face-ID-Passkey mit Schlüsselableitung, Speicherpersistenz). Erst wenn diese bestehen, folgt das Grundgerüst. Fallen die Spikes negativ aus, lege ich eine neu bewertete Empfehlung vor (ggf. Variante C mit 99 €/Jahr).
4. Ergebnis von Phase 1: installierbare, offline-fähige, gesperrte und verschlüsselte App mit Backup und Modul-System, noch ohne Fachmodule.

Phase 0 ist damit beendet. Ich warte auf Ihre Freigabe der Technologie und der Phase 1.
