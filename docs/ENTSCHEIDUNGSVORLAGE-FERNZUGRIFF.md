# Entscheidungsvorlage E-10: Fernzugriff auf Home Assistant

Stand: 09.12.2026 · Status: [OFFEN] – Entscheidung erst, wenn Home-Assistant-Hardware vorhanden ist (F-HW-1).

## 1. Ausgangslage
- MyHome läuft als PWA auf GitHub Pages, also über **HTTPS**. Der Browser blockiert aus einer HTTPS-Seite jede unverschlüsselte Verbindung (`ws://192.168.…`) als gemischten Inhalt. [BESTÄTIGT, im Adapter durch Test abgesichert: nur `https://`-Adressen werden angenommen]
- Home Assistant braucht deshalb **eine HTTPS-Adresse mit gültigem Zertifikat** – auch zu Hause im WLAN, nicht nur unterwegs.
- Die Content-Security-Policy von MyHome erlaubt heute keine Verbindung nach außen. Für die echte Verbindung muss `connect-src` um **genau diese eine Adresse** (`wss://…`) erweitert werden (Freigabe nötig, sicherheitsrelevant).
- Der Zugang erfolgt mit einem langlebigen Home-Assistant-Token. Ablage: [EMPFEHLUNG] verschlüsselt mit dem Datenschlüssel, nie im Klartext, nicht im Backup-Export lesbar.

## 2. Optionen

| Option | Kosten | Sicherheit | Aufwand | Bewertung |
|---|---|---|---|---|
| **A Tailscale mit „Serve“** (Home-Assistant-App „Tailscale“, MagicDNS + HTTPS-Zertifikate, Adresse `https://homeassistant.<tailnet>.ts.net`) | 0 € (Personal-Plan, bis 6 Nutzer, Geräte pro Nutzer unbegrenzt) | Nur Geräte im eigenen Tailnet erreichen HA; kein offener Port; gültiges Zertifikat | einmalig ca. 30 Min.; iPhone braucht die Tailscale-App (VPN aktiv) | **Empfehlung** |
| B Home Assistant Link (früher „Home Assistant Cloud“, Nabu Casa) | kostenpflichtiges Abo [UNVERIFIZIERT: genauer Preis in EUR] | öffentlich erreichbar über Nabu Casa, Anmeldung HA | gering | verstößt gegen „~0 € laufende Kosten“; nur mit Freigabe |
| C Portfreigabe + DynDNS + Let's Encrypt | 0 € | HA direkt aus dem Internet erreichbar – größte Angriffsfläche | hoch, Router nötig (Mietwohnung: oft nicht möglich) | nicht empfohlen |
| D Cloudflare Tunnel | 0 € | öffentlich, Verkehr läuft über Cloudflare (TLS wird dort beendet) | mittel; zusätzlich Cloudflare Access nötig | nicht empfohlen (Daten über Dritte) |
| E Tailscale „Funnel“ | 0 € | **öffentlich** im Internet | gering | ausdrücklich nicht verwenden |

Quellen: Tailscale-Blog „Remotely access Home Assistant“ (Juli 2026), Tailscale-Preisänderung (April 2026), Home-Assistant-Blog (Oktober 2026, Umbenennung in „Home Assistant Link“). Stand der Preise jeweils vor der Entscheidung erneut prüfen.

## 3. Empfehlung (Option A)
1. Auf dem HA-Gerät die App „Tailscale“ installieren, im Tailscale-Adminbereich MagicDNS und HTTPS-Zertifikate aktivieren.
2. In HA unter Einstellungen → System → Netzwerk → HTTP-Server „Trust X-Forwarded-For“ aktivieren und `127.0.0.1` als vertrauenswürdigen Proxy eintragen (ab HA 2026.8 in der Oberfläche).
3. In der Tailscale-App „Serve“ einschalten, **nicht** „Funnel“.
4. Tailscale-App auf dem iPhone installieren und anmelden.
5. In MyHome (nach Freigabe F-HW-1): Adresse `https://homeassistant.<tailnet>.ts.net` und Token eintragen; die CSP wird für `wss://homeassistant.<tailnet>.ts.net` geöffnet (neue Version nötig, weil die CSP Teil der ausgelieferten Seite ist).

Folgen:
- MyHome erreicht HA nur, wenn auf dem iPhone Tailscale verbunden ist – auch zu Hause. [ANNAHME] Mit „On Demand“ in der Tailscale-App bleibt das dauerhaft an.
- Die Adresse des Tailnets steht danach in der öffentlich ausgelieferten CSP. Sie ist ohne Tailnet-Zugang nicht erreichbar, verrät aber den Tailnet-Namen. [EMPFEHLUNG] einen neutralen Tailnet-Namen wählen.
- [UNVERIFIZIERT] Ob HA WebSocket-Verbindungen von der Herkunft `https://mauricewa97.github.io` ohne weitere Einstellung annimmt, wird beim ersten echten Test geprüft.

## 4. Zu entscheiden
- E-10: Option A (Empfehlung) oder eine andere Option.
- Zusammen mit F-HW-1: CSP-Öffnung für genau eine HA-Adresse und Ablage des Tokens.
