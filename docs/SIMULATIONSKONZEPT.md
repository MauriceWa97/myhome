# Simulationskonzept

Stand: 09.12.2026 · Status: **[EMPFEHLUNG]**, Teil Energie/Raumklima umgesetzt in 0.35.0 (ADR-034)

## 1. Grundsätze (bestätigte Anforderungen)
- Vollständig getrennte Testumgebung.
- Simulationsdaten gelangen **niemals unbemerkt** in Produktivdaten.
- Simulierte Geräte und Werte sind eindeutig gekennzeichnet.
- Reale Hardwaretests sind ein eigener Freigabeschritt.

## 2. Technische Trennung
| Ebene | Maßnahme |
|---|---|
| Speicher | eigener Datenraum `simulation` = eigene DB-Datei, eigener Schlüssel |
| Daten | Feld `is_simulated = 1` auf allen Datensätzen; Messwerte `source = 'simuliert'` |
| Adapter | Simulator-Adapter wird nur im Datenraum `simulation` registriert; im Produktivraum technisch nicht ladbar |
| UI | dauerhafter farbiger Banner „SIMULATION“, abweichende Akzentfarbe, Symbol an jedem Gerät/Wert |
| Backup | Simulationsraum wird nie in Produktiv-Backups aufgenommen; optional eigenes Simulations-Backup |
| Tests | automatisierter Test: Produktivraum enthält nie Datensätze mit `is_simulated = 1` |

Ausnahme mit Absicht: Eine **Simulationsvorschau im Produktivraum** (z. B. „Was würde diese Automatisierung tun?“) läuft als Trockenlauf ohne Speicherung.

## 3. Simulierbare Elemente
| Element | Modell |
|---|---|
| Wohnungen/Räume | Vorlagen (1-Zimmer, 2-Zimmer, 3-Zimmer) mit Flächen und Ausrichtung |
| Temperatur | Tagesgang + Heizleistung + Außentemperatur-Profil + Rauschen; reagiert auf Thermostat-Sollwert mit Verzögerung |
| Luftfeuchtigkeit | Grundwert, Anstieg bei Duschen/Kochen (Ereignisse), Abfall beim Lüften |
| Fenster | Zustand offen/geschlossen, beeinflusst Temperatur und Feuchte |
| Thermostate | Soll/Ist/Modus, Batteriestand |
| Licht/Steckdosen | Schaltzustand, Leistungsaufnahme |
| Strom | Grundlast + Geräteprofile (Waschmaschine, Kühlschrank) → Zählerstand |
| Wasser | Verbrauchsereignisse (Dusche, Waschmaschine) → Zählerstand |
| Saugroboter | Zustände (Docked, Cleaning, Returning, Error), Akku |
| Haushaltsgeräte | Programmlauf mit Restzeit, Fertig-Ereignis |
| Automatisierungen | Trockenlauf mit Zeitraffer |

## 4. Fehlerszenarien
Gerät nicht erreichbar, Verbindungsabbruch zu HA, verzögerte Antwort, Wert außerhalb Plausibilität (z. B. −40 °C im Wohnzimmer), eingefrorener Sensor (konstanter Wert), Sprung im Zählerstand, Zählerwechsel/Rücksetzung, leere Batterie, widersprüchliche Automatisierungen.

## 5. Steuerung
- Zeitraffer (1×, 60×, 3600×), Szenario-Dateien (JSON) mit festem Zufalls-Seed für reproduzierbare Tests.
- Szenarien werden auch in automatisierten Tests genutzt (gleicher Code).

## 6. Kennzeichnung von Werten in Produktivdaten
In Modulen 20–22 sind nur **manuell erfasste** und **gerätegemessene** Werte „Ist-Werte“. Prognosen und Schätzungen werden als solche beschriftet und nie als Messwert gespeichert (Anforderung Modul 21).
