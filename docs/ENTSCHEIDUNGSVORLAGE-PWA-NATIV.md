# Entscheidungsvorlage: Erinnerungen – PWA bleiben oder native App? (E-14)

Stand: 09.12.2026 · Kennzeichnung: [BESTÄTIGT] geprüft, [EMPFEHLUNG], [ANNAHME], [UNVERIFIZIERT]

## Ausgangslage
MyHome ist eine Web-App (PWA) auf dem Home-Bildschirm. Fristen, Aufgaben, Abfuhr und Termine erzeugen Hinweise **in der App** (beim Öffnen) und lassen sich als Kalenderdatei (.ics) in den iPhone-Kalender übernehmen; dort erinnert das iPhone zuverlässig, auch wenn MyHome geschlossen ist. Offen ist, ob MyHome selbst Mitteilungen auf den Sperrbildschirm schicken soll.

## Was eine PWA auf dem iPhone kann
- [BESTÄTIGT] Web-Push für Home-Bildschirm-Web-Apps gibt es seit iOS 16.4; mit „Declarative Web Push“ (Safari/iOS 18.4+) wird die Mitteilung auch ohne Service-Worker-Code angezeigt. **Jede Mitteilung muss aber von einem Server über den Apple-Push-Dienst geschickt werden.**
- [BESTÄTIGT] Zeitgesteuerte lokale Mitteilungen ohne Server (z. B. „morgen 19 Uhr“) und Hintergrund-Ausführung (Periodic Background Sync) bietet Safari nicht.
- Folge: Ohne Server keine eigenen Mitteilungen; die ICS-Lösung ist der serverlose Weg.

## Optionen

| | A: PWA + Kalenderdatei (heute) | B: PWA + eigener Push-Dienst (E-12) | C: Native App (Capacitor) mit lokalen Mitteilungen |
|---|---|---|---|
| Mitteilung bei geschlossener App | ja, über den iPhone-Kalender | ja | ja, lokal geplant |
| Server nötig | nein | ja (z. B. kostenloser Worker), kennt Termine und Push-Adresse | nein |
| Kosten | 0 € | 0 € im Freikontingent [ANNAHME] | 99 USD/Jahr Apple Developer Program, sonst nur 7 Tage gültige Installation |
| Werkzeuge | vorhanden | Worker-Konto (Cloudflare o. ä.) | **Mac mit Xcode** zum Bauen/Signieren oder macOS-Cloud-Runner; Windows allein reicht nicht |
| Datenschutz | Kalender-Abgleich über iCloud möglich (neutrale Titel wählbar) | Zeitpunkte liegen extern; Inhalte verschlüsselt oder neutral | alles lokal |
| Aufwand | erledigt | mittel (Dienst, Schlüssel, Abmeldung, Ausfallsicherheit) | hoch (Build-Kette, Signierung, Updates über Xcode/TestFlight) |
| Aktualität | Export muss nach Änderungen wiederholt werden | automatisch | automatisch |

## Bewertung
- A deckt die Kernanforderung (keine Frist verpassen) ohne Kosten und ohne externen Dienst ab. Schwäche: Nach Änderungen muss erneut exportiert werden; MyHome erinnert daran nicht selbst.
- B widerspricht dem Grundsatz „keine Nutzdaten auf Servern“ nur teilweise (Zeitpunkte, keine Inhalte), braucht aber einen dauerhaft betriebenen Dienst und eine Freigabe nach Freigabepflicht (externer Dienst).
- C ist die technisch sauberste Lösung, scheitert derzeit an fehlendem Mac und an den laufenden Kosten (Ziel ~0 €).

## Empfehlung [EMPFEHLUNG]
**A beibehalten** und verbessern: In MyHome einen Hinweis „Kalender aktualisieren“ anzeigen, wenn sich seit dem letzten Export Fristen, Termine oder Abfuhrtermine geändert haben. Nach einigen Wochen Praxis erneut entscheiden; B (E-12) nur, wenn die Kalenderdatei im Alltag nicht reicht. C erst, wenn ein Mac verfügbar ist oder weitere native Funktionen (z. B. Widgets, Kurzbefehle mit Rückgabe) den Aufwand rechtfertigen.

## Benötigte Entscheidung
E-14: A (Empfehlung), B oder C. Bei B und C ist zusätzlich die Freigabe externer Dienst bzw. Kosten nötig.

## Quellen
- WebKit: Meet Declarative Web Push – https://webkit.org/?p=16535
- Apple: Sending web push notifications in web apps and browsers – https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- Apple Developer Forums: Background Notifications in PWAs on Safari – https://developer.apple.com/forums/thread/735402
- Apple: Choosing a Membership – https://developer.apple.com/support/compare-memberships
