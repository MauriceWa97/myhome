# Abschlussbericht Phase 11 – Vervollständigung und erweiterte Systemintegration

Stand: 10.12.2026 · Versionen 0.49.0 (11.1–11.7) und 0.50.0 (11.8–11.11) · live unter https://mauricewa97.github.io/myhome/

## 1. Ergebnis in Kürze
Alle elf Arbeitspakete sind bearbeitet. Was als Web-App zuverlässig geht, ist gebaut und automatisch getestet. Wo iOS eine Web-App begrenzt, gibt es geprüfte Ersatzlösungen, die ausdrücklich als solche gekennzeichnet sind. Echte Widgets, Teilen-Ziel, Geofencing, Core NFC, Push bei geschlossener App und Hintergrund-Sicherungen in iCloud gehen nur mit einer nativen App. **Alle Phase-11-Funktionen sind bisher nur am Rechner (Chrome) getestet und noch nicht auf dem iPhone verifiziert.**

## 2. Umgesetzt (in der App, getestet)
| Paket | Umfang | Version |
|---|---|---|
| 11.1 | Automatische verschlüsselte Sicherungen: Start, nach Änderungen, beim Verlassen, Zeitplan; Rücklesen + SHA-256 + Entschlüsselungsprüfung; 7 Versionen/30 Tage; Status, Warnungen, Wiederherstellen je Version | 0.49.0 |
| 11.2 | Erinnerungszentrale: 17 Kategorien mit Vorlauf, Priorität, Uhrzeit, Ruhezeit, tägliche/wöchentliche Zusammenfassung, Verlauf, Entdoppelung, Glocke, Sprung zum Eintrag, Kalender-Wecker | 0.49.0 |
| 11.3 | Kurzbefehle über die Zwischenablage, 15 Vorlagen, 13 Befehlstypen, Befehlsbaukasten, Safari-Übergabe | 0.49.0 |
| 11.4 | Lokale deutsche Spracherkennung (Beträge, Zahlwörter, Mengen, Datum/Uhrzeit), Rückfrage, Bestätigung | 0.49.0 |
| 11.7 | Anwesenheit: Status mit Quelle, Verzögerungen, Verlauf, Auslöser für Automatisierungen | 0.49.0 |
| 11.8 | 5 neue Gerätearten (Rauch-, Wasser-, Bewegungsmelder, Geschirrspüler, Rollladen), Diagnose, Alarm- und Verbindungshinweise, Geräte-Suche für Home Assistant | 0.50.0 |
| 11.10 | Sparpotenzial (häufige Kleinausgaben), Automatisierungs-Vorschläge, Bündelung und „Weniger Hinweise?“ | 0.50.0 |

## 3. Ersatzlösungen (Ziel erreicht, aber anders als nativ)
Kurzbefehle/Siri (Zwischenablage statt App Intents), NFC (Kurzbefehle-Automation statt Core NFC), Standort (Kurzbefehle Ankommen/Verlassen + einmalige Prüfung statt Geofencing), Benachrichtigungen (Kalender-Wecker statt Push), Widgets (Kurzbefehle-Widget + Momentaufnahme-Datei), iCloud-Sicherung (Tipp + Erinnerung statt automatisch).

## 4. Nur simuliert
Alle Smart-Home-Geräte, Automatisierungen mit Geräten, Alarme der Melder, NFC-Tags (Knopf „Simulieren“), Anwesenheit im Simulationsraum.

## 5. Vorbereitet, Gegenstück fehlt
Widget-Datenformat myhome-widget/1 (native App fehlt), Home-Assistant-Adapter und Fernzugriffs-Verbinder (Hardware, F-HW-1 und E-10 fehlen), Token-Ablage (erst nach Freigabe).

## 6. Technisch als PWA nicht möglich (geprüft)
Echte Home-/Sperrbildschirm-Widgets, App Intents, Teilen-Ziel, Core NFC, Geofencing, lokale Mitteilungen bei geschlossener App, Hintergrundausführung, Schreiben in iCloud Drive ohne Nutzeraktion. Grundlage: Recherche 12/2026 (WebKit-Funktionsstand) und Link-Test vom 10.12.2026.

## 7. Auf dem iPhone verifiziert / offen
Verifiziert (bis 0.48.0): alle 12 Punkte der ersten Prüfliste. Offen: 13 Punkte in `docs/PRUEFLISTE-IPHONE-PHASE11.md`, darunter die wichtige Frage, ob „App öffnen“ in Kurzbefehlen die Web-App anbietet.

## 8. Tests
Ab 0.50.0: 359 Einheits-/Integrationstests, 41 End-to-End-Abläufe (Chrome, iPhone-Bildschirmgröße), alle grün. Neu u. a.: automatische Sicherung, Erinnerungen, Sprache, Anwesenheit/NFC, Widget-Daten, Gerätemodell und Diagnose, Fernzugriffs-Verbinder gegen nachgebaute Home-Assistant-Gegenstelle (Wegwahl, Abbruch, Wiederverbindung, falscher Token), Assistent 11.10.

## 9. Sicherheit und Datenschutz
Keine neuen externen Dienste, keine KI, keine Daten an Server. Externe Befehle nur über den geprüften Befehlsweg (Entsperren + Bestätigung). Texte außerhalb der App standardmäßig ohne Beträge und Namen. Standort wird nicht dauerhaft erfasst, Wohnung gerundet. Melder sind nur lesend; Klasse „hoch“ nie automatisch. Neue Risiken R-17 bis R-20.

## 10. Kosten
Unverändert 0 € laufend. Nichts Kostenpflichtiges aktiviert.

## 11. Neue Entscheidungsdatensätze
ADR-045 bis ADR-054 in `docs/ENTSCHEIDUNGSPROTOKOLL.md`.

## 12. Offene Entscheidungen
E-03 (Apple-Developer-Konto/native App), E-10 (Fernzugriff, nach Hardware), E-12 (Push-Dienst), F-HW-1 bis F-HW-3 (reale Geräte). E-16 bleibt „keine KI“.

## 13. Soll-Ist-Matrix
`docs/SOLL-IST-MATRIX.md`: 31 Module mit Status, iPhone-Prüfstand und Lücken.

## 14. Lücken
Push bei geschlossener App; vollautomatisches iCloud-Backup; echte Widgets/Teilen-Ziel/Geofencing/NFC; reale Geräte; Sendungsverfolgung, Preisüberwachung und Wetter (externe Dienste nicht freigegeben).

## 15. Empfehlung nächste Schritte
1. iPhone-Prüfliste Phase 11 durchgehen (ca. 20 Minuten).
2. Einige Wochen Praxis mit Kurzbefehlen und Erinnerungen; danach entscheiden, ob die Ersatzlösungen reichen.
3. Erst dann E-03 (native Begleit-App für Widgets/Push/NFC/Geofencing) neu bewerten.
4. Bei Kauf von Smart-Home-Hardware: F-HW-1 und E-10 (Tailscale) entscheiden.

## 16. Geänderte Dokumente
PROJEKTSTATUS, ANFORDERUNGEN (§7, neu §8), MODULKATALOG, ARCHITEKTUR (§4, §8), ENTWICKLUNGSPLAN (Phase 11), ENTSCHEIDUNGSPROTOKOLL (ADR-045–054), RISIKEN (R-02, R-03, R-17–R-20), CHANGELOG, CLAUDE.md (Regeln 15–17); neu: KURZBEFEHLE, WIDGETS, PRUEFLISTE-IPHONE-PHASE11, SOLL-IST-MATRIX, dieser Bericht.
