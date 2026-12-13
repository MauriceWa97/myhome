import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Listet alle OPFS-Dateien mit ihren ersten Bytes (Prüfung: nichts unverschlüsselt). */
async function opfsFiles(page: Page) {
  return page.evaluate(async () => {
    const out: { path: string; head: string; size: number }[] = [];
    async function walk(dir: FileSystemDirectoryHandle, prefix: string) {
      for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
        else {
          const f = await (h as FileSystemFileHandle).getFile();
          const b = new Uint8Array(await f.arrayBuffer());
          out.push({ path: prefix + name, size: b.length, head: new TextDecoder().decode(b.subarray(0, 15)) });
        }
      }
    }
    await walk(await navigator.storage.getDirectory(), '');
    return out;
  });
}

test('Einrichtung, Aufgabe, Suche, Papierkorb, Backup, Sperre, Simulation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Einrichten' }).click();
  await page.getByLabel('Passphrase', { exact: true }).fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByLabel('Wiederholen').fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByRole('button', { name: 'Weiter' }).click();
  const recovery = (await page.getByLabel('Wiederherstellungsschlüssel').textContent({ timeout: 30_000 }))!;
  expect(recovery).toMatch(/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Später' }).click();

  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
  await expect(page.getByText('Noch kein Backup erstellt')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/01-uebersicht.png' });

  // Schnellerfassung
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByLabel('Was ist zu tun?').fill('Kündigung Fitnessstudio prüfen');
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.tile').getByText('Kündigung Fitnessstudio prüfen')).toBeVisible();

  // Suche
  await page.getByRole('button', { name: 'Suchen' }).click();
  await page.getByLabel('Suchbegriff').fill('kundig');
  await expect(page.getByRole('dialog').getByText('Kündigung Fitnessstudio prüfen')).toBeVisible();
  await page.keyboard.press('Escape');

  // Papierkorb
  await page.getByRole('button', { name: 'Alle anzeigen' }).click();
  await page.getByText('Kündigung Fitnessstudio prüfen').click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await page.getByRole('button', { name: 'In den Papierkorb' }).click();
  await expect(page.getByText('Keine Aufgaben.')).toBeVisible();
  await page.getByRole('button', { name: 'Übersicht' }).click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /Papierkorb/ }).click();
  await expect(page.getByText('Kündigung Fitnessstudio prüfen')).toBeVisible();
  await page.getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
  await expect(page.getByText('Der Papierkorb ist leer.')).toBeVisible();

  // Backup (Download im Desktop-Browser)
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: /Backup & Wiederherstellung/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Backup jetzt erstellen' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/\.myhome-backup$/);
  await expect(page.getByText(/MyHome-Backup_/).first()).toBeVisible();
  // Automatische Sicherung (11.1): lokal, verschlüsselt, geprüft; Ablage in iCloud per Teilen-Blatt
  await page.getByRole('button', { name: 'Jetzt automatisch sichern' }).click();
  await expect(page.getByText(/Sicherung erstellt und geprüft/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('auto-version').first().getByText('geprüft')).toBeVisible();
  await page.getByRole('button', { name: 'Wöchentlich' }).click();
  await expect(page.getByRole('button', { name: 'Wöchentlich' })).toHaveAttribute('aria-pressed', 'true');
  const dl2 = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Neueste Sicherung in iCloud ablegen' }).click();
  expect((await dl2).suggestedFilename()).toMatch(/\.myhome-backup$/);
  await expect(page.getByTestId('auto-version').first().getByText(/in iCloud abgelegt/)).toBeVisible();
  await page.screenshot({ path: 'e2e-out/03b-backup-automatik.png' });

  // Module deaktivieren → Tab verschwindet
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: /^Module/ }).click();
  for (const name of ['Reinigung', 'Wäsche', 'Vorräte', 'Einkaufsliste', 'Kochbuch']) await page.getByRole('checkbox', { name }).uncheck();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Haushalt' })).toHaveCount(0);

  // Simulation
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: /Datenraum/ }).click();
  await page.getByRole('button', { name: 'Simulationsraum öffnen' }).click();
  await page.getByRole('button', { name: 'Wechseln', exact: true }).click();
  await expect(page.getByText('SIMULATION – keine persönlichen Daten')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/02-simulation.png' });
  await page.getByRole('button', { name: 'Zu persönlichen Daten wechseln' }).click();
  await page.getByRole('button', { name: 'Wechseln', exact: true }).click();
  await expect(page.getByText('SIMULATION – keine persönlichen Daten')).toHaveCount(0);

  // Sperren und mit Wiederherstellungsschlüssel entsperren; nach Neuladen bleiben Daten erhalten
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: /Sicherheit/ }).click();
  await page.getByRole('button', { name: 'Jetzt sperren' }).click();
  await expect(page.getByText('MyHome ist gesperrt')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Wiederherstellungsschlüssel nutzen/ }).click();
  await page.getByLabel('Wiederherstellungsschlüssel').fill(recovery.toLowerCase());
  await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Haushalt' })).toHaveCount(0);
  await expect(page.locator('.tile').getByText('Kündigung Fitnessstudio prüfen')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/03-nach-entsperren.png' });

  // Vollverschlüsselung: keine unverschlüsselte SQLite-Datei im privaten Dateisystem
  const files = await opfsFiles(page);
  expect(files.some((f) => f.path === 'myhome/produktiv.a.db.enc' || f.path === 'myhome/produktiv.b.db.enc')).toBe(true);
  expect(files.some((f) => f.path.startsWith('myhome/simulation.'))).toBe(true);
  expect(files.filter((f) => f.head.startsWith('SQLite format'))).toEqual([]);
  expect(files.filter((f) => f.path.endsWith('.enc')).every((f) => f.head.startsWith('MYHOMEDB'))).toBe(true);
  const autos = files.filter((f) => f.path.includes('autobackup/'));
  expect(autos.length).toBeGreaterThan(0);
  expect(autos.every((f) => f.head.startsWith('MYHOMEBK'))).toBe(true);
  expect(errors).toEqual([]);
});

test('falsche Passphrase wird abgelehnt', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Einrichten' }).click();
  await page.getByLabel('Passphrase', { exact: true }).fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByLabel('Wiederholen').fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('checkbox').check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Später' }).click();
  await page.reload();
  await page.getByLabel('Passphrase').fill('falsche passphrase hier');
  await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
  await expect(page.getByText('Passphrase ist falsch.')).toBeVisible();
  await page.getByLabel('Passphrase').fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
});

// Übernahme aus Version 0.1 (unverschlüsselt). Benötigt den alten Build unter dist/_legacy
// (siehe docs/TESTKONZEPT.md); fehlt er, wird der Test übersprungen.
test('Altbestand aus 0.1 wird verschlüsselt übernommen', async ({ page }) => {
  test.skip(!existsSync('dist/_legacy/index.html'), 'alter Build fehlt');
  await page.goto('/_legacy/');
  await page.getByRole('button', { name: 'Einrichten' }).click();
  await page.getByLabel('Passphrase', { exact: true }).fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByLabel('Wiederholen').fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('checkbox').check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Später' }).click();
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByLabel('Was ist zu tun?').fill('Alte Aufgabe aus Version 0.1');
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.tile').getByText('Alte Aufgabe aus Version 0.1')).toBeVisible();
  const before = await opfsFiles(page);
  expect(before.some((f) => f.path.startsWith('.myhome-pool/'))).toBe(true);
  // alte Service-Worker/Worker-Handles freigeben
  await page.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); });
  await page.goto('about:blank');

  await page.goto('/');
  await page.getByLabel('Passphrase').fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
  await expect(page.locator('.tile').getByText('Alte Aufgabe aus Version 0.1')).toBeVisible();
  const after = await opfsFiles(page);
  expect(after.filter((f) => f.path.startsWith('.myhome-pool') || f.path.startsWith('snapshots/'))).toEqual([]);
  expect(after.filter((f) => f.head.startsWith('SQLite format'))).toEqual([]);

  // nach Neuladen weiterhin entsperrbar (Schlüsselbund-Datei)
  await page.reload();
  await page.getByLabel('Passphrase').fill('Kaffee Fahrrad Wolke Tisch');
  await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
  await expect(page.locator('.tile').getByText('Alte Aufgabe aus Version 0.1')).toBeVisible();
});

async function setup(page: Page, pass: string) {
  await page.getByRole('button', { name: 'Einrichten' }).click();
  await page.getByLabel('Passphrase', { exact: true }).fill(pass);
  await page.getByLabel('Wiederholen').fill(pass);
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('checkbox').check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Später' }).click();
}

test('Wiederherstellung auf einer neuen Einrichtung stellt Schlüssel um', async ({ page }, info) => {
  await page.goto('/');
  await setup(page, 'Erste Einrichtung Passphrase');
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByLabel('Was ist zu tun?').fill('Aufgabe aus dem Backup');
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  // Dokument, das mit ins Backup muss
  await page.getByRole('button', { name: 'Dokumente', exact: true }).click();
  const docChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei wählen' }).click();
  await (await docChooser).setFiles({ name: 'notiz.txt', mimeType: 'text/plain', buffer: Buffer.from('Inhalt aus dem Backup 4711') });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Inhalt aus dem Backup 4711')).toBeVisible();
  await page.getByRole('button', { name: 'Dokumente' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /Backup & Wiederherstellung/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Backup jetzt erstellen' }).click();
  // Pfad ohne Umlaute (Chrome überträgt sonst keine Datei an das Eingabefeld)
  const backupPath = join(tmpdir(), `myhome-e2e-${info.workerIndex}.myhome-backup`);
  await (await dl).saveAs(backupPath);

  // Gerät „zurücksetzen“ und neu einrichten (anderes Hauptgeheimnis); App vorher verlassen,
  // damit kein Worker mehr Dateien geöffnet hat.
  await page.goto('/manifest.webmanifest');
  await page.evaluate(async () => {
    localStorage.clear();
    const root = await navigator.storage.getDirectory();
    for await (const [name] of (root as unknown as { entries(): AsyncIterable<[string]> }).entries()) await root.removeEntry(name, { recursive: true });
  });
  await page.goto('/');
  await setup(page, 'Zweite Einrichtung Passphrase');
  await expect(page.locator('.tile').getByText('Aufgabe aus dem Backup')).toHaveCount(0);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /Backup & Wiederherstellung/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Aus Backup wiederherstellen' }).click();
  await (await chooser).setFiles(backupPath);
  await page.getByLabel('Schlüssel', { exact: true }).fill('Erste Einrichtung Passphrase');
  await page.getByRole('checkbox', { name: /Aktuelle Daten/ }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
  await expect(page.getByText('Wiederherstellung abgeschlossen', { exact: false })).toBeVisible({ timeout: 30_000 });

  // Nach Neuladen gilt die Passphrase des Backups
  await page.reload();
  await page.getByLabel('Passphrase').fill('Zweite Einrichtung Passphrase');
  await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
  await expect(page.getByText('Passphrase ist falsch.')).toBeVisible();
  await page.getByLabel('Passphrase').fill('Erste Einrichtung Passphrase');
  await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
  await expect(page.locator('.tile').getByText('Aufgabe aus dem Backup')).toBeVisible();
  await page.getByRole('button', { name: 'Dokumente', exact: true }).click();
  await page.getByRole('button', { name: /^notiz/ }).click();
  await expect(page.getByText('Inhalt aus dem Backup 4711')).toBeVisible();
});

test('Haushaltsbuch: Konten, Ausgabe per Schnellerfassung, Umbuchung, geplante Buchung', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Haushaltsbuch Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByLabel('Anfangssaldo in €').fill('1.000,00');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Tagesgeld');
  await page.getByLabel('Kontoart').selectOption('spar');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: /^Tagesgeld Sparkonto/ })).toBeVisible();

  // Ausgabe über die Schnellerfassung
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByRole('tab', { name: 'Ausgabe' }).click();
  await page.getByLabel('Betrag in €').fill('45,99');
  await page.getByLabel('Empfänger').fill('Supermarkt');
  await page.getByLabel('Konto').selectOption({ label: 'Girokonto' });
  await page.getByRole('button', { name: 'Speichern' }).click();

  // Umbuchung
  await page.getByRole('button', { name: 'Umbuchung' }).click();
  await page.getByLabel('Betrag in €').fill('300');
  await page.getByRole('button', { name: 'Speichern' }).click();

  await expect(page.getByRole('button', { name: 'Girokonto Girokonto 654,01 €' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tagesgeld Sparkonto 300,00 €' })).toBeVisible();
  await expect(page.getByText('−45,99 €').first()).toBeVisible();

  // Geplante Miete im Konto, Stand mit Planung
  await page.getByRole('button', { name: /^Girokonto Girokonto/ }).click();
  await page.getByRole('button', { name: 'Buchung', exact: true }).click();
  await page.getByLabel('Betrag in €').fill('800');
  await page.getByLabel('Empfänger').fill('Vermieter');
  await page.getByRole('radio', { name: 'Geplant' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByLabel('Kontostand')).toHaveText('654,01 €');
  await expect(page.getByText('mit geplanten Buchungen: −145,99 €')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/04-konto.png' });
  await page.getByText('Vermieter').click();
  await page.getByRole('button', { name: 'Als gebucht markieren' }).click();
  await expect(page.getByLabel('Kontostand')).toHaveText('−145,99 €');

  // Umbuchung löschen → beide Seiten weg
  await page.getByText('Umbuchung an Tagesgeld').click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByLabel('Kontostand')).toHaveText('154,01 €');
  await page.getByRole('button', { name: 'Konten' }).click();
  await expect(page.getByRole('button', { name: 'Tagesgeld Sparkonto 0,00 €' })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/05-haushaltsbuch.png' });
  expect(errors).toEqual([]);
});

test('Kategorien: manuell zuordnen, Regel lernen, automatisch mit Begründung', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Kategorien Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByRole('button', { name: 'Speichern' }).click();

  await page.getByRole('button', { name: 'Buchung', exact: true }).click();
  await page.getByLabel('Betrag in €').fill('23,45');
  await page.getByLabel('Empfänger').fill('REWE');
  await page.getByLabel('Kategorie').selectOption({ label: 'Lebensmittel' });
  await page.getByText('Künftig „REWE“ automatisch so zuordnen').click();
  await page.getByRole('button', { name: 'Speichern' }).click();

  await page.getByRole('button', { name: 'Buchung', exact: true }).click();
  await page.getByLabel('Betrag in €').fill('6,55');
  await page.getByLabel('Empfänger').fill('Rewe City Berlin');
  await expect(page.getByRole('option', { name: 'Automatisch: Lebensmittel' })).toBeAttached();
  await expect(page.getByText(/Warum\? Regel: Empfänger\/Auftraggeber enthält „REWE“/)).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();

  const section = page.locator('section', { hasText: 'Ausgaben nach Kategorie' });
  await expect(section.getByRole('row').or(section.locator('.row')).filter({ hasText: 'Lebensmittel' })).toContainText('2 Buchungen');
  await expect(section.locator('.row').filter({ hasText: 'Lebensmittel' })).toContainText('−30,00 €');

  await page.getByRole('button', { name: 'Kategorien & Regeln' }).click();
  await expect(page.getByRole('button', { name: /„REWE“ → Lebensmittel Empfänger\/Auftraggeber enthält · nur Ausgaben/ })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/06-regeln.png' });
  expect(errors).toEqual([]);
});

test('CSV-Import: Vorschau, Import, erneuter Import erkennt Dubletten, Rückgängig', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { writeFileSync } = await import('node:fs');
  const csvPath = join(tmpdir(), `myhome-e2e-${info.workerIndex}.csv`);
  writeFileSync(csvPath, '﻿"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)"\n'
    + '"08.12.26";"08.12.26";"Vorgemerkt";"Ich";"Online-Shop";"Bestellung";"Ausgang";"DE00";"-19,99 €"\n'
    + '"06.12.26";"06.12.26";"Gebucht";"Erika Beispiel";"Ich";"Kino";"Eingang";"DE00";"12,50 €"\n'
    + '"05.12.26";"05.12.26";"Gebucht";"Ich";"Streamingdienst";"Abo";"Ausgang";"DE00";"-12,99 €"\n');
  await page.goto('/');
  await setup(page, 'Import Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Kontoauszug importieren (CSV)' }).click();

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'CSV-Datei wählen' }).click();
  await (await chooser).setFiles(csvPath);
  await expect(page.getByText('Erkannt: DKB (Format ab 2023)')).toBeVisible();
  await expect(page.getByRole('button', { name: '2 Buchungen importieren' })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/07-import.png' });
  await page.getByRole('button', { name: '2 Buchungen importieren' }).click();
  await expect(page.getByText('2 Buchungen importiert')).toBeVisible();

  const chooser2 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'CSV-Datei wählen' }).click();
  await (await chooser2).setFiles(csvPath);
  await expect(page.getByRole('button', { name: '0 Buchungen importieren' })).toBeDisabled();
  await expect(page.getByText('Bereits importiert2', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByText('2 Buchungen in den Papierkorb verschoben')).toBeVisible();
  await page.getByRole('button', { name: 'Haushaltsbuch' }).click();
  await expect(page.getByRole('button', { name: 'Girokonto Girokonto 0,00 €' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Wiederkehrend: Miete und Jahresbeitrag, Fixkosten pro Monat, geplante Termine', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Serien Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Wiederkehrend & Fixkosten' }).click();

  await page.getByRole('button', { name: '+ Neu' }).click();
  await page.getByLabel('Betrag in €').fill('800');
  await page.getByLabel('Empfänger').fill('Vermieter');
  await page.getByLabel('Kategorie').selectOption({ label: 'Miete & Nebenkosten' });
  await page.getByRole('button', { name: 'Speichern' }).click();

  await page.getByRole('button', { name: '+ Neu' }).click();
  await page.getByLabel('Betrag in €').fill('120');
  await page.getByLabel('Empfänger').fill('Haftpflicht');
  await page.getByLabel('Rhythmus').selectOption('jaehrlich');
  await page.getByRole('button', { name: 'Speichern' }).click();

  await expect(page.locator('.row').filter({ hasText: 'Fixkosten' }).first()).toContainText('−810,00 €');
  await page.screenshot({ path: 'e2e-out/08-wiederkehrend.png' });
  await page.getByRole('button', { name: 'Haushaltsbuch' }).click();
  await expect(page.getByRole('button', { name: /Vermieter\s*geplant/ }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('Berichte, Suche mit Filtern, CSV-Export und Druckansicht', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Berichte Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByRole('button', { name: 'Speichern' }).click();

  const book = async (kind: 'Ausgabe' | 'Einnahme', amount: string, who: string, cat?: string) => {
    await page.getByRole('button', { name: 'Buchung', exact: true }).click();
    await page.getByRole('radio', { name: kind }).click();
    await page.getByLabel('Betrag in €').fill(amount);
    await page.getByLabel(kind === 'Ausgabe' ? 'Empfänger' : 'Auftraggeber').fill(who);
    if (cat) await page.getByLabel('Kategorie').selectOption({ label: cat });
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await book('Einnahme', '2.000', 'Arbeitgeber Muster');
  await book('Ausgabe', '23,45', 'Supermarkt Beispiel', 'Lebensmittel');
  await book('Ausgabe', '60', '=SUMME(A1)', 'Lebensmittel');
  await book('Ausgabe', '850', 'Vermieter Muster', 'Miete & Nebenkosten');
  await book('Ausgabe', '120', 'Bürobedarf Muster', 'Arbeitsmittel');

  // Monatsbericht
  await page.getByRole('button', { name: 'Berichte (Monat & Jahr)' }).click();
  const overview = page.locator('section').filter({ hasText: 'Übersicht' });
  await expect(overview.getByText('2.000,00 €')).toBeVisible();
  await expect(overview.getByText('−1.053,45 €')).toBeVisible();
  await expect(overview.getByText('+946,55 €', { exact: true })).toBeVisible();
  await expect(page.getByText('47,3 %')).toBeVisible();
  const tax = page.locator('section').filter({ hasText: 'Steuerlich relevant' });
  await expect(tax.getByText('−120,00 €')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/12-bericht-monat.png', fullPage: true });

  // Druckansicht (hell, ohne Bedienelemente)
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Drucken oder als PDF sichern' }).last()).toBeHidden();
  await page.screenshot({ path: 'e2e-out/13-bericht-druck.png', fullPage: true });
  await page.emulateMedia({ media: 'screen' });

  // Jahr
  await page.getByRole('radio', { name: 'Jahr' }).click();
  await expect(page.getByText('Monatsverlauf')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/14-bericht-jahr.png' });

  // Drill-down auf Kategorie → gefilterte Buchungsliste
  await page.getByRole('button', { name: /^Lebensmittel/ }).click();
  await expect(page.getByText('2 Buchungen')).toBeVisible();
  await expect(page.getByLabel('Kategorie')).toHaveValue(/.+/);

  // CSV-Export der gefilterten Liste
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Als CSV exportieren' }).last().click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^MyHome-Buchungen_\d{4}-01-01_bis_\d{4}-12-31\.csv$/);
  const path = join(tmpdir(), `export-${Date.now()}.csv`);
  await file.saveAs(path);
  const csv = (await import('node:fs')).readFileSync(path, 'utf8');
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain("'=SUMME(A1)");
  expect(csv).toContain(';-23,45;gebucht;nein;nein;');
  expect(csv.trim().split('\r\n')).toHaveLength(3);

  // Zurück: Bericht bleibt im Jahresmodus; Freitextsuche über alle Buchungen
  await page.getByRole('button', { name: 'Berichte', exact: true }).click();
  await expect(page.getByText('Monatsverlauf')).toBeVisible();
  await page.getByRole('button', { name: 'Haushaltsbuch' }).click();
  await page.getByRole('button', { name: 'Alle Buchungen & Suche' }).click();
  await expect(page.getByText('5 Buchungen')).toBeVisible();
  await page.getByPlaceholder('Suchen in Empfänger, Zweck, Notiz').fill('vermieter');
  await expect(page.getByText('1 Buchung', { exact: true })).toBeVisible();
  await page.getByPlaceholder('Suchen in Empfänger, Zweck, Notiz').fill('');
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByLabel('Betrag ab €').fill('50');
  await page.getByLabel('Art').selectOption('ausgabe');
  await expect(page.getByText('3 Buchungen')).toBeVisible();
  await page.getByText('Nur steuerlich relevante').click();
  await expect(page.getByText('1 Buchung', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/15-buchungen-filter.png' });
  expect(errors).toEqual([]);
});

test('Finanzplanung: Budget mit Warnung, Sparziel mit Einzahlung, Rücklage, Deckung', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Planung Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByLabel('Anfangssaldo in €').fill('1.000');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Tagesgeld');
  await page.getByLabel('Kontoart').selectOption('spar');
  await page.getByLabel('Anfangssaldo in €').fill('200');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Buchung', exact: true }).click();
  await page.getByLabel('Betrag in €').fill('90');
  await page.getByLabel('Empfänger').fill('Supermarkt');
  await page.getByLabel('Konto').selectOption({ label: 'Girokonto' });
  await page.getByLabel('Kategorie').selectOption({ label: 'Lebensmittel' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Planung über die Startseite öffnen
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.locator('.tile').getByText('Noch keine Budgets oder Sparziele').click();
  await page.getByRole('button', { name: 'Budget hinzufügen' }).click();
  await page.getByLabel('Kategorie').selectOption({ label: 'Lebensmittel' });
  await page.getByLabel('Betrag pro Monat in €').fill('100');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('progressbar', { name: 'Lebensmittel: 90 % verbraucht' })).toBeVisible();
  await expect(page.getByText('90,00 € von 100,00 € · noch 10,00 €')).toBeVisible();

  // Doppeltes Budget wird abgelehnt
  await page.getByRole('button', { name: 'Budget hinzufügen' }).click();
  await page.getByLabel('Kategorie').selectOption({ label: 'Lebensmittel' });
  await page.getByLabel('Betrag pro Monat in €').fill('50');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('alert')).toHaveText('Für diese Kategorie gibt es schon ein Budget');
  await page.keyboard.press('Escape');

  // Sparziel mit Rate, auf Tagesgeld
  await page.getByRole('button', { name: 'Sparziel hinzufügen' }).click();
  await page.getByLabel('Name').fill('Urlaub');
  await page.getByLabel('Zielbetrag in €').fill('1.200');
  await page.getByLabel('Liegt auf Konto (optional)').selectOption({ label: 'Tagesgeld' });
  await page.getByLabel('Geplante Monatsrate in € (optional)').fill('100');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: /^Urlaub/ }).click();
  await page.getByRole('button', { name: 'Einzahlen' }).click();
  await page.getByLabel('Betrag in €').fill('300');
  await page.getByRole('button', { name: 'Eintragen' }).click();
  await expect(page.getByLabel('Stand')).toHaveText('300,00 €');
  await expect(page.getByText('In etwa 9 Monaten', { exact: false }).or(page.getByText('in etwa 9 Monaten', { exact: false }))).toBeVisible();
  await page.screenshot({ path: 'e2e-out/17-sparziel.png' });
  await page.getByRole('button', { name: 'Planung' }).click();

  // Deckung: Tagesgeld 200 €, Topf 300 € → fehlen 100 €
  await expect(page.getByText('fehlen 100,00 €')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/16-planung.png', fullPage: true });

  // Hinweis auf der Startseite
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(page.getByText('Budget „Lebensmittel“ zu 90 % verbraucht')).toBeVisible();
  await expect(page.getByText('Töpfe auf „Tagesgeld“ nicht gedeckt')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Vermögen und Liquiditätsprognose', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Vermoegen Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByLabel('Anfangssaldo in €').fill('1.000');
  await page.getByRole('button', { name: 'Speichern' }).click();

  // Miete 1.200 € monatlich, erster Termin in 5 Tagen → Prognose im Minus
  const d = new Date(Date.now() + 5 * 86400000);
  const first = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await page.getByRole('button', { name: 'Wiederkehrend & Fixkosten' }).click();
  await page.getByRole('button', { name: '+ Neu' }).click();
  await page.getByLabel('Betrag in €').fill('1.200');
  await page.getByLabel('Empfänger').fill('Vermieter');
  await page.getByLabel('Erster Termin').fill(first);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Haushaltsbuch' }).click();
  await page.getByRole('button', { name: 'Budgets & Sparziele' }).click();

  await page.getByRole('button', { name: /^Liquiditätsprognose/ }).click();
  await expect(page.getByLabel('Tiefster Stand')).toHaveText(/^−/);
  await expect(page.getByText('Laut Prognose reicht das Geld nicht.', { exact: false })).toBeVisible();
  await page.getByRole('radio', { name: '30 Tage' }).click();
  await expect(page.getByLabel('Tiefster Stand')).toHaveText('−200,00 €');
  await page.screenshot({ path: 'e2e-out/18-liquiditaet.png' });
  await page.getByRole('button', { name: 'Planung' }).click();

  // Vermögen: Depot und Kredit
  await page.getByRole('button', { name: /^Vermögen/ }).click();
  await page.getByRole('button', { name: '+ Wert' }).click();
  await page.getByLabel('Name').fill('ETF-Depot');
  await page.getByLabel(/^Aktueller Wert in €/).fill('5.000');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: '+ Wert' }).click();
  await page.getByLabel('Name').fill('Autokredit');
  await page.getByLabel('Art').selectOption('kredit');
  await page.getByLabel(/^Aktuelle Restschuld in €/).fill('2.000');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByLabel('Nettovermögen')).toHaveText('4.000,00 €');
  await page.getByRole('button', { name: /^ETF-Depot/ }).click();
  await page.getByRole('button', { name: 'Wert aktualisieren' }).click();
  await page.getByLabel('Wert in €').fill('5.300');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByLabel('Aktueller Wert')).toHaveText('5.300,00 €');
  await page.getByRole('button', { name: 'Vermögen' }).click();
  await expect(page.getByLabel('Nettovermögen')).toHaveText('4.300,00 €');
  await page.screenshot({ path: 'e2e-out/19-vermoegen.png' });

  // Hinweis auf der Startseite
  await page.getByRole('button', { name: 'Planung' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(page.getByText(/^Prognose: am .* im Minus$/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('Ratenplan, Forderung, Simulationen und Jahresbericht', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Raten Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByLabel('Anfangssaldo in €').fill('3.000');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Budgets & Sparziele' }).click();

  // Ratenplan, im Haushaltsbuch eingeplant
  await page.getByRole('button', { name: 'Ratenpläne' }).click();
  await page.getByRole('button', { name: '+ Neu' }).click();
  await page.getByLabel('Wofür?').fill('Waschmaschine');
  await page.getByLabel('Rate in €', { exact: true }).fill('49,90');
  await page.getByLabel('Anzahl Raten').fill('10');
  await page.getByLabel('Im Haushaltsbuch einplanen (Konto)').selectOption({ label: 'Girokonto' });
  await expect(page.getByText('Gesamt: 499,00 € in 10 Raten.')).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/von 10 Raten · 49,90 € monatlich/)).toBeVisible();
  await page.getByRole('button', { name: 'Planung' }).click();

  // Forderung mit Teilzahlung und Buchung
  await page.getByRole('button', { name: 'Forderungen & Auslagen' }).click();
  await page.getByRole('button', { name: 'Jemand schuldet mir' }).click();
  await page.getByLabel('Wer?').fill('Anna Muster');
  await page.getByLabel('Betrag in €').fill('80');
  await page.getByLabel('Wofür? (optional)').fill('Konzertkarten');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Bekomme ich (80,00 €)')).toBeVisible();
  await page.getByRole('button', { name: /^Anna Muster/ }).click();
  await page.getByLabel('Betrag in €').fill('30');
  await page.getByLabel('Im Haushaltsbuch buchen').selectOption({ label: 'Eingang auf Girokonto' });
  await page.getByRole('button', { name: 'Zahlung erhalten' }).last().click();
  await expect(page.getByText('Bekomme ich (50,00 €)')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/20-forderungen.png' });
  await page.getByRole('button', { name: 'Planung' }).click();

  // Vermögen: Giro 3.030 € + Forderung 50 € − Restraten
  await page.getByRole('button', { name: /^Vermögen/ }).click();
  await expect(page.getByLabel('Nettovermögen')).toHaveText(/^\d\.\d{3},\d{2} €$/);
  await page.getByRole('button', { name: 'Planung' }).click();

  // Simulation Anschaffung mit Finanzierung
  await page.getByRole('button', { name: 'Simulationen (Anschaffung, Wohnkosten)' }).click();
  await page.getByLabel('Preis in €').fill('10.000');
  await page.getByLabel('Finanzierung: Monate').fill('12');
  await page.getByLabel('Zins p. a. in %').fill('6');
  await expect(page.getByLabel('Monatsrate')).toHaveText('860,67 €');
  await page.getByLabel('Name der Simulation').fill('Gebrauchtwagen');
  await page.getByRole('button', { name: 'Simulation speichern' }).click();
  await expect(page.getByRole('button', { name: 'Gebrauchtwagen öffnen' })).toBeVisible();
  // Wohnkosten
  await page.getByRole('radio', { name: 'Wohnkosten' }).click();
  await page.getByLabel('Kaltmiete in €').fill('800');
  await page.getByLabel('Nebenkosten-Vorauszahlung in €').fill('200');
  await page.getByLabel('Mietkaution in €').fill('3.000');
  await expect(page.getByLabel('Wohnkosten gesamt')).toHaveText('1.000,00 €');
  await expect(page.getByText('Kaution über drei Kaltmieten (2.400,00 €)')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/21-simulation.png', fullPage: true });
  await page.getByRole('button', { name: 'Planung' }).click();

  // Jahresbericht
  await page.getByRole('button', { name: 'Jahresbericht' }).click();
  await expect(page.getByText('Einnahmen und Ausgaben')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/22-jahresbericht.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Verträge: Frist mit Herleitung, Korrektur, Preisänderung, Kündigungsschreiben, Kündigung', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Vertrag Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByLabel('Anfangssaldo in €').fill('1.000');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Verträge & Abos' }).click();

  await page.getByRole('button', { name: 'Vertrag anlegen' }).click();
  await page.getByLabel('Bezeichnung').fill('Handyvertrag');
  await page.getByLabel('Anbieter').fill('Mobilfunk Beispiel GmbH');
  await page.getByLabel('Art').selectOption({ label: 'Mobilfunk' });
  await page.getByLabel('Kosten in €').fill('19,99');
  await page.getByLabel('Vertragsbeginn').fill('2025-03-01');
  await page.getByLabel('Mindestlaufzeit (Monate)').fill('24');
  await page.getByLabel('Verlängerung um (Monate)').fill('12');
  await page.getByLabel('Kündigungsfrist').fill('3');
  await page.getByLabel('Abbuchung einplanen').selectOption({ label: 'von Girokonto' });
  await page.getByLabel('Vertragsnummer').fill('V-4711');
  await page.getByLabel('Anschrift für Kündigungen').fill('Postfach 1\n12345 Beispielstadt');
  await page.getByRole('button', { name: 'Speichern' }).click();

  // Detail: Frist + Herleitung (erste Laufzeit bis 28.02.2027, Frist 30.11.2026 verstrichen → Verlängerung bis 29.02.2028)
  await expect(page.getByText('So wurde gerechnet')).toBeVisible();
  await expect(page.getByTestId('frist')).toContainText(/\d{2}\.\d{2}\.\d{4}/);
  await expect(page.getByText('Hinweis Verbraucherrecht')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/23-vertrag.png', fullPage: true });

  // Manuelle Korrektur nur mit Begründung
  await page.getByRole('button', { name: 'Frist korrigieren' }).click();
  await page.getByLabel('Kündigen bis').fill('2027-11-15');
  await page.getByRole('button', { name: 'Korrektur speichern' }).click();
  await expect(page.getByRole('alert')).toContainText('begründen');
  await page.getByLabel('Begründung').fill('laut Vertragsunterlagen');
  await page.getByRole('button', { name: 'Korrektur speichern' }).click();
  await expect(page.getByTestId('frist')).toContainText('15.11.2027');
  await expect(page.getByText('manuell', { exact: true })).toBeVisible();

  // Preisänderung
  await page.getByRole('button', { name: 'Preisänderung eintragen' }).click();
  await page.getByLabel(/Neuer Preis in €/).fill('24,99');
  await page.getByLabel('Anlass (optional)').fill('Preiserhöhung');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Preisverlauf')).toBeVisible();
  await expect(page.getByText('24,99 € monatlich')).toBeVisible();

  // Kündigungsschreiben
  await page.getByRole('button', { name: 'Kündigungsschreiben erstellen' }).click();
  await page.getByLabel('Dein Name').fill('Max Beispiel');
  await page.getByLabel('Deine Anschrift').fill('Musterweg 1\n12345 Musterstadt');
  await expect(page.getByTestId('brief')).toContainText('Vertragsnummer V-4711');
  await expect(page.getByTestId('brief')).toContainText('Max Beispiel');
  await page.screenshot({ path: 'e2e-out/24-kuendigungsschreiben.png', fullPage: true });
  await page.getByRole('button', { name: 'Handyvertrag' }).click();

  // Kündigung eintragen
  await page.getByRole('button', { name: 'Kündigung eintragen' }).click();
  await page.getByRole('button', { name: 'Kündigung eintragen' }).last().click();
  await expect(page.getByText('Bestätigung des Anbieters noch nicht eingetragen.')).toBeVisible();
  await page.getByRole('button', { name: 'Bestätigung erhalten' }).click();
  await expect(page.getByText('Bestätigung liegt vor.')).toBeVisible();
  await page.getByRole('button', { name: 'Verträge' }).click();
  await expect(page.getByText('Gekündigt', { exact: true })).toBeVisible();
  await expect(page.getByText(/Fixkosten pro Monat/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('Dokumente: verschlüsselt ablegen, Foto verkleinern, Dublette, Suche, Unterlage am Vertrag', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Dokument Test Passphrase');
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF Rechnung Kaffeemaschine');
  await page.getByRole('button', { name: 'Dokumente', exact: true }).click();
  let chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei wählen' }).click();
  await (await chooser).setFiles({ name: 'Rechnung-Kaffeemaschine.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(page.getByLabel('Titel')).toHaveValue('Rechnung-Kaffeemaschine');
  await page.getByLabel('Kategorie', { exact: true }).selectOption({ label: 'Garantie & Kaufbeleg' });
  await page.getByLabel('Stichworte für die Suche (optional)').fill('Seriennummer SN-998877');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTitle('Vorschau Rechnung-Kaffeemaschine')).toBeVisible();
  await expect(page.getByText('SN-998877')).toBeVisible();

  // Im privaten Dateisystem nur verschlüsselt
  const files = await opfsFiles(page);
  const docs = files.filter((f) => f.path.startsWith('myhome/docs/produktiv/'));
  expect(docs).toHaveLength(1);
  expect(docs[0]!.head).not.toContain('%PDF');
  await page.getByRole('button', { name: 'Dokumente' }).click();

  // Foto: groß, wird verkleinert
  const jpeg = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 3200; c.height = 2000;
    const g = c.getContext('2d')!; g.fillStyle = '#3a7'; g.fillRect(0, 0, 3200, 2000); g.fillStyle = '#fff'; g.fillRect(100, 100, 800, 400);
    return c.toDataURL('image/jpeg', 0.95).split(',')[1]!;
  }), 'base64');
  chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Foto aufnehmen' }).click();
  await (await chooser).setFiles({ name: 'image.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.getByText(/verkleinert von .*ohne Ortsdaten/)).toBeVisible();
  await expect(page.getByLabel('Titel')).toHaveValue(/^Foto \d{2}\.\d{2}\.\d{4}$/);
  await page.getByRole('button', { name: 'Speichern' }).click();
  const img = page.locator('img[alt^="Foto"]');
  await expect(img).toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => Math.max(i.naturalWidth, i.naturalHeight))).toBe(2400);
  await page.getByRole('button', { name: 'Dokumente' }).click();

  // Dublette wird erkannt
  chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei wählen' }).click();
  await (await chooser).setFiles({ name: 'nochmal.pdf', mimeType: 'application/pdf', buffer: pdf });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Bereits vorhanden')).toBeVisible();
  await page.getByRole('button', { name: 'Dokumente' }).click();
  await expect(page.getByText('2 Dokumente', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/25-dokumente.png' });
  await page.getByRole('button', { name: 'Zurück' }).click();

  // Suche findet Stichwort und öffnet das Dokument
  await page.getByRole('button', { name: 'Suchen' }).first().click();
  await page.getByLabel('Suchbegriff').fill('SN-998877');
  await page.getByRole('dialog').getByRole('button', { name: /Rechnung-Kaffeemaschine/ }).click();
  await expect(page.getByTitle('Vorschau Rechnung-Kaffeemaschine')).toBeVisible();
  await page.getByRole('button', { name: 'Dokumente' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();

  // Vertrag mit vorhandenem Dokument als Unterlage
  await page.getByRole('button', { name: 'Finanzen' }).click();
  await page.getByRole('button', { name: /^Verträge & Abos/ }).click();
  await page.getByRole('button', { name: 'Vertrag anlegen' }).click();
  await page.getByLabel('Bezeichnung').fill('Kaffee-Abo');
  await page.getByLabel('Kosten in €').fill('9,90');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Vorhandenes' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Rechnung-Kaffeemaschine/ }).click();
  await expect(page.getByText('Unterlagen (1)')).toBeVisible();
  await page.getByRole('button', { name: /^Rechnung-Kaffeemaschine/ }).click();
  await expect(page.getByRole('dialog').getByTitle('Vorschau Rechnung-Kaffeemaschine')).toBeVisible();
  await page.getByRole('button', { name: 'Verknüpfung lösen' }).click();
  await expect(page.getByText('Unterlagen (1)')).toHaveCount(0);
  await page.screenshot({ path: 'e2e-out/26-vertrag-unterlagen.png', fullPage: true });

  // Fristen als Kalenderdatei (neutral)
  await page.getByRole('button', { name: 'Verträge' }).click();
  await page.getByRole('button', { name: 'Fristen in den Kalender' }).click();
  await expect(page.getByText('1 offene Frist', { exact: false })).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Kalenderdatei erstellen' }).click();
  const file = await (await dl).path();
  const ics = readFileSync(file, 'utf8');
  expect(ics).toContain('BEGIN:VEVENT');
  expect(ics).toContain('SUMMARY:MyHome: Frist');
  expect(ics).not.toContain('Kaffee');
  expect(errors).toEqual([]);
});

test('Versicherungen: Police mit Frist, Schaden melden, Erstattung buchen, Sonderkündigung', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Versicherung Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByLabel('Anfangssaldo in €').fill('1.000');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Versicherungen' }).click();

  await page.getByRole('button', { name: 'Versicherung anlegen' }).click();
  await page.getByLabel('Art').selectOption({ label: 'Hausrat' });
  await page.getByLabel('Versicherer').fill('Beispiel Versicherung AG');
  await page.getByLabel('Versicherungsnummer').fill('HR-123');
  await page.getByLabel('Beitrag in €').fill('96');
  await page.getByLabel('Versicherungsbeginn').fill('2026-01-01');
  await page.getByLabel('Beitrag im Haushaltsbuch einplanen').selectOption({ label: 'von Girokonto' });
  await page.getByLabel('Versicherungssumme in €').fill('50.000');
  await page.getByLabel('Selbstbeteiligung in €').fill('150');
  await page.getByLabel('Schaden-Hotline').fill('0800 123456');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Kündigen bis 30.09.2027')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Schaden-Hotline 0800 123456' })).toHaveAttribute('href', 'tel:0800123456');

  // Schaden erfassen (nicht gemeldet, älter als 3 Tage)
  await page.getByRole('button', { name: 'Schaden erfassen' }).click();
  await page.getByLabel('Was ist passiert?').fill('Wasserschaden Küche');
  await page.getByLabel('Schadensdatum').fill('2026-11-01');
  await page.getByLabel('Schadenshöhe in €').fill('1.200');
  await page.getByLabel('Hergang (für die Meldung)').fill('Spülmaschinenschlauch geplatzt');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('schadenstatus')).toHaveText('noch nicht gemeldet');
  await expect(page.getByText('Bitte unverzüglich melden', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Gemeldet', exact: true }).click();
  await expect(page.getByTestId('schadenstatus')).toHaveText('gemeldet');

  // Erstattung mit Buchung
  await page.getByRole('button', { name: 'Erstattung erhalten' }).click();
  await page.getByLabel('Betrag in €').fill('1.050');
  await page.getByLabel('Im Haushaltsbuch buchen').selectOption({ label: 'Eingang auf Girokonto' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('schadenstatus')).toHaveText('reguliert');
  await expect(page.getByText('im Haushaltsbuch gebucht', { exact: false })).toBeVisible();
  await expect(page.getByText(/Kündigung nach dem Schadensfall möglich bis/)).toBeVisible();
  await page.screenshot({ path: 'e2e-out/27-schadensfall.png', fullPage: true });

  // Zurück zur Übersicht; Vertrag erscheint unter Verträge
  await page.getByRole('button', { name: 'Hausrat' }).first().click();
  await page.getByRole('button', { name: /^Kündigen bis 30\.09\.2027/ }).click();
  await expect(page.getByTestId('frist')).toContainText('30.09.2027');
  await page.getByRole('button', { name: 'Verträge' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(page.getByRole('heading', { name: 'Versicherungen' })).toBeVisible();
  await expect(page.getByText('96,00 €', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/28-versicherungen.png' });
  expect(errors).toEqual([]);
});

test('Texterkennung: lokal geladen, Belegtext landet in den Stichworten', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  const foreign: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { const u = new URL(r.url()); if (!['localhost', '127.0.0.1'].includes(u.hostname) && !u.protocol.startsWith('blob') && !u.protocol.startsWith('data')) foreign.push(r.url()); });
  await page.goto('/');
  await setup(page, 'Texterkennung Test Passphrase');
  const png = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 600;
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 600); g.fillStyle = '#000';
    g.font = 'bold 48px sans-serif'; g.fillText('Kaffeehaus Beispiel', 60, 100);
    g.font = '40px sans-serif'; g.fillText('Cappuccino 3,80', 60, 220); g.fillText('Kuchen 8,70', 60, 300); g.fillText('Summe 12,50 EUR', 60, 420);
    return c.toDataURL('image/png').split(',')[1]!;
  }), 'base64');
  await page.getByRole('button', { name: 'Dokumente', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei wählen' }).click();
  await (await chooser).setFiles({ name: 'beleg.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Text erkennen' }).click();
  const field = page.getByLabel('Stichworte für die Suche (optional)');
  await expect(field).toHaveValue(/Summe/, { timeout: 90_000 });
  await expect(field).toHaveValue(/12,50/);
  await expect(field).toHaveValue(/Kaffeehaus/);
  const info = await page.getByRole('status').textContent();
  console.log(`OCR-Messung: ${info}`);
  await page.screenshot({ path: 'e2e-out/29-texterkennung.png' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Dokumente' }).click();
  await page.getByLabel('Dokumente filtern').fill('Cappuccino');
  await expect(page.getByRole('button', { name: /^beleg/ })).toBeVisible();
  expect(foreign).toEqual([]);
  expect(errors).toEqual([]);
});

test('Bestellungen: Lieferung, Rückgabefrist mit Herleitung, Retoure, Erstattung zuordnen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const de = (iso: string) => iso.split('-').reverse().join('.');
  await page.goto('/');
  await setup(page, 'Bestellung Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByLabel('Anfangssaldo in €').fill('1.000');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Organisation' }).click();
  await page.getByRole('button', { name: /Bestellungen & Retouren/ }).click();

  await page.getByRole('button', { name: 'Bestellung erfassen' }).click();
  await page.getByLabel('Was wurde bestellt?').fill('Laufschuhe');
  await page.getByLabel('Händler', { exact: true }).fill('Beispiel Shop');
  await page.getByLabel('Betrag in €').fill('89,90');
  await page.getByLabel('Bestellt am').fill(day(-5));
  await page.getByLabel('Zahlung im Haushaltsbuch buchen').selectOption({ label: 'von Girokonto' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('bestellstatus')).toHaveText('bestellt');
  await expect(page.getByText('zugeordnet', { exact: true })).toBeVisible();

  // Geliefert vor 2 Tagen -> Frist 12 Tage ab heute
  await page.getByLabel('Datum des neuen Stands').fill(day(-2));
  await page.getByRole('button', { name: 'Geliefert', exact: true }).click();
  await expect(page.getByText(`Bis ${de(day(12))}`)).toBeVisible();
  await expect(page.getByText('dieser Tag zählt nicht mit', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Frist korrigieren' }).click();
  await page.getByLabel('Rückgabe bis').fill(day(40));
  await page.getByLabel('Woher stammt das Datum?').fill('Aktion 30 Tage extra');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(`Bis ${de(day(40))}`)).toBeVisible();
  await expect(page.getByText('manuell: Aktion 30 Tage extra')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/29-bestellung.png', fullPage: true });

  // Rückgabe, Retoure verschickt, Erstattung gebucht
  await page.getByRole('button', { name: 'Zurückgeben' }).click();
  await page.getByRole('button', { name: 'Rückgabe anmelden' }).click();
  await expect(page.getByTestId('bestellstatus')).toHaveText('Rückgabe angemeldet');
  await page.getByLabel('Sendungsnummer der Retoure (optional)').fill('RET-77');
  await page.getByRole('button', { name: 'Retoure abgeschickt' }).click();
  await expect(page.getByTestId('bestellstatus')).toHaveText('Retoure unterwegs');
  await expect(page.getByText('RET-77')).toBeVisible();
  await page.getByRole('button', { name: 'Erstattung erhalten' }).click();
  await page.getByLabel('Im Haushaltsbuch buchen').selectOption({ label: 'Eingang auf Girokonto' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('bestellstatus')).toHaveText('erstattet');
  await expect(page.getByText('· im Haushaltsbuch', { exact: false })).toBeVisible();

  // Liste: erledigt, Hinweise
  await page.getByRole('button', { name: 'Bestellungen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Erledigte anzeigen (1)' })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/30-bestellungen.png' });
  expect(errors).toEqual([]);
});

test('Wunschliste: Preise beobachten, Sparziel, Kauf als Bestellung', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Wunschliste Test Passphrase');
  await page.getByRole('button', { name: 'Organisation' }).click();
  await page.getByRole('button', { name: /Wunschliste/ }).click();

  await page.getByRole('button', { name: 'Wunsch hinzufügen' }).click();
  await page.getByLabel('Was wünschst du dir?').fill('Kaffeemaschine');
  await page.getByLabel('Priorität').selectOption({ label: 'Hoch' });
  await page.getByLabel('Zielpreis in €').fill('300');
  await page.getByLabel('Aktueller Preis in €').fill('349');
  await page.getByLabel('Shop', { exact: true }).fill('Beispiel Shop');
  await page.getByLabel('Link zum Angebot').fill('beispiel.de/kaffee');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('wunsch-preis')).toHaveText('349,00 €');
  await expect(page.getByRole('link', { name: 'Angebot öffnen' })).toHaveAttribute('href', 'https://beispiel.de/kaffee');

  await page.getByRole('button', { name: 'Preis eintragen' }).click();
  await page.getByLabel('Preis in €').fill('289');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Zielpreis 300,00 € erreicht.')).toBeVisible();
  await expect(page.getByText('Günstiger als beim ersten Eintrag: 60,00 €', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Sparziel anlegen' }).click();
  await expect(page.getByLabel('Zielbetrag in €')).toHaveValue('289,00');
  await page.getByLabel('Monatlich in €').fill('50');
  await page.getByRole('button', { name: 'Sparziel anlegen' }).last().click();
  await expect(page.getByText('Wunsch: Kaffeemaschine')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/31-wunsch.png', fullPage: true });

  await page.getByRole('button', { name: 'Gekauft', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Zur Bestellung' }).click();
  await expect(page.getByTestId('bestellstatus')).toHaveText('bestellt');
  await expect(page.getByText('Beispiel Shop')).toBeVisible();
  await page.getByRole('button', { name: 'Bestellungen', exact: true }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Gekauft & verworfen' }).click();
  await expect(page.getByText(/gekauft .* für 289,00 €/)).toBeVisible();
  await page.screenshot({ path: 'e2e-out/32-wunschliste.png' });
  expect(errors).toEqual([]);
});

test('Aufgaben: wiederkehrend mit Checkliste, Erledigen legt nächsten Termin an', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const de = (iso: string) => iso.split('-').reverse().join('.');
  await page.goto('/');
  await setup(page, 'Aufgaben Test Passphrase');
  await page.getByRole('button', { name: 'Alle anzeigen' }).click();
  await page.getByRole('button', { name: 'Aufgabe anlegen' }).click();
  await page.getByLabel('Was ist zu tun?').fill('Pflanzen gießen');
  await page.getByLabel('Fällig am').fill(day(-1));
  await page.getByLabel('Priorität').selectOption({ label: 'Hoch' });
  await page.getByLabel('Wiederholen').check();
  await page.getByLabel('Alle', { exact: true }).fill('1');
  await page.getByLabel('Einheit').selectOption({ label: 'Wochen' });
  await page.getByLabel('Checkliste (ein Punkt pro Zeile)').fill('Wohnzimmer\nBalkon');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('aufgabe-faellig')).toHaveText(`Fällig ${de(day(-1))}`);
  await expect(page.getByText('Überfällig', { exact: true })).toBeVisible();
  await page.getByLabel('Wohnzimmer').click();
  await expect(page.getByLabel('Wohnzimmer')).toBeChecked();
  await expect(page.getByText('Checkliste (1/2)')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/33-aufgabe.png', fullPage: true });

  await page.getByRole('button', { name: 'Erledigt', exact: true }).click();
  await expect(page.getByTestId('aufgabe-faellig')).toHaveText(`Fällig ${de(day(6))}`);
  await expect(page.getByText('Checkliste (0/2)')).toBeVisible();
  await expect(page.getByText('Frühere Erledigungen')).toBeVisible();
  await expect(page.getByText(`fällig war ${de(day(-1))}`)).toBeVisible();
  await page.getByRole('button', { name: 'Aufgaben', exact: true }).click();
  await expect(page.getByText('Nächste 7 Tage')).toBeVisible();
  await page.getByRole('button', { name: 'Erledigte anzeigen (1)' }).click();
  await page.screenshot({ path: 'e2e-out/34-aufgaben.png' });
  expect(errors).toEqual([]);
});

test('Kalender: Monat mit Termin, Aufgabe und Frist, Woche, Liste, Export', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const de = (iso: string) => iso.split('-').reverse().join('.');
  await page.goto('/');
  await setup(page, 'Kalender Test Passphrase');
  // Aufgabe für heute über die Schnellerfassung
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByLabel('Was ist zu tun?').fill('Blumen kaufen');
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();

  await page.getByRole('button', { name: 'Organisation' }).click();
  await page.getByRole('button', { name: /^Kalender/ }).click();
  await expect(page.getByText('Blumen kaufen')).toBeVisible();
  await page.getByRole('button', { name: 'Termin an diesem Tag' }).click();
  await page.getByLabel('Titel', { exact: true }).fill('Zahnarzt');
  await page.getByLabel('Ganztägig').uncheck();
  await page.getByLabel('Uhrzeit', { exact: true }).fill('14:30');
  await page.getByLabel('bis Uhrzeit').fill('15:00');
  await page.getByLabel('Ort').fill('Praxis Beispiel');
  await page.getByLabel('Erinnerung (im iPhone-Kalender)').selectOption({ label: '1 Stunde vorher' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Termin · 14:30–15:00 · Praxis Beispiel')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/35-kalender-monat.png', fullPage: true });

  // Aufgabe öffnen führt zur Aufgabe
  await page.getByText('Blumen kaufen').click();
  await expect(page.getByTestId('aufgabe-faellig')).toHaveText(`Fällig ${de(day(0))}`);
  await page.getByRole('button', { name: 'Aufgaben', exact: true }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();

  // Wiederkehrender Termin, Woche und Liste
  await page.getByRole('button', { name: 'Termin anlegen' }).click();
  await page.getByLabel('Titel', { exact: true }).fill('Sport');
  await page.getByLabel('Beginn').fill(day(1));
  await page.getByLabel('Wiederholen').check();
  await page.getByLabel('Einheit').selectOption({ label: 'Wochen' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('tab', { name: 'Liste' }).click();
  await expect(page.getByText('Sport')).toHaveCount(9);
  await page.getByRole('tab', { name: 'Woche' }).click();
  await expect(page.getByText('Zahnarzt')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/36-kalender-woche.png', fullPage: true });
  await page.getByLabel('Aufgabe').uncheck();
  await expect(page.getByText('Blumen kaufen')).toHaveCount(0);

  // Export
  await page.getByRole('button', { name: 'Termine in den iPhone-Kalender' }).click();
  await expect(page.getByText(/Termine der nächsten 12 Monate/)).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Kalenderdatei erstellen' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^myhome-termine-.*\.ics$/);
  const text = await (await import('node:fs/promises')).readFile(await file.path(), 'utf8');
  expect(text).toContain('SUMMARY:Zahnarzt');
  expect(text).toContain('TRIGGER:-PT60M');
  expect(errors).toEqual([]);
});

test('Abfallkalender: Rhythmus, Import der Kommune, Verschieben, Kalender', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const de = (iso: string) => iso.split('-').reverse().join('.');
  const ev = (uid: string, d: string, s: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;VALUE=DATE:${d.replace(/-/g, '')}\r\nSUMMARY:${s}\r\nEND:VEVENT\r\n`;
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${ev('p1', day(3), 'Papiertonne')}${ev('p2', day(31), 'Papiertonne')}${ev('g1', day(5), 'Gelber Sack')}END:VCALENDAR\r\n`;
  const file = info.outputPath('abfuhr.ics');
  await (await import('node:fs/promises')).writeFile(file, ics);

  await page.goto('/');
  await setup(page, 'Abfall Test Passphrase');
  await page.getByRole('button', { name: 'Organisation' }).click();
  await page.getByRole('button', { name: /^Abfallkalender/ }).click();
  await page.getByRole('button', { name: 'Abfallart anlegen' }).click();
  await page.getByLabel('Name').fill('Restmüll');
  await page.getByLabel('Erster Abfuhrtag').fill(day(1));
  await page.getByLabel('Alle … Wochen').fill('2');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(`${de(day(1))} · morgen`, { exact: false })).toBeVisible();

  // Import
  await page.getByRole('button', { name: 'Kalender der Kommune importieren' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei wählen' }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByText('3 künftige Termine', { exact: false })).toBeVisible();
  await expect(page.getByLabel(/„Papiertonne“/)).toHaveValue('neu:Papier|blau');
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(page.getByText('Papier', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Gelbe Tonne', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: 'e2e-out/37-abfall.png', fullPage: true });

  // Verschieben
  await page.getByRole('button', { name: /^Restmüll/ }).first().click();
  await page.getByLabel('Verschieben auf').fill(day(2));
  await page.getByRole('button', { name: 'Verschieben', exact: true }).click();
  await expect(page.getByText(`${de(day(2))}`, { exact: false }).first()).toBeVisible();
  await expect(page.getByText('verschoben', { exact: false }).first()).toBeVisible();

  // Kalender zeigt Abfuhr
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: /^Kalender/ }).click();
  await page.getByRole('tab', { name: 'Liste' }).click();
  await expect(page.getByText('Abfuhr', { exact: false }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('Inventar: Wohnung, Räume, Übernahme aus Bestellung, Verkauf', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Inventar Test Passphrase');
  // Bestellung geliefert -> ins Inventar
  await page.getByRole('button', { name: 'Organisation' }).click();
  await page.getByRole('button', { name: /Bestellungen & Retouren/ }).click();
  await page.getByRole('button', { name: 'Bestellung erfassen' }).click();
  await page.getByLabel('Was wurde bestellt?').fill('Waschmaschine WM 1');
  await page.getByLabel('Händler', { exact: true }).fill('Beispiel Elektro');
  await page.getByLabel('Betrag in €').fill('549,00');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Ins Inventar übernehmen')).toHaveCount(0);
  await page.getByRole('button', { name: 'Geliefert', exact: true }).click();
  await page.getByRole('button', { name: /Ins Inventar übernehmen/ }).click();
  await page.getByLabel('Kategorie').selectOption('Haushaltsgerät');
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await page.getByRole('button', { name: 'Im Inventar ansehen' }).click();
  await expect(page.getByTestId('gegenstand-preis')).toHaveText('549,00 €');
  await expect(page.getByText('Beispiel Elektro')).toBeVisible();
  await page.getByRole('button', { name: 'Inventar', exact: true }).click();

  // Raum anlegen, Gegenstand umziehen, weiterer Gegenstand
  await expect(page.getByTestId('inventar-summe')).toHaveText('549,00 €');
  await page.getByRole('button', { name: 'Raum anlegen' }).click();
  await page.getByLabel('Name des Raums').fill('Bad');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: /Waschmaschine WM 1/ }).click();
  await page.getByRole('button', { name: 'Anderer Raum' }).click();
  await page.getByLabel('Neuer Raum').selectOption({ label: 'Bad' });
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await page.getByRole('button', { name: 'Inventar', exact: true }).click();
  await page.getByRole('button', { name: 'Gegenstand hinzufügen' }).click();
  await page.getByLabel('Bezeichnung').fill('Stuhl');
  await page.getByLabel('Kaufpreis je Stück in €').fill('35');
  await page.getByLabel('Menge').fill('2');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('gegenstand-preis')).toHaveText('70,00 €');
  await page.getByRole('button', { name: 'Verkauft oder entsorgt' }).click();
  await page.getByRole('button', { name: 'Entsorgt', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Inventar', exact: true }).click();
  await expect(page.getByTestId('inventar-summe')).toHaveText('549,00 €');
  await page.getByRole('button', { name: /^Bad/ }).click();
  await expect(page.getByRole('button', { name: /Waschmaschine WM 1/ })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/38-inventar.png', fullPage: true });
  await page.getByRole('button', { name: 'Verkauft & entsorgt' }).click();
  await expect(page.getByRole('button', { name: /Stuhl/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Garantie & Gewährleistung, Anleitungen: getrennte Fristen mit Herleitung, Korrektur, Pflege', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Garantie Test Passphrase');
  await page.getByRole('button', { name: 'Zuhause' }).click();
  await page.getByRole('button', { name: /Wohnungsinventar/ }).click();
  await page.getByRole('button', { name: 'Wohnung anlegen' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Gegenstand hinzufügen' }).click();
  await page.getByLabel('Bezeichnung').fill('Waschmaschine');
  await page.getByLabel('Hersteller').fill('Beispiel');
  await page.getByLabel('Kaufdatum').fill('2026-11-24');
  await page.getByLabel('Händler').fill('Beispiel Elektro');
  await expect(page.getByLabel('Gewährleistung eintragen (2 Jahre ab Kauf)')).toBeChecked();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('bis 24.11.2028 · Beweislastumkehr bis 24.11.2027')).toBeVisible();

  // Herstellergarantie 5 Jahre, dann manuell korrigieren
  await page.getByRole('button', { name: 'Garantie eintragen' }).click();
  await expect(page.getByLabel('Garantiegeber')).toHaveValue('Beispiel');
  await page.getByLabel('Jahre').fill('5');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: /Herstellergarantie/ }).click();
  await expect(page.getByTestId('deckung-ende')).toHaveText('bis 24.11.2031');
  await expect(page.getByText('Herstellergarantie von Beispiel: 5 Jahre ab 24.11.2026.')).toBeVisible();
  await page.getByRole('button', { name: 'Bearbeiten oder korrigieren' }).click();
  await page.getByText('Ende manuell korrigieren').click();
  await page.getByLabel('Korrigiertes Ende').fill('2032-01-31');
  await page.getByLabel('Woher stammt das Datum?').fill('Garantiezertifikat');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('bis 31.01.2032 (korrigiert)')).toBeVisible();

  // Pflege & Kundendienst
  await page.getByRole('button', { name: 'Pflegehinweise eintragen' }).click();
  await page.getByLabel('Pflegehinweise').fill('Flusensieb monatlich reinigen');
  await page.getByLabel('Kundendienst Telefon').fill('+49 30 1234567');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Flusensieb monatlich reinigen')).toBeVisible();
  await expect(page.getByRole('link', { name: /Kundendienst anrufen/ })).toHaveAttribute('href', 'tel:+49301234567');
  await page.screenshot({ path: 'e2e-out/39-gegenstand-garantie.png', fullPage: true });

  // Modulübersicht
  await page.getByRole('button', { name: 'Inventar', exact: true }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: /Garantie & Gewährleistung/ }).click();
  await expect(page.getByRole('button', { name: /Waschmaschine Gewährleistung/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Waschmaschine Herstellergarantie/ })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/40-garantie.png', fullPage: true });
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: /Bedienungsanleitungen/ }).click();
  await expect(page.getByRole('button', { name: /Waschmaschine/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Waschmaschine von der Wunschliste bis zur Wartung (Abnahme Phase 5)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const de = (iso: string) => iso.split('-').reverse().join('.');
  await page.goto('/');
  await setup(page, 'Waschmaschine Test Passphrase');
  // 1. Wunsch, 2. Kauf -> Bestellung
  await page.getByRole('button', { name: 'Organisation' }).click();
  await page.getByRole('button', { name: /Wunschliste/ }).click();
  await page.getByRole('button', { name: 'Wunsch hinzufügen' }).click();
  await page.getByLabel('Was wünschst du dir?').fill('Waschmaschine');
  await page.getByLabel('Aktueller Preis in €').fill('549');
  await page.getByLabel('Shop', { exact: true }).fill('Beispiel Elektro');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Gekauft', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Zur Bestellung' }).click();
  // 3. Lieferung -> Inventar mit Gewährleistung
  await page.getByRole('button', { name: 'Geliefert', exact: true }).click();
  await page.getByRole('button', { name: /Ins Inventar übernehmen/ }).click();
  await expect(page.getByLabel('Gewährleistung eintragen (2 Jahre ab Lieferung)')).toBeChecked();
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await page.getByRole('button', { name: 'Im Inventar ansehen' }).click();
  await expect(page.getByTestId('gegenstand-preis')).toHaveText('549,00 €');
  // 5. Gewährleistung 2 Jahre ab heute
  const twoYears = (() => { const d = new Date(); d.setFullYear(d.getFullYear() + 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  await expect(page.getByText(`bis ${de(twoYears)}`, { exact: false }).first()).toBeVisible();
  // 7. Wartungsplan aus Vorschlag
  await page.getByRole('button', { name: 'Wartungsplan', exact: true }).click();
  await page.getByRole('button', { name: 'Trommelreinigung (Waschmaschine)' }).click();
  await expect(page.getByLabel('Alle')).toHaveValue('30');
  await page.getByLabel('Erste Fälligkeit').fill(day(0));
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('heute fällig · alle 30 Tage nach Erledigung')).toBeVisible();
  await page.getByRole('button', { name: /Trommelreinigung/ }).first().click();
  await page.getByRole('button', { name: 'Erledigt', exact: true }).click();
  await page.getByLabel('Kosten in € (optional)').fill('4,99');
  await page.getByRole('button', { name: 'Als erledigt speichern' }).click();
  await expect(page.getByText(`fällig ${de(day(30))} · alle 30 Tage nach Erledigung`)).toBeVisible();
  // Reparatur: Hinweis auf laufende Gewährleistung
  await page.getByRole('button', { name: 'Reparatur', exact: true }).click();
  await expect(page.getByText(`Gewährleistung läuft bis ${de(twoYears)} (Verkäufer: Beispiel Elektro)`, { exact: false })).toBeVisible();
  await page.getByLabel('Worum geht es?').fill('Pumpe brummt');
  await page.getByLabel('Abwicklung').selectOption({ label: 'über Gewährleistung' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.screenshot({ path: 'e2e-out/41-waschmaschine.png', fullPage: true });
  // Aufgabe für die nächste Wartung existiert
  await page.getByRole('button', { name: 'Organisation' }).click();
  await page.getByRole('button', { name: /^Aufgaben/ }).click();
  await expect(page.getByText('Wartung: Trommelreinigung (Waschmaschine)')).toBeVisible();
  // Übersicht Wartung
  await page.getByRole('button', { name: 'Zuhause' }).click();
  await page.getByRole('button', { name: /Wartung & Reparaturen/ }).click();
  await expect(page.getByText('Offene Reparaturen & Reklamationen')).toBeVisible();
  await expect(page.getByText('Wartung: Trommelreinigung (Waschmaschine)')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/42-wartung.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Mietwohnung: Vertrag, Mieterhöhung mit Hinweis, Kündigungsrechner, Nebenkosten, Mangel mit Schreiben', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const y = new Date().getFullYear();
  await page.goto('/');
  await setup(page, 'Miete Test Passphrase');
  await page.getByRole('button', { name: 'Zuhause' }).click();
  await page.getByRole('button', { name: /Mietwohnung/ }).click();
  await page.getByRole('button', { name: 'Mietvertrag anlegen' }).click();
  await page.getByLabel('Vermieter', { exact: true }).fill('Beispiel Vermietung');
  await page.getByLabel('Mietbeginn').fill(`${y - 1}-03-01`);
  await page.getByLabel('Kaltmiete in €').fill('700');
  await page.getByLabel('Nebenkosten in €').fill('150');
  await page.getByLabel('Heizkosten in €').fill('80');
  await page.getByLabel('Kaution in €').fill('2.100');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('miete-gesamt')).toHaveText('930,00 €');

  // Mieterhöhung über 15 % zeigt Hinweis
  await page.getByRole('button', { name: 'Mietänderung' }).click();
  await page.getByLabel('Gültig ab').fill(`${y + 1}-01-01`);
  await page.getByLabel('Kaltmiete in €').fill('850');
  await expect(page.getByText('Kappungsgrenze', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/ab 01\.01\.\d{4} · Mieterhöhung/)).toBeVisible();

  // Kündigungsrechner
  await page.getByRole('button', { name: 'Kündigung berechnen' }).click();
  await page.getByLabel('Wenn die Kündigung zugeht am').fill(`${y + 1}-03-02`);
  await expect(page.getByTestId('mietende')).toHaveText(`31.05.${y + 1}`);
  await page.keyboard.press('Escape');

  // Nebenkosten: Guthaben
  await page.getByRole('button', { name: 'Nebenkosten', exact: true }).click();
  await page.getByRole('button', { name: 'Abrechnung erfassen' }).click();
  await page.getByLabel('Deine Kosten laut Abrechnung in €').fill('1.700');
  await page.getByLabel('Deine Vorauszahlungen in €').fill('1.800');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/Guthaben 100,00 €/)).toBeVisible();
  await page.getByText(/Guthaben 100,00 €/).click();
  await expect(page.getByText('Einwendungen spätestens bis', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Guthaben erhalten' }).click();

  // Mangel mit Schreiben
  await page.getByRole('button', { name: 'Mängel', exact: true }).click();
  await page.getByRole('button', { name: 'Mangel erfassen' }).click();
  await page.getByLabel('Was ist kaputt?').fill('Heizung im Bad kalt');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: /Heizung im Bad kalt/ }).click();
  await expect(page.getByText('§ 536c', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Schreiben festhalten' }).click();
  await expect(page.getByLabel('Betreff')).toHaveValue('Mängelanzeige: Heizung im Bad kalt');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog').getByText('Mängelanzeige: Heizung im Bad kalt')).toBeVisible();
  await page.getByRole('button', { name: 'Heute gemeldet' }).click();
  await expect(page.getByRole('button', { name: /Heizung im Bad kalt gemeldet/ })).toBeVisible();
  await page.getByRole('button', { name: 'Schriftverkehr' }).click();
  await expect(page.getByText('Mängelanzeige: Heizung im Bad kalt')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/43-mietwohnung.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Einzug: Umzug mit Checkliste, Übergabeprotokoll; Notfallzentrale mit Notfallblatt', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const y = new Date().getFullYear();
  await page.goto('/');
  await setup(page, 'Einzug Test Passphrase');
  await page.getByRole('button', { name: 'Zuhause' }).click();
  await page.getByRole('button', { name: /Wohnungsinventar/ }).click();
  await page.getByRole('button', { name: 'Wohnung anlegen' }).click();
  await page.getByLabel('Bezeichnung').fill('Testwohnung');
  await page.getByLabel('Adresse (optional)').fill('Beispielweg 1, 12345 Musterstadt');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();

  // Umzug mit Checkliste
  await page.getByRole('button', { name: /Einzugsplanung/ }).click();
  await page.getByRole('button', { name: 'Umzug planen' }).click();
  await page.getByLabel('Umzugstag').fill(`${y + 1}-03-01`);
  await page.getByLabel('Neue Wohnung').selectOption({ label: 'Testwohnung' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  const view = page.getByRole('dialog');
  await expect(view.getByText('Checkliste (0 von 12 erledigt)')).toBeVisible();
  await expect(view.getByText(`bis 15.03.${y + 1}`).first()).toBeVisible();
  await view.getByRole('checkbox', { name: 'Nachsendeauftrag einrichten' }).click();
  await expect(view.getByText('Checkliste (1 von 12 erledigt)')).toBeVisible();
  await page.keyboard.press('Escape');

  // Übergabeprotokoll mit Zählerstand und Schaden
  await page.getByRole('button', { name: 'Übergabeprotokolle' }).click();
  await page.getByRole('button', { name: 'Übergabeprotokoll anlegen' }).click();
  await page.getByLabel('Schlüssel').fill('2 Wohnung, 1 Keller');
  await page.getByRole('button', { name: 'Speichern' }).click();
  const h = page.getByRole('dialog');
  await h.getByRole('button', { name: 'Zählerstand erfassen' }).click();
  await page.getByLabel('Zählernummer').fill('S-1');
  await page.getByLabel(/^Stand/).fill('12.345,6');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Strom: 12345,6 kWh')).toBeVisible();
  await page.getByRole('button', { name: 'Schaden notieren' }).click();
  await page.getByLabel('Beschreibung').fill('Kratzer im Parkett');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Kratzer im Parkett')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/44-uebergabe.png', fullPage: true });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Zurück' }).click();

  // Aufgaben enthalten die Checkliste
  // Notfallzentrale
  await page.getByRole('button', { name: /Notfallzentrale/ }).click();
  await expect(page.getByRole('link', { name: 'Feuerwehr und Rettungsdienst anrufen' })).toHaveAttribute('href', 'tel:112');
  await expect(page.getByText('Beispielweg 1, 12345 Musterstadt', { exact: true })).toBeVisible();
  await page.getByText('Sicherungskasten').click();
  await page.getByLabel('Wo genau?').fill('Flur links hinter der Garderobe');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Flur links hinter der Garderobe')).toBeVisible();
  await page.getByRole('button', { name: 'Hinzufügen' }).first().click();
  await page.getByLabel('Bezeichnung').fill('Hausärztin Test');
  await page.getByLabel('Telefon').fill('030 1234-56');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('link', { name: 'Hausärztin Test anrufen' })).toHaveAttribute('href', 'tel:030123456');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText(/MyHome · Notfallblatt · Testwohnung/)).toBeVisible();
  await page.screenshot({ path: 'e2e-out/45-notfallblatt.png', fullPage: true });
  await page.emulateMedia({ media: 'screen' });
  expect(errors).toEqual([]);
});

test('Vorräte: MHD und Verbrauchsdatum, Öffnen, Teilverbrauch, Mindestbestand', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const iso = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await page.goto('/');
  await setup(page, 'Vorrat Test Passphrase');
  await page.getByRole('button', { name: 'Haushalt', exact: true }).click();
  await page.getByRole('button', { name: /^Vorräte/ }).click();

  // Hackfleisch mit überschrittenem Verbrauchsdatum
  await page.getByRole('button', { name: 'Lebensmittel hinzufügen' }).click();
  await page.getByLabel('Lebensmittel', { exact: true }).fill('Hackfleisch');
  await page.getByLabel('Menge').fill('500');
  await page.getByLabel('Einheit').selectOption('g');
  await page.getByLabel('Lagerort', { exact: true }).selectOption('kuehlschrank');
  await page.getByLabel('Verbrauchsdatum – zu verbrauchen bis').fill(iso(-1));
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByText('Hackfleisch · 500 g')).toBeVisible();
  await expect(page.getByText('nicht essen', { exact: true })).toBeVisible();

  // Milch mit MHD in der Zukunft
  await page.getByRole('button', { name: 'Lebensmittel hinzufügen' }).click();
  await page.getByLabel('Lebensmittel', { exact: true }).fill('Milch');
  await page.getByLabel('Menge').fill('2');
  await page.getByLabel('Einheit').selectOption('l');
  await page.getByLabel('Lagerort', { exact: true }).selectOption('kuehlschrank');
  await page.getByLabel('MHD – mindestens haltbar bis').fill(iso(20));
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByText('Milch · 2 l')).toBeVisible();

  // Produkt Milch: Mindestbestand und Haltbarkeit nach Öffnen
  await page.getByRole('button', { name: 'Produkte', exact: true }).click();
  await page.getByText('Milch', { exact: true }).click();
  await page.getByLabel('Mindestbestand (l)').fill('2');
  await page.getByLabel('Nach dem Öffnen haltbar (Tage)').fill('1');
  await page.getByRole('button', { name: 'Speichern' }).click();

  // Öffnen und Teilverbrauch → unter Mindestbestand
  await page.getByRole('button', { name: 'Vorrat', exact: true }).click();
  await page.getByText('Milch · 2 l').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Geöffnet' }).click();
  await expect(sheet.getByText(/Nach dem Öffnen haltbar bis/)).toBeVisible();
  await sheet.getByLabel('Teilmenge (l)').fill('0,5');
  await sheet.getByRole('button', { name: 'Verbrauchen' }).click();
  await expect(page.getByText('Noch 1,5 l übrig')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Produkte', exact: true }).click();
  await expect(page.getByText('fehlt 0,5')).toBeVisible();

  // Hackfleisch entsorgen, Verbrauch zeigt es
  await page.getByRole('button', { name: 'Vorrat', exact: true }).click();
  await page.getByText('Hackfleisch · 500 g').click();
  await expect(page.getByRole('dialog').getByText('Verbrauchsdatum überschritten – nicht mehr essen')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/46-vorrat.png', fullPage: true });
  await page.getByRole('dialog').getByRole('button', { name: 'Weggeworfen' }).click();
  await page.getByRole('button', { name: 'Verbrauch', exact: true }).click();
  await expect(page.getByText('500 g weggeworfen')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Vorräte: Barcode per Foto erkennen und Produkt wiederfinden', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  await setup(page, 'Barcode Test Passphrase');
  await page.getByRole('button', { name: 'Haushalt', exact: true }).click();
  await page.getByRole('button', { name: /^Vorräte/ }).click();
  await page.getByRole('button', { name: 'Lebensmittel hinzufügen' }).click();
  await page.getByLabel('Lebensmittel', { exact: true }).fill('Haferflocken');
  await page.getByRole('button', { name: 'Scannen' }).click();
  await page.getByRole('dialog', { name: 'Barcode scannen' }).locator('input[type=file]').setInputFiles('e2e/fixtures/ean13-4000000123453.png');
  await expect(page.getByLabel('Barcode (optional)')).toHaveValue('4000000123453', { timeout: 15000 });
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByText('Haferflocken · 1 Stück')).toBeVisible();
  // zweites Mal: Barcode findet das Produkt
  await page.getByRole('button', { name: 'Lebensmittel hinzufügen' }).click();
  await page.getByRole('button', { name: 'Scannen' }).click();
  await page.getByRole('dialog', { name: 'Barcode scannen' }).locator('input[type=file]').setInputFiles('e2e/fixtures/ean13-4000000123453.png');
  await expect(page.getByLabel('Lebensmittel', { exact: true })).toHaveValue('Haferflocken', { timeout: 15000 });
  await expect(page.getByText(/Bekanntes Produkt: Haferflocken/)).toBeVisible();
  // nur eigene Adresse angefragt (kein CDN, keine Produktdatenbank)
  const origin = new URL(page.url()).origin;
  expect(requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('Einkaufsliste: Vorschlag aus Mindestbestand, abhaken, abschließen mit Vorrat und Buchung', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Einkauf Test Passphrase');
  await page.locator('.tile').getByText('Noch kein Konto').click();
  await page.getByRole('button', { name: '+ Konto' }).click();
  await page.getByLabel('Name').fill('Girokonto');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Haushalt', exact: true }).click();

  // Produkt mit Mindestbestand
  await page.getByRole('button', { name: /^Vorräte/ }).click();
  await page.getByRole('button', { name: 'Produkte', exact: true }).click();
  await page.getByRole('button', { name: 'Produkt anlegen' }).click();
  await page.getByLabel('Bezeichnung').fill('Milch');
  await page.getByLabel('Einheit').selectOption('l');
  await page.getByLabel('Üblicher Lagerort').selectOption('kuehlschrank');
  await page.getByLabel('Mindestbestand (l)').fill('2');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();

  // Einkaufsliste
  await page.getByRole('button', { name: /^Einkaufsliste/ }).click();
  await page.getByRole('button', { name: '+ Milch (2 l)' }).click();
  await page.getByLabel('Was brauchst du?').fill('Brot');
  await page.getByRole('button', { name: 'Auf die Liste' }).click();
  await page.getByLabel('Was brauchst du?').fill('Kaffee');
  await page.getByRole('button', { name: 'Auf die Liste' }).click();
  await page.getByText('Milch', { exact: true }).click();
  await page.getByLabel('Preis in € (für diese Menge)').fill('2,38');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('checkbox', { name: 'Milch abhaken' }).click();
  await page.getByRole('checkbox', { name: 'Brot abhaken' }).click();
  await expect(page.getByText('Im Wagen (2) · 2,38 €')).toBeVisible();
  await page.getByRole('button', { name: 'Einkauf abschließen' }).click();
  await page.getByLabel('Geschäft').fill('Beispielmarkt');
  await page.getByLabel('Betrag laut Kassenbon in €').fill('5,87');
  await page.getByLabel('Im Haushaltsbuch buchen').selectOption({ label: 'Girokonto' });
  await page.getByRole('button', { name: 'Abschließen', exact: true }).click();
  await expect(page.getByText('1 in den Vorrat, gebucht, 1 offen übertragen')).toBeVisible();
  await expect(page.getByText('Kaffee', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/47-einkauf.png', fullPage: true });
  await page.getByRole('button', { name: 'Erledigte Einkäufe' }).click();
  await expect(page.getByText('5,87 €')).toBeVisible();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: /^Vorräte/ }).click();
  await expect(page.getByText('Milch · 2 l')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Kochbuch: Rezept mit Vorratsabgleich, Portionen, Kosten, Wochenplan, Kochen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Kochbuch Test Passphrase');
  await page.getByRole('button', { name: 'Haushalt', exact: true }).click();

  // Vorrat: 500 g Nudeln mit Preis
  await page.getByRole('button', { name: /^Vorräte/ }).click();
  await page.getByRole('button', { name: 'Produkte', exact: true }).click();
  await page.getByRole('button', { name: 'Produkt anlegen' }).click();
  await page.getByLabel('Bezeichnung').fill('Nudeln');
  await page.getByLabel('Einheit').selectOption('g');
  await page.getByLabel('Preis in €').fill('1,29');
  await page.getByLabel('für Menge (g)').fill('500');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Vorrat', exact: true }).click();
  await page.getByRole('button', { name: 'Lebensmittel hinzufügen' }).click();
  await page.getByLabel('Lebensmittel', { exact: true }).fill('Nudeln');
  await page.getByLabel('Menge').fill('500');
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();

  // Rezept
  await page.getByRole('button', { name: /^Kochbuch/ }).click();
  await page.getByRole('button', { name: 'Rezept anlegen' }).click();
  await page.getByLabel('Titel').fill('Tomatennudeln');
  await page.getByLabel('Portionen').fill('2');
  await page.getByLabel('Menge Zutat 1').fill('250');
  await page.getByLabel('Einheit Zutat 1').selectOption('g');
  await page.getByLabel('Zutat 1', { exact: true }).fill('Nudeln');
  await page.getByLabel('Menge Zutat 2').fill('1');
  await page.getByLabel('Einheit Zutat 2').selectOption('Dose');
  await page.getByLabel('Zutat 2', { exact: true }).fill('Tomaten');
  await page.getByLabel('Zubereitung').fill('Nudeln kochen, Tomaten erhitzen, mischen.');
  await page.getByRole('button', { name: 'Speichern' }).click();
  const v = page.getByRole('dialog', { name: 'Tomatennudeln' });
  await expect(v.getByText('250 g Nudeln')).toBeVisible();
  await expect(v.getByTestId('kosten')).toContainText('0,65 €');
  await v.getByRole('button', { name: 'Mehr Portionen' }).click();
  await v.getByRole('button', { name: 'Mehr Portionen' }).click();
  await expect(v.getByTestId('portionen')).toHaveText('4 Portionen');
  await expect(v.getByText('500 g Nudeln')).toBeVisible();
  await v.getByRole('button', { name: 'Fehlendes auf die Einkaufsliste' }).click();
  await expect(page.getByText('1 auf die Einkaufsliste')).toBeVisible();

  // Wochenplan und Kochen
  await v.getByRole('button', { name: 'In den Wochenplan' }).click();
  await page.getByRole('button', { name: 'Einplanen' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Wochenplan' }).click();
  await page.getByText(/^Abend: Tomatennudeln/).click();
  await page.getByRole('dialog', { name: 'Tomatennudeln' }).getByRole('button', { name: 'Gekocht' }).click();
  await expect(page.getByText('Gekocht, Zutaten aus dem Vorrat abgebucht')).toBeVisible();
  await expect(page.getByText(/4 Portionen · gekocht/)).toBeVisible();
  await page.screenshot({ path: 'e2e-out/48-kochbuch.png', fullPage: true });
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: /^Vorräte/ }).click();
  await expect(page.getByText('Noch keine Vorräte erfasst')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Putzen: Vorschlag für das Bad, erledigen, Abhaken in Aufgaben wird übernommen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Putzen Test Passphrase');
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click();
  await page.getByRole('button', { name: /Wohnungsinventar/ }).click();
  await page.getByRole('button', { name: 'Wohnung anlegen' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Raum anlegen' }).click();
  await page.getByLabel('Name des Raums').fill('Bad');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Haushalt', exact: true }).click();
  await page.getByRole('button', { name: /^Reinigung/ }).click();

  await page.getByRole('button', { name: 'Nach Raum' }).click();
  await page.getByLabel('Raum', { exact: true }).selectOption({ label: 'Bad' });
  await page.getByRole('button', { name: '+ Toilette und Waschbecken putzen' }).click();
  await page.getByRole('button', { name: '+ Staubsaugen' }).click();
  await expect(page.getByText('jede Woche nach Erledigung · nächstes Mal', { exact: false }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Fällig', exact: true }).click();
  await page.getByRole('button', { name: 'Toilette und Waschbecken putzen erledigt' }).click();
  await expect(page.getByText('Erledigt, nächster Termin geplant')).toBeVisible();
  await expect(page.getByText('Letzte 7 Tage: 15 Minuten geputzt.')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/49-putzen.png', fullPage: true });

  // in Aufgaben abhaken
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Organisation', exact: true }).click();
  await page.getByRole('button', { name: /^Aufgaben/ }).click();
  await page.getByRole('button', { name: '„Staubsaugen (Bad)“ erledigt' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Haushalt', exact: true }).click();
  await page.getByRole('button', { name: /^Reinigung/ }).click();
  await expect(page.getByText('Nichts fällig')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Wäsche: Programm mit Waschmittel aus dem Vorrat, Waschgang bis weggeräumt', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Waesche Test Passphrase');
  await page.getByRole('button', { name: 'Haushalt', exact: true }).click();
  await page.getByRole('button', { name: /^Vorräte/ }).click();
  await page.getByRole('button', { name: 'Lebensmittel hinzufügen' }).click();
  await page.getByLabel('Lebensmittel', { exact: true }).fill('Colorwaschmittel');
  await page.getByLabel('Menge').fill('1000');
  await page.getByLabel('Einheit').selectOption('ml');
  await page.getByLabel('Kategorie').selectOption('Waschmittel');
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByText('Colorwaschmittel · 1000 ml')).toBeVisible();
  await page.getByRole('button', { name: 'Zurück' }).click();

  await page.getByRole('button', { name: /^Wäsche/ }).click();
  await page.getByRole('button', { name: 'Programme', exact: true }).click();
  await page.getByRole('button', { name: 'Übliche Programme anlegen' }).click();
  await page.getByRole('button', { name: /^Buntwäsche/ }).click();
  await page.getByLabel('Waschmittel', { exact: true }).selectOption({ label: 'Colorwaschmittel' });
  await page.getByLabel('Menge ml').first().fill('75');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('75 ml Colorwaschmittel, reicht für 13 Wäschen', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Waschen', exact: true }).click();
  await page.getByRole('button', { name: 'Buntwäsche', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Aus dem Vorrat abbuchen: 75 ml Colorwaschmittel')).toBeVisible();
  await sheet.getByLabel('Wäsche (optional)').fill('Jeans');
  await sheet.getByRole('button', { name: 'Starten' }).click();
  await expect(page.getByTestId('waschgang-status')).toHaveText(/läuft, fertig ca\. \d\d:\d\d/);
  await page.screenshot({ path: 'e2e-out/50-waesche.png', fullPage: true });
  await page.getByRole('button', { name: 'Buntwäsche aufhängen' }).click();
  await expect(page.getByTestId('waschgang-status')).toHaveText('trocknet (Wäscheständer/Leine)');
  await page.getByRole('button', { name: 'Buntwäsche weggeräumt' }).click();
  await expect(page.getByText('Keine Wäsche in Arbeit')).toBeVisible();
  await expect(page.getByText('Zuletzt gewaschen')).toBeVisible();

  await page.getByRole('button', { name: 'Waschmittel', exact: true }).click();
  await expect(page.getByText('925 ml · reicht für ca. 12 Wäschen')).toBeVisible();
  await expect(page.getByText('1 Waschgang', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Strom: Zähler anlegen, Stände erfassen, Sprung bestätigen, Tarif und Prognose', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const iso = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await page.goto('/');
  await setup(page, 'Strom Test Passphrase');
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click();
  await page.getByRole('button', { name: /^Strom & Energie/ }).click();
  await page.getByRole('button', { name: 'Zähler anlegen' }).click();
  await page.getByLabel('Zählernummer').fill('1EBZ0100');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Noch kein Zählerstand')).toBeVisible();

  for (const [d, v] of [[-90, '700'], [-60, '1000'], [-30, '1300,5']] as const) {
    await page.getByRole('button', { name: 'Strom: Zählerstand erfassen' }).click();
    const s = page.getByRole('dialog');
    await s.getByLabel('Zählerstand (kWh)').fill(v);
    await s.getByLabel('Datum').fill(iso(d));
    await s.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Zählerstand gespeichert')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await expect(page.getByText('1300,5 kWh')).toBeVisible();

  // Tippfehler: Sprung wird gemeldet, Bestätigung nötig
  await page.getByRole('button', { name: 'Strom: Zählerstand erfassen' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Zählerstand (kWh)').fill('9000');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet.getByText(/mehr als dreimal so hoch/)).toBeVisible();
  await sheet.getByLabel('Zählerstand (kWh)').fill('1610');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('1610 kWh')).toBeVisible();

  // Kleinerer Stand ist ein Fehler
  await page.getByRole('button', { name: 'Strom: Zählerstand erfassen' }).click();
  await sheet.getByLabel('Zählerstand (kWh)').fill('1500');
  await sheet.getByLabel('Datum').fill(iso(1));
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet.getByRole('alert')).toContainText('nicht kleiner');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Tarif mit Abschlag → Prognose
  await page.getByRole('button', { name: 'Tarif anlegen' }).click();
  const t = page.getByRole('dialog');
  await t.getByLabel('Anbieter').fill('Stadtwerke Beispiel');
  await t.getByLabel('Arbeitspreis (€ je kWh, brutto)').fill('0,30');
  await t.getByLabel('Grundpreis € im Jahr').fill('120');
  await t.getByLabel('Abschlag € im Monat').fill('80');
  await t.getByLabel('Gültig ab').fill(iso(-90));
  await t.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Stadtwerke Beispiel: 0,3 € je kWh')).toBeVisible();
  await expect(page.getByText(/^Prognose bis /)).toBeVisible();

  await page.getByText('1610 kWh').click();
  const d = page.getByRole('dialog');
  await expect(d.getByText('Verbrauch je Monat')).toBeVisible();
  await expect(d.getByTestId('prognose-kosten')).toHaveText(/\d+,\d\d €/);
  await expect(d.getByText(/Prognose, kein Messwert/)).toBeVisible();
  await expect(d.getByText('manuell abgelesen').first()).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e-out/51-strom.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Raumklima: Außen- und Raumwert, Lüftungsempfehlung, Schimmelrisiko, Heizplan', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Klima Test Passphrase');
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click();
  await page.getByRole('button', { name: /Wohnungsinventar/ }).click();
  await page.getByRole('button', { name: 'Wohnung anlegen' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Raum anlegen' }).click();
  await page.getByLabel('Name des Raums').fill('Bad');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: /^Heizung & Raumklima/ }).click();

  await page.getByText('Noch kein Außenwert').click();
  let s = page.getByRole('dialog');
  await s.getByLabel('Temperatur °C').fill('0');
  await s.getByLabel('Luftfeuchte %').fill('85');
  await s.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('0 °C · 85 %')).toBeVisible();

  await page.getByRole('button', { name: 'Messwert erfassen' }).click();
  s = page.getByRole('dialog');
  await s.getByLabel('Wo?').selectOption({ label: 'Bad' });
  await s.getByLabel('Temperatur °C').fill('21');
  await s.getByLabel('Luftfeuchte %').fill('72');
  await s.getByLabel('Notiz').fill('nach dem Duschen');
  await s.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Schimmelrisiko', { exact: true })).toBeVisible();
  await page.getByText('21 °C · 72 %').click();
  const d = page.getByRole('dialog');
  await expect(d.getByText(/^Lüften: \d+ Minuten Stoßlüften$/)).toBeVisible();
  await expect(d.getByText('Schimmelrisiko hoch')).toBeVisible();
  await expect(d.getByText(/Außenluft ist trockener/)).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e-out/52-raumklima.png', fullPage: true });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Heizpläne', exact: true }).click();
  await page.getByRole('button', { name: 'Heizplan anlegen' }).click();
  s = page.getByRole('dialog');
  await s.getByLabel('Raum', { exact: true }).selectOption({ label: 'Bad' });
  await s.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Bad: Alltag')).toBeVisible();
  await page.getByRole('button', { name: 'Zähler & Kosten' }).click();
  await expect(page.getByRole('button', { name: 'Zähler anlegen' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Simulator: Fehlerfälle im Simulationsraum, Daten nur dort sichtbar', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Simulator Test Passphrase');
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /Datenraum/ }).click();
  await expect(page.getByText('Fehlerfälle', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Simulationsraum öffnen' }).click();
  await page.getByRole('button', { name: 'Wechseln', exact: true }).click();
  await page.getByText('Fehlerfälle', { exact: true }).click();
  const r = page.getByRole('dialog', { name: 'Simulationsbericht' });
  await expect(r.getByText('Zähler zurückgesetzt: abgefangen')).toBeVisible({ timeout: 30_000 });
  await expect(r.getByText('−40 °C im Wohnzimmer: abgefangen')).toBeVisible();
  await expect(r.getByText('nicht abgefangen')).toHaveCount(0);
  await page.screenshot({ path: 'e2e-out/53-simulator.png', fullPage: true });
  await r.getByRole('button', { name: 'Schließen', exact: true }).click();

  // Simulierte Daten sind unter Zuhause sichtbar und als simuliert gekennzeichnet
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click();
  await page.getByRole('button', { name: /^Strom & Energie/ }).click();
  await expect(page.getByText(/simuliert · Ø/)).toBeVisible();
  await page.getByRole('button', { name: 'Übersicht', exact: true }).click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /Datenraum/ }).click();
  await page.getByRole('button', { name: 'Zu persönlichen Daten wechseln' }).click();
  await page.getByRole('button', { name: 'Wechseln', exact: true }).click();
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click();
  await page.getByRole('button', { name: /^Strom & Energie/ }).click();
  await expect(page.getByRole('button', { name: 'Zähler anlegen' })).toBeVisible();
  await expect(page.getByText(/simuliert/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Smart Home: simulierte Geräte, Bestätigung für hohe Sicherheitsklasse, Zeitraffer', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Smart Home Test Passphrase');
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click();
  await page.getByRole('button', { name: /^Smart Home/ }).click();
  await expect(page.getByText(/Noch keine echten Geräte verbunden/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Beispielgeräte anlegen' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: 'Übersicht', exact: true }).click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /Datenraum/ }).click();
  await page.getByRole('button', { name: 'Simulationsraum öffnen' }).click();
  await page.getByRole('button', { name: 'Wechseln', exact: true }).click();
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click();
  await page.getByRole('button', { name: /^Smart Home/ }).click();
  await page.getByRole('button', { name: 'Beispielgeräte anlegen' }).click();
  const row = (n: string) => page.locator('div.row', { has: page.getByTestId(`zustand-${n}`) });
  await expect(page.getByTestId('zustand-Deckenlicht')).toHaveText('aus');
  await row('Deckenlicht').getByRole('button', { name: 'Einschalten' }).click();
  await expect(page.getByTestId('zustand-Deckenlicht')).toHaveText(/^an/);

  // Türschloss: Sicherheitsklasse hoch, Passphrase nötig
  const lockState = await page.getByTestId('zustand-Wohnungstür').textContent();
  await row('Wohnungstür').getByRole('button').nth(1).click();
  const c = page.getByRole('dialog', { name: 'Aktion bestätigen' });
  await c.getByLabel('Passphrase').fill('falsch falsch');
  await c.getByRole('button', { name: 'Mit Passphrase bestätigen' }).click();
  await expect(c.getByRole('alert')).toBeVisible();
  await c.getByLabel('Passphrase').fill('Smart Home Test Passphrase');
  await c.getByRole('button', { name: 'Mit Passphrase bestätigen' }).click();
  await expect(c).toHaveCount(0);
  await expect(page.getByTestId('zustand-Wohnungstür')).not.toHaveText(lockState ?? '');

  // Waschmaschine starten, Zeitraffer laufen lassen
  await row('Waschmaschine').getByRole('button', { name: 'Buntwäsche starten' }).click();
  await page.getByRole('button', { name: '3600×' }).click();
  await page.getByRole('button', { name: 'Zeitraffer starten' }).click();
  await expect(page.getByTestId('zeitraffer')).toHaveText(/simuliert/, { timeout: 10_000 });
  await page.getByRole('button', { name: 'Zeitraffer anhalten' }).click();
  await page.screenshot({ path: 'e2e-out/54-smarthome.png', fullPage: true });

  // Protokoll der Tür
  await page.getByTestId('zustand-Wohnungstür').click();
  const d = page.getByRole('dialog', { name: 'Wohnungstür' });
  await expect(d.getByText(/Klasse hoch/).first()).toBeVisible();
  await expect(d.getByText(/^(entriegeln|verriegeln): ok/).first()).toBeVisible();
  await d.press('Escape');

  // Zähler-Messgerät: ohne passenden Zähler ein Hinweis
  await page.getByTestId('zustand-Strom-Messgerät').click();
  const z = page.getByRole('dialog', { name: 'Strom-Messgerät' });
  await expect(z.getByText('Messwerte übernehmen', { exact: false }).first()).toBeVisible();
  await expect(z.getByText(/Kein passender Zähler \(kWh\)/)).toBeVisible();
  await z.press('Escape');

  // 11.8: Wassermelder simuliert auslösen, Diagnose mit getrenntem Gerät
  await page.getByTestId('zustand-Wassermelder Küche').click();
  const wm2 = page.getByRole('dialog', { name: 'Wassermelder Küche' });
  await wm2.getByRole('button', { name: 'Wasseralarm auslösen' }).click();
  await expect(wm2.getByTestId('geraet-zustand')).toHaveText('ALARM: Wasser erkannt');
  await wm2.getByRole('button', { name: 'Fehlerfall: Verbindung trennen' }).click();
  await wm2.press('Escape');
  await expect(page.getByText(/1 von 16 Geräten auffällig/)).toBeVisible();
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByTestId('diagnose-status').filter({ hasText: 'nicht erreichbar' })).toHaveCount(1);
  await page.screenshot({ path: 'e2e-out/55-smarthome-diagnose.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Automatisierungen: Szene mit Bestätigung, Regel mit Konflikt-Warnung und Trockenlauf', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Automation Test Passphrase');
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /Datenraum/ }).click();
  await page.getByRole('button', { name: 'Simulationsraum öffnen' }).click();
  await page.getByRole('button', { name: 'Wechseln', exact: true }).click();
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click();
  await page.getByRole('button', { name: /^Smart Home/ }).click();
  await page.getByRole('button', { name: 'Beispielgeräte anlegen' }).click();
  await expect(page.getByTestId('zustand-Deckenlicht')).toHaveText('aus');
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: /^Automatisierungen/ }).click();

  // Szene „Gehen“: Licht aus + Tür verriegeln (hoch) → Bestätigung
  await page.getByRole('button', { name: 'Szene anlegen' }).click();
  let s = page.getByRole('dialog', { name: 'Neue Szene' });
  await s.getByLabel('Name').fill('Gehen');
  await s.getByLabel('Gerät für Aktion').selectOption({ label: 'Deckenlicht' });
  await s.getByLabel('Befehl').selectOption({ label: 'Ausschalten' });
  await s.getByRole('button', { name: 'Aktion hinzufügen' }).click();
  await s.getByLabel('Gerät für Aktion').selectOption({ label: 'Wohnungstür' });
  await s.getByLabel('Befehl').selectOption({ label: 'Entriegeln' });
  await s.getByRole('button', { name: 'Aktion hinzufügen' }).click();
  await expect(s.getByText('Wohnungstür: Entriegeln 🔒')).toBeVisible();
  await s.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Szene Gehen ausführen' }).click();
  const c = page.getByRole('dialog', { name: 'Szene bestätigen' });
  await c.getByLabel('Passphrase').fill('Automation Test Passphrase');
  await c.getByRole('button', { name: 'Mit Passphrase bestätigen' }).click();
  await expect(page.getByText('Gehen: ok')).toBeVisible();

  // Regel: im Regel-Editor gibt es keine „hoch“-Befehle
  await page.getByRole('button', { name: 'Regeln', exact: true }).click();
  for (const [n, cmd] of [['Licht an 7', 'Einschalten'], ['Licht aus 7', 'Ausschalten']]) {
    await page.getByRole('button', { name: 'Regel anlegen' }).click();
    s = page.getByRole('dialog', { name: 'Neue Regel' });
    await s.getByLabel('Name').fill(n);
    await s.getByLabel('Uhrzeit').fill('07:00');
    await s.getByLabel('Gerät für Aktion').selectOption({ label: 'Wohnungstür' });
    await expect(s.getByLabel('Befehl').locator('option')).toHaveCount(0);
    await s.getByLabel('Gerät für Aktion').selectOption({ label: 'Deckenlicht' });
    await s.getByLabel('Befehl').selectOption({ label: cmd });
    await s.getByRole('button', { name: 'Aktion hinzufügen' }).click();
    await s.getByRole('button', { name: 'Speichern' }).click();
    await expect(s).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Regel Licht an 7 aktiv' }).click();
  await expect(page.getByRole('button', { name: 'Regel Licht an 7 aktiv' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Regel Licht aus 7 aktiv' }).click();
  const w = page.getByRole('dialog', { name: 'Warnungen' });
  await expect(w.getByText(/„Licht an 7“ schaltet Deckenlicht/)).toBeVisible();
  await w.getByRole('button', { name: 'Nicht aktivieren' }).click();
  await expect(page.getByRole('button', { name: 'Regel Licht aus 7 aktiv' })).toHaveAttribute('aria-pressed', 'false');

  // Trockenlauf
  await page.getByText('Licht an 7', { exact: true }).click();
  const r = page.getByRole('dialog', { name: 'Licht an 7' });
  await r.getByRole('button', { name: 'Trockenlauf' }).click();
  await expect(r.getByText(/Deckenlicht: ein \(geplant\)/)).toBeVisible();
  await page.screenshot({ path: 'e2e-out/55-automationen.png', fullPage: true });
  await r.getByRole('button', { name: 'Schließen', exact: true }).click();
  await page.getByRole('button', { name: 'Verlauf', exact: true }).click();
  await expect(page.getByText(/Trockenlauf · von Hand/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('Assistent: Warum? mit Datenpunkten, Später, Regel abschalten, Schwelle ändern', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await setup(page, 'Assistent Test Passphrase');
  await page.getByRole('button', { name: 'Noch kein Backup erstellt' }).click();
  await expect(page.getByText('Letztes Backup')).toBeVisible();
  await expect(page.getByText('noch keins')).toBeVisible();
  await expect(page.getByText(/Nächster Schritt:/)).toBeVisible();
  await page.getByRole('button', { name: 'Einstellungen öffnen' }).click();
  await expect(page.getByRole('heading', { name: /Backup/ }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Zurück' }).first().click();
  await page.getByRole('button', { name: 'Noch kein Backup erstellt' }).click();
  await page.getByTestId('hinweis').filter({ hasText: 'Noch kein Backup erstellt' }).getByRole('button', { name: 'Morgen' }).click();
  await expect(page.getByRole('button', { name: 'Noch kein Backup erstellt' })).toHaveCount(0);

  await page.getByRole('button', { name: /^Assistent: Hinweise und Regeln|^Alle \d+ Hinweise/ }).click();
  await page.getByRole('button', { name: 'Früher', exact: true }).click();
  await expect(page.getByText(/zurückgestellt bis/)).toBeVisible();
  await page.getByRole('button', { name: 'Wieder anzeigen' }).first().click();
  await page.getByRole('button', { name: 'Hinweise', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Noch kein Backup erstellt' })).toBeVisible();

  await page.getByRole('button', { name: 'Regeln', exact: true }).click();
  await expect(page.getByText('Warnt, wenn das letzte erfolgreiche Backup älter als die eingestellte Anzahl Tage ist.')).toBeVisible();
  await expect(page.getByText('Meldet einzelne Ausgaben der letzten 14 Tage, die deutlich über dem Üblichen ihrer Kategorie liegen.')).toBeVisible();
  await expect(page.getByLabel('Mindestens so viel mal der Median')).toHaveValue('3');
  const field = page.getByLabel('Backup älter als');
  await field.fill('99');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/bitte eine ganze Zahl von 1 bis 60/)).toBeVisible();
  await field.fill('14');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Schwelle gespeichert')).toBeVisible();
  await page.getByRole('button', { name: 'Regel core.backup-alt aktiv' }).click();
  await expect(page.getByRole('button', { name: 'Regel core.backup-alt aktiv' })).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: 'e2e-out/56-assistent-regeln.png', fullPage: false });
  await expect(page.getByText('Schlägt Rezepte vor, die Vorräte verwenden, die in den nächsten Tagen ablaufen (Resteverwertung).')).toBeVisible();
  await expect(page.getByLabel('Ab Anteil der Versicherungssumme')).toHaveValue('90');
  await page.getByRole('button', { name: 'Hinweise', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Noch kein Backup erstellt' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  const week = page.getByTestId('wochenrueckblick');
  await expect(week.getByText('Ausgaben')).toBeVisible();
  await expect(week.getByText('Fristen in 14 Tagen')).toBeVisible();
  await expect(week.getByText('Noch offen')).toBeVisible();
  await page.screenshot({ path: 'e2e-out/57-assistent-woche.png', fullPage: false });
  expect(errors).toEqual([]);
});

test('Schnellerfassung per Link: Hinweis vor der Einrichtung, Vorausfüllen, Bestätigen, ungültiger Link, Link-Baukasten', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/neu?typ=test');
  await expect(page.getByTestId('link-in-safari')).toBeVisible();
  await expect(page).not.toHaveURL(/#\/neu/);
  await setup(page, 'Link Test Passphrase Eins');
  await expect(page.getByTestId('link-test')).toBeVisible();
  await page.getByRole('button', { name: 'OK', exact: true }).click();

  await page.evaluate(() => { location.hash = '#/neu?typ=einkauf&artikel=Hafermilch&menge=2'; });
  await expect(page.getByRole('dialog', { name: 'Einkauf aus Link' })).toBeVisible();
  await expect(page.getByLabel('Artikel')).toHaveValue('Hafermilch');
  await expect(page.getByLabel('Menge (optional)')).toHaveValue('2');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Auf die Einkaufsliste gesetzt')).toBeVisible();

  await page.evaluate(() => { location.hash = '#/neu?typ=aufgabe&titel=Pfand%20wegbringen&faellig=morgen'; });
  await expect(page.getByLabel('Aufgabe', { exact: true })).toHaveValue('Pfand wegbringen');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Aufgabe gespeichert')).toBeVisible();

  await page.evaluate(() => { location.hash = '#/neu?typ=ausgabe&betrag=abc'; });
  await expect(page.getByRole('dialog', { name: 'Link nicht lesbar' })).toContainText('Betrag ungültig');
  await page.getByRole('button', { name: 'OK', exact: true }).click();

  await page.getByRole('button', { name: 'Einstellungen' }).first().click();
  await page.getByRole('button', { name: /iPhone-Integration/ }).click();
  await page.getByRole('radio', { name: 'Nur wichtige' }).click();
  await expect(page.getByRole('radio', { name: 'Nur wichtige' })).toHaveAttribute('aria-checked', 'true');
  await page.getByLabel('Betrag').fill('3,50');
  await page.getByLabel('Empfänger').fill('Bäckerei');
  await expect(page.getByTestId('gebauter-link')).toContainText('#/neu?typ=ausgabe&betrag=3%2C50&text=B%C3%A4ckerei');
  await page.getByLabel('Art').selectOption('einkauf');
  await page.getByLabel('Artikel').fill('Brot');
  await page.getByRole('link', { name: 'Hier ausprobieren' }).click();
  await expect(page.getByRole('dialog', { name: 'Einkauf aus Link' }).getByLabel('Artikel')).toHaveValue('Brot');
  await page.keyboard.press('Escape');

  // Schnellvorlage anlegen und im +-Menü mit einem Tipp nutzen
  await page.getByLabel('Name der Vorlage').fill('Brot');
  await page.getByRole('button', { name: 'Als Vorlage speichern' }).click();
  await expect(page.getByText('Vorlage gespeichert; sie steht jetzt im +-Menü')).toBeVisible();
  await page.getByLabel('Name der Vorlage').fill('brot');
  await page.getByRole('button', { name: 'Als Vorlage speichern' }).click();
  await expect(page.getByText('Name schon vergeben')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vorlage Brot löschen' })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/58-kurzbefehle.png', fullPage: false });
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByRole('group', { name: 'Schnellvorlagen' }).getByRole('button', { name: 'Brot' }).click();
  const dlg = page.getByRole('dialog', { name: 'Einkauf' });
  await expect(dlg.getByLabel('Artikel')).toHaveValue('Brot');
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Auf die Einkaufsliste gesetzt')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Erinnerungen: Mitteilungszentrale, Einstellungen, Kalender-Wecker', async ({ page }) => {
  await page.goto('/');
  await setup(page, 'Erinnerung Passphrase Test');
  // Einstellungen: Erinnerungszeit 00:00, keine Ruhezeit → heutige Aufgabe ist sofort fällig
  await page.getByRole('button', { name: 'Erinnerungen', exact: true }).click();
  await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Ruhezeit', exact: true }).uncheck();
  await page.getByLabel('Uhrzeit der Erinnerungen').fill('00:00');
  await expect(page.getByLabel('Uhrzeit der Erinnerungen')).toHaveValue('00:00');
  await page.getByRole('button', { name: 'Wichtige' }).click();
  await expect(page.getByRole('button', { name: 'Wichtige' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Alle', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Abfallkalender' }).uncheck();
  await expect(page.getByLabel('Vorlauf Abfallkalender')).toHaveCount(0);
  await page.getByLabel('Vorlauf Aufgaben').fill('0');
  // Kalenderdatei: neutral, mit Weckern
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'In Apple Kalender übernehmen' }).click();
  expect((await dl).suggestedFilename()).toMatch(/^myhome-erinnerungen-.*\.ics$/);
  await page.screenshot({ path: 'e2e-out/90-erinnerungen-einstellungen.png' });
  await page.getByRole('button', { name: 'Zurück' }).click();

  // Aufgabe für heute → erscheint in der Mitteilungszentrale, Glocke zeigt ungelesen
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByLabel('Was ist zu tun?').fill('Heizkörper entlüften');
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: /^Erinnerungen/ }).click();
  await expect(page.getByText('Heizkörper entlüften (heute)')).toBeVisible();
  await page.getByRole('button', { name: 'Anstehend' }).click();
  await page.getByRole('button', { name: 'Verlauf' }).click();
  await page.getByRole('button', { name: 'Alle gelesen' }).click();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(page.getByRole('button', { name: 'Erinnerungen', exact: true })).toBeVisible();
  // Antippen öffnet den Eintrag
  await page.getByRole('button', { name: 'Erinnerungen', exact: true }).click();
  await page.getByText('Heizkörper entlüften (heute)').click();
  await expect(page.getByRole('heading', { name: 'Heizkörper entlüften' })).toBeVisible();
  await page.screenshot({ path: 'e2e-out/91-erinnerungen-verlauf.png' });
});

test('Kurzbefehle, Sprache, NFC und Anwesenheit (11.3–11.7)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Safari-Übergabe: Link in einem Browser ohne Einrichtung → Eintrag kopieren
  await page.goto('/#/neu?typ=einkauf&artikel=Brot&menge=2');
  await expect(page.getByTestId('link-in-safari')).toBeVisible();
  await page.getByTestId('uebergabe-kopieren').click();
  await expect(page.getByTestId('uebergabe-kopieren')).toHaveText(/Kopiert/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('myhome:typ=einkauf&artikel=Brot&menge=2');
  await setup(page, 'Kurzbefehl Passphrase Test');
  // Der Link selbst öffnet nach der Einrichtung die Schnellerfassung – hier schließen
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Auf die Einkaufsliste gesetzt')).toBeVisible();

  // Zwischenablage-Brücke: Befehl aus einem Kurzbefehl einfügen
  await page.evaluate(() => navigator.clipboard.writeText('myhome:typ=aufgabe&titel=Fenster putzen&faellig=morgen'));
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByRole('button', { name: 'Aus Kurzbefehl einfügen' }).click();
  await expect(page.getByLabel('Aufgabe', { exact: true })).toHaveValue('Fenster putzen');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Aufgabe gespeichert')).toBeVisible();

  // Sprache/Freitext (Diktat über die Tastatur): eindeutiger Satz → direkt das Formular
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByLabel('Sagen oder schreiben').fill('füge 2 Liter Milch zur Einkaufsliste hinzu');
  await page.getByRole('button', { name: 'Los' }).click();
  await expect(page.getByLabel('Artikel')).toHaveValue('Milch');
  await expect(page.getByText('Menge (optional) in l')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Auf die Einkaufsliste gesetzt')).toBeVisible();
  // Mehrdeutig → Rückfrage mit Alternativen
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByLabel('Sagen oder schreiben').fill('Druckerpatronen');
  await page.getByRole('button', { name: 'Los' }).click();
  await expect(page.getByRole('dialog', { name: 'Was meinst du?' })).toBeVisible();
  await page.getByRole('button', { name: 'Einkaufsliste: Druckerpatronen' }).click();
  await expect(page.getByLabel('Artikel')).toHaveValue('Druckerpatronen');
  await page.screenshot({ path: 'e2e-out/92-sprache-rueckfrage.png' });
  await page.keyboard.press('Escape');
  // „Öffne meine Einkaufsliste“
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await page.getByLabel('Sagen oder schreiben').fill('Öffne meine Einkaufsliste');
  await page.getByRole('button', { name: 'Los' }).click();
  await expect(page.getByText('Einkaufsliste geöffnet')).toBeVisible();
  await expect(page.getByText('Milch').first()).toBeVisible();

  // NFC-Tag anlegen und simulieren
  await page.getByRole('button', { name: 'Übersicht' }).click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /^NFC-Tags/ }).click();
  await page.getByLabel('Name').fill('Kühlschrank');
  await page.getByLabel('Aktion').selectOption('oeffnen');
  await page.getByLabel('Ziel').fill('vorraete');
  await page.getByRole('button', { name: 'Tag anlegen' }).click();
  await expect(page.getByTestId('nfc-tag')).toContainText('Öffnen: Vorräte');
  await page.screenshot({ path: 'e2e-out/93-nfc-tags.png' });
  await page.getByRole('button', { name: 'Simulieren' }).click();
  await expect(page.getByText('Vorräte geöffnet')).toBeVisible();

  // Anwesenheit von Hand
  await page.getByRole('button', { name: 'Übersicht' }).click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /^Anwesenheit/ }).click();
  await expect(page.getByTestId('anwesenheit-status')).toHaveText('unbekannt');
  await page.getByRole('button', { name: 'Ich bin weg' }).click();
  await expect(page.getByTestId('anwesenheit-status')).toHaveText('unterwegs');
  await page.screenshot({ path: 'e2e-out/94-anwesenheit.png' });

  // Widgets: Vorschau standardmäßig ohne Artikel/Beträge, ausführlich mit
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: /^Widgets/ }).click();
  await expect(page.getByTestId('widget-vorschau')).toContainText('Einkaufsliste:');
  await expect(page.getByTestId('widget-vorschau')).not.toContainText('Milch');
  await page.getByRole('button', { name: 'Ausführlich' }).click();
  await expect(page.getByTestId('widget-vorschau')).toContainText('Milch');
  await page.screenshot({ path: 'e2e-out/95-widgets.png' });

  // Fernzugriff (11.9): Adresse prüfen und speichern, Verbindung bleibt gesperrt
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: /^Fernzugriff/ }).click();
  await expect(page.getByTestId('fern-status')).toHaveText(/gesperrt/);
  await page.getByLabel('Adresse Unterwegs').fill('http://ha.beispiel.ts.net');
  await page.getByRole('button', { name: 'Speichern' }).nth(1).click();
  await expect(page.getByRole('alert')).toContainText('https');
  await page.getByLabel('Adresse Unterwegs').fill('https://ha.beispiel.ts.net');
  await page.getByRole('button', { name: 'Speichern' }).nth(1).click();
  await expect(page.getByText('Adresse gespeichert')).toBeVisible();
  await expect(page.getByLabel('Verbindungsweg Unterwegs')).toHaveValue('tailscale');
  await page.screenshot({ path: 'e2e-out/96-fernzugriff.png' });
  // Jede Maske hat einen Schließen-Knopf oben rechts
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Übersicht' }).click();
  await page.getByRole('button', { name: 'Schnellerfassung' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.getByRole('button', { name: 'Maske schließen' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
