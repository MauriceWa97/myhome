# Kurzbefehle, Siri, NFC und Standort (Phase 11.3, 11.4, 11.6, 11.7)

Stand: 10.12.2026 · ab App-Version 0.49.0

## Warum über die Zwischenablage?
[BESTÄTIGT, iPhone-Test 10.12.2026] iOS öffnet Links aus der Kurzbefehle-App in **Safari**, nicht in der installierten Web-App. Safari und die Home-Bildschirm-App haben getrennte Speicher; Safari kennt Ihre Daten nicht. Deshalb übergibt jeder Kurzbefehl einen **Befehl über die Zwischenablage**:

1. Aktion **Text** mit dem Befehl (Tabelle unten).
2. Aktion **In Zwischenablage kopieren**.
3. Aktion **App öffnen → MyHome** [UNVERIFIZIERT: ob „App öffnen“ Home-Bildschirm-Web-Apps anbietet, ist auf iOS 27.2 noch zu prüfen]. Ersatz: Kurzbefehl endet mit einer Mitteilung „Jetzt MyHome öffnen“, und Sie tippen das MyHome-Symbol an.
4. In MyHome: **+ → Aus Kurzbefehl einfügen**. iOS fragt einmal „Einfügen erlauben?“.
5. MyHome prüft den Befehl, zeigt ein vorausgefülltes Formular und speichert **erst nach Bestätigung**. Ist die App gesperrt, kommt zuerst Face ID bzw. die Passphrase.

Befehle beginnen mit `myhome:` und sind höchstens 1500 Zeichen lang. Unbekannte Typen, ungültige Beträge oder Daten werden abgelehnt. Fertige Befehle baut **Einstellungen → iPhone-Integration → Kurzbefehle über die Zwischenablage** („Befehl kopieren“).

Öffnet sich ein Link doch in Safari, zeigt MyHome dort „Eintrag kopieren“: danach MyHome öffnen und wie oben einfügen.

## Die 15 Kurzbefehle
| # | Kurzbefehl (Siri-Satz) | Befehl im Text-Feld | Nachfrage im Kurzbefehl |
|---|---|---|---|
| 1 | „Ausgabe erfassen“ | `myhome:typ=ausgabe&betrag=[Zahl]&text=[Text]` | „Nach Zahl fragen“, „Nach Text fragen“ |
| 2 | „Einnahme erfassen“ | `myhome:typ=einnahme&betrag=[Zahl]&text=[Text]` | wie oben |
| 3 | „Neue Aufgabe“ | `myhome:typ=aufgabe&titel=[Text]&faellig=morgen` | „Nach Text fragen“ |
| 4 | „Neuer Termin“ | `myhome:typ=termin&titel=[Text]&datum=[Datum JJJJ-MM-TT]&zeit=[HH:MM]` | „Nach Datum fragen“ + „Datum formatieren“ (Eigenes Format `yyyy-MM-dd`) |
| 5 | „Auf die Einkaufsliste“ | `myhome:typ=einkauf&artikel=[Text]&menge=[Zahl]&einheit=l` | „Nach Text fragen“ |
| 6 | „Vorrat eintragen“ | `myhome:typ=vorrat&produkt=[Text]&menge=[Zahl]` | „Nach Text fragen“ |
| 7 | „Zählerstand erfassen“ | `myhome:typ=zaehler&zaehler=Strom&stand=[Zahl]` | „Nach Zahl fragen“ |
| 8 | „Bestellung erfassen“ | `myhome:typ=bestellung&beschreibung=[Text]&haendler=[Text]&betrag=[Zahl]` | „Nach Text fragen“ |
| 9 | „Einkaufsliste öffnen“ | `myhome:typ=oeffnen&ziel=einkaufsliste` | – |
| 10 | „Backup erstellen“ | `myhome:typ=backup` | – (startet eine automatische, geprüfte Sicherung; „Neueste Sicherung in iCloud ablegen“ bleibt ein Tipp in der App) |
| 11 | „Dokument scannen“ | `myhome:typ=dokument` | – (öffnet Dokumente; Kamera startet nach Tipp) |
| 12 | „Ich bin zu Hause“ | `myhome:typ=anwesenheit&status=anwesend` | – |
| 13 | „Ich gehe“ | `myhome:typ=anwesenheit&status=abwesend` | – |
| 14 | „Szene Abend“ | `myhome:typ=szene&name=Abend` | – (Szenen der Sicherheitsklasse „hoch“ werden abgelehnt) |
| 15 | „MyHome, …“ (Diktat) | `myhome:typ=text&text=[Diktierter Text]` | Aktion „Text diktieren“ (Sprache Deutsch) |

Weitere Ziele für `typ=oeffnen&ziel=`: uebersicht, finanzen, einkaufsliste, aufgaben, kalender, vorraete, zaehler, smarthome, assistent, backup, erinnerungen, dokumente, waesche, putzen. Gerät schalten (nur Licht und Steckdose, nur simuliert bis F-HW-1): `myhome:typ=geraet&name=Stehlampe&aktion=an`.

Werte im Befehl mit Leerzeichen oder Umlauten bitte mit der Aktion **URL codieren** einsetzen. Beträge mit Komma oder Punkt (`12,50`).

## Siri und Sprache (11.4)
- Siri startet einen Kurzbefehl über seinen **Namen** („Hey Siri, Ausgabe erfassen“). Freie Sätze an Siri erreichen eine Web-App nicht direkt.
- Freie Sprache: Kurzbefehl 15 („Text diktieren“) oder in MyHome **+ → Sagen oder schreiben** mit dem Mikrofon der Tastatur. MyHome nutzt **keine** Spracherkennung im Browser (Web Speech sendet Audio an Apple-Server); die Auswertung ist eine lokale Regelerkennung.
- Erkannt werden u. a.: „12,50 € für Pizza ausgegeben“, „Einnahme 2500 Euro Gehalt“, „füge 2 Liter Milch zur Einkaufsliste hinzu“, „Termin morgen um 10 Uhr Zahnarzt“, „erinnere mich übermorgen an Müll“, „Stromzähler 12345,6“, „Öffne meine Einkaufsliste“, „Ich bin zu Hause“, „schalte die Stehlampe an“, „Szene Abend“, „mache ein Backup“. Zahlwörter (eins bis zwölf, zwanzig …) und Wochentage werden verstanden.
- Bei unsicherer Erkennung fragt MyHome „Was meinst du?“ mit Auswahl. Gespeichert wird immer erst nach Bestätigung. Die App-Sperre wird nie umgangen.

## NFC-Tags (11.6)
Web-Apps auf dem iPhone können NFC nicht lesen (kein Web NFC in Safari/WebKit). Ersatz über die Kurzbefehle-App:
1. In MyHome: **Einstellungen → NFC-Tags** → Name und Aktion wählen → „Tag anlegen“ → „Befehl kopieren“ (z. B. `myhome:typ=tag&id=k7m3p9q2xa`).
2. Kurzbefehle → **Automation → NFC** → Tag scannen → Aktionen: Text (Befehl) → In Zwischenablage kopieren → Mitteilung „MyHome öffnen“ (bzw. App öffnen).
3. Auf dem Tag steht **nur die Kennung** im Kurzbefehl, keine Daten. Die eigentliche Aktion liegt verschlüsselt in MyHome; ein fremdes Telefon kann mit dem Tag nichts anfangen.
4. Ohne Tag testen: „Simulieren“ in der Tag-Liste. Jede Ausführung steht im Verlauf (echt/simuliert).

## Anwesenheit und Standort (11.7)
- MyHome verfolgt den Standort **nicht dauerhaft**. Die Wohnung legen Sie einmalig fest („Hier ist meine Wohnung“, gerundet auf ca. 10 m); „Standort jetzt prüfen“ fragt die Position einmal ab und speichert sie nicht.
- Automatisch über iOS: Kurzbefehle → **Automation → Ankommen/Verlassen** (Ort = Ihre Wohnung) → Befehl 12 bzw. 13 über die Zwischenablage. Die Standortprüfung macht iOS, nicht MyHome.
- Schutz gegen Flattern: Verlassen erst nach 5 Minuten (einstellbar), Gegenmeldung verwirft eine ausstehende Änderung, Mindestabstand 10 Minuten zwischen Wechseln. Manuelle Meldungen gelten sofort.
- Automatisierungen können „beim Verlassen der Wohnung“ bzw. „beim Erreichen der Wohnung“ auslösen; Geräte der Klasse „hoch“ nie.
- Im Datenraum Simulation gibt es Knöpfe zum Simulieren.

## Prüfpunkte auf dem iPhone [UNVERIFIZIERT]
Siehe `docs/PRUEFLISTE-IPHONE-PHASE11.md`.
