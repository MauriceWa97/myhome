# Entscheidungsvorlage E-12: Mitteilungen per Web-Push

Stand: 09.12.2026 · Status: [OFFEN] – nichts gebaut. Bau nur nach Freigabe (externer Dienst, Konto bei einem Anbieter, sicherheitsrelevant).

## 1. Ausgangslage
- MyHome ist eine PWA ohne eigenen Server. Erinnerungen laufen heute über die Kalenderdatei (E-14), Hinweise und das Kennzeichen am Symbol (0.44.0) nur bei geöffneter App. [BESTÄTIGT]
- Eine Mitteilung bei geschlossener App braucht auf dem iPhone **Web-Push**: ab iOS 16.4, nur für die Home-Bildschirm-App, Erlaubnis nur nach Tippen auf einen Knopf, kein Apple-Developer-Konto nötig (WebKit-Blog „Web Push for Web Apps on iOS and iPadOS“). Zugestellt wird über Apples Push-Dienst.
- Web-Push heißt: **ein Server muss zur richtigen Zeit senden.** Die App selbst kann im Hintergrund nichts planen. Der Server muss also wissen, *wann* erinnert werden soll.

## 2. Optionen

| Option | Kosten | Was der Server erfährt | Aufwand | Bewertung |
|---|---|---|---|---|
| **A Keine Push-Mitteilungen** (Kalenderdatei + Kennzeichen wie heute) | 0 € | nichts | 0 | **Empfehlung für jetzt** |
| B Eigener Mini-Dienst auf Cloudflare Workers (Free-Plan) mit Zeitplan | 0 € (Free-Plan: 100.000 Anfragen/Tag, 5 Cron-Trigger je Konto) | Push-Adresse des iPhones und **Zeitpunkte** (z. B. „09.01. 08:00“), Inhalt nur „MyHome: Erinnerung“ oder Ende-zu-Ende-verschlüsselt | 2–3 Sitzungen + Ihr Cloudflare-Konto | möglich, wenn die Kalenderdatei im Alltag nicht reicht |
| C Fremder Push-Dienst (OneSignal u. Ä.) | kostenlos bis kostenpflichtig | Zeitpunkte, Gerätedaten, oft Analyse | gering | nicht empfohlen (Daten bei Dritten, Fremdskript, CSP) |
| D Native App mit lokalen Mitteilungen (Capacitor) | 99 €/Jahr Apple Developer Program, Mac nötig | nichts | hoch | widerspricht E-14; nur mit Phase-10-Variante C |

## 3. Option B im Detail (falls gewünscht)
- **Datenminimierung:** MyHome schickt dem Dienst nur eine Liste von Zeitpunkten mit zufälliger Kennung, keine Titel, Beträge oder Namen. Die Mitteilung lautet neutral „MyHome: Du hast eine Erinnerung“; was gemeint ist, zeigt erst die entsperrte App.
- **Verschlüsselung:** Der Inhalt einer Push-Nachricht ist nach RFC 8291 mit Schlüsseln des iPhones verschlüsselt; Apple und der Dienst sehen ihn nicht. Die Zeitpunkte selbst sind für den Dienst aber lesbar.
- **Schlüssel:** VAPID-Schlüsselpaar nur im Dienst (Cloudflare-Secret), nie im Repository. Die Push-Adresse des iPhones liegt verschlüsselt in Cloudflare KV.
- **CSP:** `connect-src` wird um genau die Worker-Adresse erweitert (neue Version).
- **Ausfall:** Fällt der Dienst aus, bleiben Kalenderdatei und Hinweise in der App wie heute.
- **Konto:** Sie legen das Cloudflare-Konto selbst an (kostenlos, ohne Zahlungsmittel [UNVERIFIZIERT: ob Cloudflare dafür eine Zahlungsmethode verlangt]); ich liefere den Code und eine Schritt-für-Schritt-Anleitung.
- [UNVERIFIZIERT] Zuverlässigkeit von Web-Push auf dem iPhone im Alltag (Fokus-Modus, Energiesparen); vor dem Bau mit einem Test-Push prüfen.

## 4. Empfehlung
**Option A jetzt.** Kalenderdatei (mit Erinnerungen im iPhone-Kalender) und Kennzeichen decken Fristen und Hinweise ab, ohne dass ein Dienst Zeitpunkte erfährt. B lohnt erst, wenn im Alltag Erinnerungen fehlen, die nicht in den Kalender passen (z. B. Lebensmittel, Wäsche fertig). Dann zuerst B mit neutralem Text.

## 5. Zu entscheiden
- E-12: A (keine Push-Mitteilungen) oder B (eigener Mini-Dienst auf Cloudflare Workers).

Quellen: WebKit-Blog „Web Push for Web Apps on iOS and iPadOS“ und „Badging for Home Screen Web Apps“, Cloudflare Workers Limits (developers.cloudflare.com/workers/platform/limits, abgerufen 09.12.2026).
