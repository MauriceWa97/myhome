import { expect, test } from '@playwright/test';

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
  await page.getByRole('button', { name: 'Heute' }).click();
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
  await expect(page.getByText(/MyHome-Backup_/)).toBeVisible();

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
  await page.screenshot({ path: 'e2e-out/03-nach-entsperren.png' });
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
