# Entscheidungsvorlage Texterkennung (OCR) für Dokumente

Stand: 09.12.2026 · Arbeitspaket 3.4 · Status: **[OFFEN] – Freigabe durch den Auftraggeber nötig** (Technologiewahl)

## Ziel
Text aus fotografierten Belegen und gescannten PDFs erkennen, damit die Volltextsuche (Händler, Beträge, Seriennummern) ohne Abtippen funktioniert. Bedingungen: nur lokal auf dem iPhone, keine Übertragung an Dienste, 0 € laufende Kosten, strikte CSP (keine CDNs).

## Heute schon möglich (ohne neue Bibliothek)
- iOS „Live Text“: Text im Foto bzw. in der Vorschau markieren, kopieren und in „Stichworte für die Suche“ einfügen. Kostenlos, sehr gute Erkennung, aber Handarbeit.

## Optionen

| | A: Ohne OCR-Bibliothek | B: Tesseract.js, lokal, auf Abruf | C: tesseract-wasm | D: Später nativ (Vision/VisionKit) | E: Cloud-OCR |
|---|---|---|---|---|---|
| Lizenz | – | Apache-2.0 (Sprachdaten MIT) | BSD-2-Clause | Apple-Systemfunktion | Anbieter |
| Version (npm, 09.12.2026) | – | tesseract.js 7.0.0, Kern 6.1.2 | 0.11.0 | – | – |
| Zusätzlicher Speicher | 0 | ca. 3–6 MB Programm + ca. 1,5–4 MB deutsche Sprachdaten, nur nach erstem Gebrauch geladen [UNVERIFIZIERT, Messung im Spike] | ca. 2–4 MB + Sprachdaten [UNVERIFIZIERT] | 0 | 0 |
| Datenschutz | lokal | lokal | lokal | lokal | **Daten verlassen das Gerät** |
| Erkennungsqualität Kassenbons | – (Live Text: sehr gut, manuell) | mittel, abhängig von Licht/Schärfe [ANNAHME] | wie B (gleiche Engine) | sehr gut | sehr gut |
| Dauer je Seite auf dem iPhone | – | einige Sekunden [UNVERIFIZIERT] | ähnlich B | < 1 s | Netz |
| Pflege | – | aktiv, verbreitet | kleiner, weniger verbreitet | Apple | – |
| Kosten | 0 € | 0 € | 0 € | erfordert native App (E-03: 99 €/Jahr) | meist kostenpflichtig |
| Passt zu den Regeln | ja | ja (selbst gehostet, keine CDN) | ja | erst nach E-03 | **nein** (Regel 13) |

## Empfehlung [EMPFEHLUNG]
**Option B**: Tesseract.js selbst gehostet einbinden, aber nur auf Knopfdruck („Text erkennen“) und erst dann geladen. Erkannter Text landet im Feld „Stichworte für die Suche“ und kann vor dem Speichern korrigiert werden. Kein Hintergrundlauf, keine Netzverbindung außer zum eigenen Hosting beim ersten Laden.

Umfang nach Freigabe: Einbindung als eigener Programmteil mit Ladeanzeige, Messung von Größe, Dauer und Erkennungsquote an 10 synthetischen Belegen, Ergebnis in der Technik-Diagnose. Fällt die Messung auf dem iPhone schlecht aus (z. B. > 15 s je Seite), wird der Knopf wieder entfernt und es bleibt bei Option A.

Option D wird bei einer späteren nativen App (Capacitor) neu bewertet.

## Risiken
- Speicherbedarf beim Erkennen großer Fotos; Gegenmaßnahme: Erkennung auf das verkleinerte Foto (2400 px) beschränken.
- Erkennung fehlerhaft → Text immer editierbar, nie automatisch für Beträge oder Fristen verwendet.
