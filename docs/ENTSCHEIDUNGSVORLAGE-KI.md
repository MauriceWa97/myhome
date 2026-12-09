# Entscheidungsvorlage E-16: Optionale KI-Schnittstelle im Assistenten

Stand: 09.12.2026 · Status: [BESTÄTIGT] 09.12.2026 entschieden: **Option A, vorerst keine KI**. Nichts davon ist gebaut; eine spätere KI-Anbindung braucht eine neue Freigabe.

## 1. Ausgangslage
- Der Assistent arbeitet seit 0.40.0 bis 0.42.0 **nur mit festen Regeln auf dem iPhone** (54 Regeln über alle Module, Wochenrückblick). Jede Meldung zeigt Begründung, Datenpunkte und nächsten Schritt. Es verlässt kein Byte das Gerät. [BESTÄTIGT]
- Eine KI könnte darüber hinaus: Fragen in eigenen Worten beantworten („Was habe ich im Herbst für Strom bezahlt?“), Hinweise ausführlicher erklären, Rezeptideen aus dem Vorrat vorschlagen, Belege/Dokumente zusammenfassen.
- Regeln aus `docs/SICHERHEITSKONZEPT.md` §8: Standard „aus“, Zustimmung pro Kategorie, Finanzen/Dokumente/Personendaten standardmäßig ausgeschlossen, Vorschau vor dem Senden, Protokoll jeder Übertragung.

## 2. Optionen

| Option | Laufende Kosten | Datenschutz | Qualität (Deutsch) | Aufwand | Bewertung |
|---|---|---|---|---|---|
| **A Keine KI** (Regeln wie heute) | 0 € | nichts verlässt das Gerät | – (Regeln decken die geplanten Fälle ab) | 0 | **Empfehlung für jetzt** |
| **B Eigener API-Schlüssel bei Anthropic** (Claude Haiku 5.5, direkt vom iPhone) | nutzungsabhängig, bei typischer Nutzung Cent-Beträge pro Monat (siehe 3.) | gesendete Daten liegen beim Anbieter, Löschung nach 30 Tagen; markierte Anfragen bis 2 Jahre | gut | 2–3 Sitzungen | sinnvoll, wenn Sie Fragen in eigenen Worten wirklich nutzen möchten |
| C Lokales Sprachmodell im Browser (WebLLM / transformers.js über WebGPU) | 0 € | nichts verlässt das Gerät | kleine Modelle (1–3 Mrd. Parameter) schwach auf Deutsch | 2–4 Sitzungen | [UNVERIFIZIERT] auf dem iPhone: Download 1–2 GB, Speichergrenzen von Safari, Akku; nur als Experiment |
| D Apple Intelligence (Foundation Models auf dem Gerät) | 0 € | auf dem Gerät | gut für kurze Aufgaben | erfordert native App (Capacitor + Swift-Plugin) | widerspricht E-14 (PWA bleibt); erst mit Phase 10 Variante C denkbar |

## 3. Option B im Detail (falls gewünscht)
- **Schlüssel:** Sie legen selbst ein Konto in der Anthropic Console an, laden Guthaben auf und setzen dort ein **monatliches Ausgabelimit** (z. B. 2 €). Der Schlüssel wird in MyHome **mit dem Datenschlüssel verschlüsselt** gespeichert, nie im Klartext, nicht im Repository. Wer den Schlüssel kennt, kann auf Ihre Kosten Anfragen stellen; deshalb begrenztes Limit und eigener Schlüssel nur für MyHome.
- **Verbindung:** direkt vom iPhone zu `api.anthropic.com`, ohne eigenen Server. Die CSP wird für genau diese Adresse geöffnet (neue Version). [UNVERIFIZIERT] Direktaufrufe aus dem Browser erfordern einen ausdrücklichen Kopfzeilen-Schalter des Anbieters; das wird beim Bau gegen die aktuelle Dokumentation geprüft.
- **Kosten** (Preisliste Anthropic, Stand 09.12.2026, USD je 1 Mio. Token): Claude Haiku 5.5 0,10 $ Eingabe / 0,50 $ Ausgabe bis 100.000 Token je Anfrage (darüber 0,50 $ / 2,50 $); Sonnet 5.5 2 $ / 10 $. Beispiel: eine Frage mit 3.000 Token Kontext und 500 Token Antwort kostet mit Haiku 5.5 etwa 0,00055 $; 200 Fragen im Monat ≈ 0,11 $. [ANNAHME: Nutzungsumfang] Preise vor dem Bau erneut prüfen.
- **Datenaufbewahrung beim Anbieter:** API-Ein- und Ausgaben werden standardmäßig nach 30 Tagen gelöscht; bei automatisch markierten Anfragen bis zu 2 Jahre; Zero Data Retention gibt es nur für Organisationen über den Vertrieb. Training mit Ihren Daten nur mit ausdrücklicher Erlaubnis. [BESTÄTIGT laut Anbieterseiten 09.12.2026]
- **Zustimmung pro Kategorie** (alle standardmäßig aus): Haushalt (Vorräte, Rezepte, Putzen), Energie (Verbrauchssummen), Organisation (Aufgaben ohne Notizen), Wohnung (Inventar ohne Seriennummern), Finanzen (nur Summen je Kategorie, nie Gegenparteien/IBAN/Verwendungszweck), Dokumente (nie automatisch; nur einzeln ausgewählt).
- **Vorschau:** vor jedem Senden zeigt MyHome den vollständigen Text, der rausgeht; erst „Senden“ überträgt. Namen, IBAN, Adressen, Vertragsnummern werden vorher durch Platzhalter ersetzt.
- **Protokoll:** jede Übertragung mit Zeitpunkt, Kategorie, Zeichenzahl und Kosten (ohne Inhalt) unter Einstellungen → Datenschutz.
- **Nie:** Simulationsdaten vermischen, automatisch im Hintergrund senden, Geräte schalten oder Buchungen anlegen aufgrund einer KI-Antwort (nur Vorschläge, die Sie bestätigen).
- Ohne Netz oder ohne Schlüssel funktioniert der Assistent unverändert mit Regeln.

## 4. Empfehlung
**Option A jetzt.** Die Regeln decken die im Plan genannten Fälle ab, kosten nichts und senden nichts. Option B ist so vorbereitet, dass sie später ohne Umbau ergänzt werden kann (Hinweise haben bereits strukturierte Datenpunkte, die sich gezielt und minimal übergeben lassen). Option C erst prüfen, wenn kleine lokale Modelle auf Deutsch deutlich besser werden; D nur zusammen mit einer nativen App.

## 5. Zu entscheiden
- E-16: A (keine KI), B (eigener Schlüssel, Haiku 5.5, Kategorien wie oben) oder C (lokales Experiment).

Quellen: Anthropic-Preisliste (platform.claude.com/docs/en/about-claude/pricing), „API and data retention“ (platform.claude.com/docs/en/manage-claude/api-and-data-retention), Anthropic Privacy Center „How long do you store my organization's data“, web.dev „WebGPU is now supported in major browsers“ (25.11.2025: WebGPU in Safari 26 auf iOS 26).
