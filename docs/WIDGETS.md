# Widgets (Phase 11.5)

Stand: 10.12.2026 · ab App-Version 0.49.0

## Was technisch geht
- [BESTÄTIGT] Echte Home- oder Sperrbildschirm-Widgets brauchen WidgetKit und damit eine **native App** (Apple-Developer-Konto, Freigabepflicht). Eine Web-App kann keine Widgets anlegen.
- MyHome liefert deshalb **keine echten Widgets**, sondern:
  1. **Datenschnittstelle `myhome-widget/1`** (`src/core/widgetData.ts`): eine kleine JSON-Momentaufnahme je Bereich (Finanzen, Heute, Haushalt, Zuhause, Schnellzugriff). Eine spätere native Begleit-App kann sie über eine App Group lesen.
  2. **Ersatz A – Kurzbefehle-Widget** (Schnellzugriff): Kurzbefehle aus `docs/KURZBEFEHLE.md` in einen Ordner legen und das Widget „Kurzbefehle“ auf den Home-Bildschirm setzen. Zeigt keine Daten, nur Knöpfe.
  3. **Ersatz B – Momentaufnahme-Datei**: Einstellungen → Widgets → „Momentaufnahme sichern“ legt `myhome-widget.json` in iCloud Drive ab. Eine Widget-App wie Scriptable kann sie anzeigen. Die Datei **aktualisiert sich nicht von selbst** (eine Web-App läuft nicht im Hintergrund); sie zeigt „Stand …“.

## Datenschutz
- Standard: **„Ohne Beträge und Namen“** – keine Beträge, keine Aufgaben-/Termintitel, keine Artikel; nur Zustände und Anzahlen („Budget: im Rahmen“, „2 Aufgaben heute“).
- „Ausführlich“ nur bewusst wählen; nicht für Sperrbildschirm-Widgets verwenden.
- Die JSON-Datei ist **nicht verschlüsselt** (die Widget-App muss sie lesen können). Deshalb ist „neutral“ voreingestellt.

## Vorlage für Scriptable (Ersatz B) [UNVERIFIZIERT auf dem iPhone]
```js
// MyHome-Momentaufnahme anzeigen (Datei in iCloud Drive/Scriptable ablegen)
const fm = FileManager.iCloud();
const path = fm.joinPath(fm.documentsDirectory(), 'myhome-widget.json');
await fm.downloadFileFromiCloud(path);
const s = JSON.parse(fm.readString(path));
const w = new ListWidget();
w.backgroundColor = new Color('#0b0d10');
const pick = args.widgetParameter || 'organisation'; // finanzen | organisation | haushalt | smarthome
const box = s[pick];
const t = w.addText(box ? box.title : 'MyHome'); t.font = Font.boldSystemFont(14); t.textColor = Color.white();
for (const line of (box ? box.lines : []).slice(0, 4)) { const l = w.addText(line); l.font = Font.systemFont(12); l.textColor = new Color('#c9d1d9'); }
const n = w.addText(s.note); n.font = Font.systemFont(9); n.textColor = Color.gray();
Script.setWidget(w); Script.complete();
```
Scriptable ist eine kostenlose App eines Drittanbieters; sie liest nur die von Ihnen abgelegte Datei. Installation nur, wenn Sie das möchten.
