# Smart-Home-Konzept

Stand: 08.12.2026 · Status: **[EMPFEHLUNG]** · Reale Geräte: noch keine vorhanden.

## 1. Zielbild
```
iPhone (MyHome)
  └─ Smart-Home-Port
       ├─ Adapter „Home Assistant“  ──HTTPS/WSS──> Home Assistant (in der Wohnung)
       │                                              ├─ Zigbee/Thread/Matter/WLAN-Geräte
       │                                              └─ Hersteller-Integrationen
       ├─ Adapter „Simulator“ (nur Simulationsraum)
       └─ Adapter „Direkt“ (später, optional, je Hersteller geprüft)
```
Home Assistant ist die bevorzugte Zentrale. MyHome steuert über HA und ersetzt HA nicht. Komplexe, zeitkritische Automatisierungen sollten in HA laufen (läuft 24/7), MyHome-Regeln eignen sich für Hinweise und app-nahe Aktionen.

## 2. Einheitliches Gerätemodell
- `device`: Wohnung, Raum, optional Inventar-Gegenstand, Adapter, externe ID, Verfügbarkeit.
- **Fähigkeiten (Capabilities)** statt Gerätetypen: `switch`, `dimmer`, `color`, `thermostat` (Soll/Ist/Modus), `sensor.temperature`, `sensor.humidity`, `contact` (Fenster/Tür), `power_meter`, `energy_meter`, `water_meter`, `vacuum`, `appliance_state`, `media_player`.
- Abbildung HA-Entitäten → Capabilities über Domain (`light`, `switch`, `climate`, `binary_sensor`, `sensor` mit `device_class`, `vacuum`, `media_player`).
- Jede Fähigkeit hat eine Sicherheitsklasse (siehe SICHERHEITSKONZEPT.md §9).

## 3. Home-Assistant-Anbindung
- WebSocket-API (`/api/websocket`) für Status-Abonnements und Dienstaufrufe; REST als Fallback.
- Authentifizierung: langlebiges Zugriffstoken eines eingeschränkten HA-Benutzers (oder OAuth-Flow von HA, Prüfung in Phase 8).
- **PWA-Bedingung:** HA muss per HTTPS mit gültigem Zertifikat erreichbar sein (sonst blockiert Safari die Verbindung aus einer HTTPS-Seite) und `http.cors_allowed_origins` muss die MyHome-Adresse enthalten. [ANNAHME, technisch üblich; in Phase 8 mit echter Instanz testen]
- Verbindungsverwaltung: automatische Wiederverbindung mit Backoff, Statusanzeige „verbunden / getrennt / veraltet seit …“.

## 4. Fernzugriff (Optionen)
| Option | Kosten | Sicherheit | Anmerkung |
|---|---|---|---|
| **Tailscale** (WireGuard-basiertes VPN, HA-Add-on vorhanden) | 0 € (Personal-Plan, bis 6 Nutzer seit 04/2026) [VERIFIZIERT] | sehr gut, keine offenen Ports | iPhone-App muss verbunden sein; HTTPS-Zertifikate über Tailscale möglich → passt zur PWA |
| WireGuard selbst (Router/HA-Add-on) | 0 € | sehr gut | mehr Einrichtung, braucht ggf. öffentliche IP/DynDNS |
| Home Assistant Link (früher „Home Assistant Cloud“/Nabu Casa) | kostenpflichtig, ca. 7,50 €/Monat [UNVERIFIZIERT] | gut | einfach; nur nach Freigabe |
| Cloudflare Tunnel | 0 € | gut, aber Daten laufen über Cloudflare; Zugriffsschutz nötig | Alternative |
| Portfreigabe am Router | 0 € | **nicht empfohlen** | ausgeschlossen |

**Empfehlung:** Tailscale (0 €), Entscheidung erst in Phase 8 mit realer Hardware (E-10).

## 5. Hardware (optional, nicht verpflichtend)
Für den späteren Betrieb von HA wird Hardware in der Wohnung benötigt (z. B. Raspberry Pi 5, Mini-PC oder Home Assistant Green). Kosten siehe KOSTENUEBERSICHT.md. MyHome ist ohne diese Hardware voll nutzbar (alle Nicht-Smart-Home-Module, Simulationsmodus).

## 6. Gerätekompatibilität
Kompatibilität wird nie vorausgesetzt. Für jedes geplante Gerät wird vor dem Kauf geprüft: Protokoll (Matter/Thread, Zigbee, WLAN), offizielle HA-Integration (lokal vs. Cloud), Datenschutz, Funktionsumfang. Ergebnis wird in der Wunschliste beim Gerät hinterlegt.

## 7. Automatisierungen (Modul 24)
- Modell: Auslöser (Zeit, Zustand, Schwellwert, Anwesenheit, NFC/Kurzbefehl-Aufruf), Bedingungen, Aktionen, Sicherheitsklasse.
- Konfliktprüfung vor Aktivierung: gleiche Fähigkeit mit gegensätzlichen Aktionen bei überlappenden Auslösern → Warnung, Prioritätsregel nötig.
- Schleifenschutz (max. Auslösungen pro Minute), Trockenlauf im Simulator, Ausführungshistorie mit Ergebnis.
- Ausführungsort: PWA kann im Hintergrund nichts ausführen. Zeit- und zustandsbasierte Automatisierungen werden daher **in Home Assistant angelegt** (MyHome erstellt/verwaltet sie über die HA-API, Prüfung Phase 8) oder laufen nur bei geöffneter App. Standort/NFC über iOS-Kurzbefehle, die eine MyHome-URL öffnen oder direkt HA ansprechen.

## 8. Freigabepunkte
- F-HW-1: Verbindung zu realer HA-Instanz (nur lesen).
- F-HW-2: Steuerung unkritischer Geräte.
- F-HW-3: Steuerung sicherheitskritischer Geräte (Heizung aus, Schlösser, Ventile) – einzeln.
