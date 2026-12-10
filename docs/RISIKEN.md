# Risiken

Stand: 10.12.2026 (Phase 11 ergänzt R-17 bis R-20) · Bewertung: Eintritt (N/M/H) × Auswirkung (N/M/H)

| ID | Risiko | E | A | Maßnahme | Status |
|---|---|---|---|---|---|
| R-01 | **Projektordner liegt im Firmen-OneDrive auf einem Firmen-Laptop.** Private Daten/Code würden mit dem Arbeitgeber synchronisiert; mögliche Verstöße gegen IT-Richtlinien; Installationen evtl. eingeschränkt; `node_modules` bremst OneDrive-Sync. | H | H | Keine echten Daten im Projekt; vor Phase 1 Speicherort klären (privater Ordner außerhalb OneDrive oder privates Gerät), Arbeitgeber-Richtlinie prüfen. | akzeptiert 08.12.2026 (Ordner Neu97 bleibt); Regel: nur synthetische Daten |
| R-02 | iOS löscht PWA-Speicher (Speicherknappheit/Inaktivität). | M | H | persist(), automatische + manuelle Backups, Warnung bei fehlender Persistenz, Prüfung in Phase 1. | gemindert: persist auf dem iPhone gewährt; automatische Versionen seit 0.49.0 |
| R-03 | Fehlende lokale Benachrichtigungen in PWA → Fristen werden übersehen. | H | M | ICS-Kalender mit Alarmen, Dashboard-Hinweise, optional Web Push, Entscheidungspunkt nach Phase 4. | gemindert: Erinnerungszentrale + Kalender-Wecker (0.49.0); Push E-12 offen |
| R-04 | Apple ändert PWA-Unterstützung (vgl. EU-Kehrtwende 2024). | N | H | Capacitor-ready-Architektur, offenes Backup-Format. | beobachten |
| R-05 | Lieferkettenangriff über Hosting oder npm-Abhängigkeiten. | N | H | wenige Abhängigkeiten, Lockfile, Audit, CSP, 2FA, Update-Bestätigung. | geplant |
| R-06 | Verlust von Passphrase und Wiederherstellungsschlüssel. | N | H | Wiederherstellungsschlüssel ausdrucken, Bestätigung beim Einrichten, regelmäßige Erinnerung. | geplant |
| R-07 | WebAuthn-PRF auf dem konkreten iPhone/iOS nicht nutzbar. | N | M | Spike in Phase 1; Fallback Passphrase. | offen |
| R-08 | Leistung von SQLite-WASM/Verschlüsselung/OCR auf iPhone unzureichend. | M | M | Spikes, Messungen, ggf. Variante C. | offen |
| R-09 | Umfang (31 Module) übersteigt verfügbare Zeit; Motivationsverlust. | H | M | strikte Phasen, nutzbare Zwischenstände ab Phase 2, Module optional. | geplant |
| R-10 | Fehlberechnung von Fristen/Geld → falsche Entscheidungen. | M | H | Wertobjekte, eigenschaftsbasierte Tests, nachvollziehbare Herleitung, manuelle Korrektur. | geplant |
| R-11 | Smart-Home-Geräte nicht kompatibel/Cloud-abhängig. | M | M | Prüfung vor Kauf, Matter/Zigbee/lokale HA-Integrationen bevorzugen. | später |
| R-12 | Fehlsteuerung kritischer Geräte durch Automatisierung. | N | H | Sicherheitsklassen, Bestätigung, Konfliktprüfung, F-HW-Freigaben. | später |
| R-13 | Bank-CSV-Formate ändern sich. | H | N | Mapping-Profile, Vorschau, Fehlermeldungen. | Phase 2 |
| R-14 | Änderung der Origin (Domain/Hosting) macht lokale Daten unerreichbar. | M | H | Domain früh festlegen (E-04), Umzug nur über Backup/Restore. | offen |
| R-15 | Preise kostenloser Dienste ändern sich (z. B. Hosting, Backup, Tailscale). | M | N | Anbieter austauschbar (Adapter), offenes Format. | beobachten |
| R-17 | Befehle aus Kurzbefehlen/NFC über die Zwischenablage könnten von fremden Apps gelesen oder untergeschoben werden. | M | N | Befehle enthalten keine Geheimnisse; MyHome prüft streng, zeigt immer ein Formular und speichert nur nach Entsperren + Bestätigung (ADR-047). | Phase 11 |
| R-18 | Widget-Momentaufnahme und Kalender-Wecker liegen unverschlüsselt außerhalb der App. | M | M | Standard ohne Beträge und Namen; „ausführlich“ nur bewusst (ADR-046/051). | Phase 11 |
| R-19 | Automatische Sicherungen liegen im selben App-Speicher wie die Daten; bei Verlust des iPhones oder Löschen der Web-App sind sie mit weg. | M | H | Erinnerung an iCloud-Ablage nach 7 Tagen, Warnung im Assistenten (ADR-045). | Phase 11 |
| R-20 | Simulierte Rauch-/Wassermelder könnten als echter Schutz missverstanden werden. | N | H | Texte „ersetzt keinen zertifizierten Melder“, reale Melder nur über HA nach F-HW-1, nie Steuerung „hoch“ durch Regeln. | Phase 11 |
| R-16 | Entwicklungsumgebung (Node/Git) auf Firmengerät nicht installierbar. | M | H | vor Phase 1 prüfen (E-01). | offen |
