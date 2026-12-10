import type { Area, ModuleManifest, TileDef } from '../core/modules/types';
import { coreModule } from './core';
import { LEDGER_MIGRATIONS } from './finance/schema';
import { LEDGER_NOTICE_RULES } from './finance/notices';
import { PLANNING_MIGRATIONS } from './planning/schema';
import { PLANNING_NOTICE_RULES } from './planning/notices';
import { CONTRACT_MIGRATIONS } from './contracts/schema';
import { CONTRACT_NOTICE_RULES } from './contracts/notices';
import { INSURANCE_MIGRATIONS } from './insurance/schema';
import { INSURANCE_NOTICE_RULES } from './insurance/notices';
import { ORDER_MIGRATIONS } from './orders/schema';
import { ORDER_NOTICE_RULES } from './orders/notices';
import { WISHLIST_MIGRATIONS } from './wishlist/schema';
import { WISHLIST_NOTICE_RULES } from './wishlist/notices';
import { TASK_NOTICE_RULES } from './tasks/notices';
import { CALENDAR_MIGRATIONS } from './calendar/schema';
import { WASTE_MIGRATIONS } from './waste/schema';
import { WASTE_NOTICE_RULES } from './waste/notices';
import { WARRANTY_MIGRATIONS } from './warranty/schema';
import { WARRANTY_NOTICE_RULES } from './warranty/notices';
import { MANUAL_MIGRATIONS } from './manuals/schema';
import { MAINTENANCE_MIGRATIONS } from './maintenance/schema';
import { MAINTENANCE_NOTICE_RULES } from './maintenance/notices';
import { LEASE_MIGRATIONS } from './lease/schema';
import { LEASE_NOTICE_RULES } from './lease/notices';
import { MOVEIN_MIGRATIONS } from './movein/schema';
import { EMERGENCY_MIGRATIONS } from './emergency/schema';
import { PANTRY_MIGRATIONS } from './pantry/schema';
import { PANTRY_NOTICE_RULES } from './pantry/notices';
import { RECIPE_NOTICE_RULES } from './recipes/notices';
import { DEVICE_NOTICE_RULES } from './devices/notices';
import { SHOPPING_MIGRATIONS } from './shopping/schema';
import { RECIPE_MIGRATIONS } from './recipes/schema';
import { CLEANING_MIGRATIONS } from './cleaning/schema';
import { LAUNDRY_MIGRATIONS } from './laundry/schema';
import { costRules, readingReminder } from './energy/notices';
import { CLIMATE_MIGRATIONS } from './climate/schema';
import { CLIMATE_NOTICE_RULES } from './climate/notices';
import { AUTOMATION_MIGRATIONS } from './automations/schema';
import { AUTOMATION_NOTICE_RULES } from './automations/notices';
import { DEVICE_MIGRATIONS } from './devices/schema';

type Def = [nr: number, id: string, name: string, area: Area, phase: number, description: string, extra?: Partial<ModuleManifest>];

const tile = (id: string, title: string, defaultSize: TileDef['defaultSize'] = 'klein'): TileDef => ({ id, title, defaultSize });

/** Alle 31 Module laut MODULKATALOG.md. Fachlogik folgt in den jeweiligen Phasen. */
const DEFS: Def[] = [
  [1, 'core.dashboard', 'Dashboard', 'uebersicht', 1, 'Konfigurierbare Startseite mit Kacheln.', { core: true, tiles: [tile('core.status', 'Status', 'breit'), tile('core.schnellzugriff', 'Schnellzugriff', 'breit')] }],
  [2, 'finance.ledger', 'Haushaltsbuch', 'finanzen', 2, 'Einnahmen, Ausgaben, Konten, Import, Kategorien.', {
    migrations: LEDGER_MIGRATIONS,
    tables: {
      fin_account: { module: 'finance.ledger', label: 'Konto', titleField: 'name', bodyFields: ['institution', 'notes'] },
      fin_category: { module: 'finance.ledger', label: 'Kategorie', titleField: 'name' },
      fin_import_batch: { module: 'finance.ledger', label: 'Import', titleField: 'file_name' },
      fin_recurrence: { module: 'finance.ledger', label: 'Wiederkehrende Buchung', titleField: 'counterparty', bodyFields: ['purpose'] },
      fin_transaction: { module: 'finance.ledger', label: 'Buchung', titleField: 'counterparty', bodyFields: ['purpose', 'notes'], groupColumn: 'transfer_group_id' },
    },
    tiles: [tile('finance.ledger.konten', 'Konten', 'breit')],
    noticeRules: LEDGER_NOTICE_RULES,
  }],
  [3, 'finance.planning', 'Finanzplanung', 'finanzen', 2, 'Budgets, Sparziele, Rücklagen, Prognosen.', {
    requires: ['finance.ledger'],
    migrations: PLANNING_MIGRATIONS,
    tables: {
      plan_budget: { module: 'finance.planning', label: 'Budget', titleField: 'notes' },
      plan_goal: { module: 'finance.planning', label: 'Sparziel/Rücklage', titleField: 'name', bodyFields: ['notes'] },
      plan_goal_entry: { module: 'finance.planning', label: 'Einzahlung/Entnahme', titleField: 'notes' },
      plan_asset: { module: 'finance.planning', label: 'Vermögenswert', titleField: 'name', bodyFields: ['institution', 'notes'] },
      plan_asset_value: { module: 'finance.planning', label: 'Wertstand', titleField: 'value_date', bodyFields: ['notes'] },
      plan_installment: { module: 'finance.planning', label: 'Ratenplan', titleField: 'name', bodyFields: ['notes'] },
      plan_receivable: { module: 'finance.planning', label: 'Forderung/Schuld', titleField: 'counterparty', bodyFields: ['reason', 'notes'] },
      plan_scenario: { module: 'finance.planning', label: 'Simulation', titleField: 'name', bodyFields: ['notes'] },
    },
    tiles: [tile('finance.planning.budgets', 'Budgets & Sparziele', 'breit')],
    noticeRules: PLANNING_NOTICE_RULES,
  }],
  [4, 'contracts.contracts', 'Verträge & Abos', 'finanzen', 3, 'Laufzeiten, Kündigungsfristen, Kosten.', {
    requires: ['finance.ledger'],
    migrations: CONTRACT_MIGRATIONS,
    tables: {
      con_contract: { module: 'contracts.contracts', label: 'Vertrag', titleField: 'name', bodyFields: ['provider', 'contract_no', 'customer_no', 'notes'] },
      con_price: { module: 'contracts.contracts', label: 'Preisänderung', titleField: 'note' },
    },
    tiles: [tile('contracts.fristen', 'Verträge & Fristen', 'breit')],
    noticeRules: CONTRACT_NOTICE_RULES,
  }],
  [5, 'contracts.insurance', 'Versicherungen', 'finanzen', 3, 'Policen, Leistungen, Schadensfälle.', {
    requires: ['contracts.contracts'],
    migrations: INSURANCE_MIGRATIONS,
    tables: {
      ins_policy: { module: 'contracts.insurance', label: 'Police', titleField: 'policy_no', bodyFields: ['coverage', 'notes'] },
      ins_claim: { module: 'contracts.insurance', label: 'Schadensfall', titleField: 'title', bodyFields: ['description', 'claim_no', 'notes'] },
    },
    noticeRules: INSURANCE_NOTICE_RULES,
  }],
  [6, 'org.orders', 'Bestellungen & Retouren', 'organisation', 4, 'Lieferstatus, Rückgabefristen, Erstattungen.', {
    requires: ['finance.ledger'],
    migrations: ORDER_MIGRATIONS,
    tables: {
      ord_order: { module: 'org.orders', label: 'Bestellung', titleField: 'description', bodyFields: ['merchant', 'order_no', 'tracking_no', 'return_tracking', 'notes'] },
    },
    tiles: [tile('org.orders.offen', 'Bestellungen', 'breit')],
    noticeRules: ORDER_NOTICE_RULES,
  }],
  [7, 'org.wishlist', 'Wunschliste', 'organisation', 4, 'Geplante Anschaffungen, Prioritäten, Budgets.', {
    requires: ['finance.planning'],
    migrations: WISHLIST_MIGRATIONS,
    tables: {
      wish_item: { module: 'org.wishlist', label: 'Wunsch', titleField: 'name', bodyFields: ['category', 'shop', 'notes'] },
      wish_price: { module: 'org.wishlist', label: 'Preis', titleField: 'shop', bodyFields: ['note'] },
    },
    noticeRules: WISHLIST_NOTICE_RULES,
  }],
  [8, 'org.calendar', 'Kalender', 'organisation', 4, 'Termine, Fristen, Zahlungen, Wartungen.', {
    migrations: CALENDAR_MIGRATIONS,
    tables: {
      cal_event: { module: 'org.calendar', label: 'Termin', titleField: 'title', bodyFields: ['location', 'notes'] },
    },
    tiles: [tile('org.calendar.agenda', 'Termine', 'breit')],
  }],
  [9, 'org.tasks', 'Aufgaben', 'organisation', 4, 'Einmalige und wiederkehrende Aufgaben.', { tiles: [tile('org.tasks.heute', 'Aufgaben', 'breit')], noticeRules: TASK_NOTICE_RULES }],
  [10, 'home.movein', 'Einzugsplanung', 'zuhause', 5, 'Umzugschecklisten, Übergabe, Zählerstände.', {
    requires: ['home.inventory'],
    migrations: MOVEIN_MIGRATIONS,
    tables: {
      mov_project: { module: 'home.movein', label: 'Umzug', titleField: 'title', bodyFields: ['notes'] },
      mov_handover: { module: 'home.movein', label: 'Übergabeprotokoll', titleField: 'date', bodyFields: ['participants', 'keys', 'notes'] },
      mov_meter: { module: 'home.movein', label: 'Zählerstand', titleField: 'meter_no', bodyFields: ['note'] },
      mov_damage: { module: 'home.movein', label: 'Schaden', titleField: 'description', bodyFields: [] },
    },
  }],
  [11, 'home.inventory', 'Wohnungsinventar', 'zuhause', 5, 'Möbel, Geräte, Räume, Werte.', { tiles: [tile('home.inventory.wert', 'Inventar', 'klein')] }],
  [12, 'home.warranty', 'Garantie & Gewährleistung', 'zuhause', 5, 'Garantien und Gewährleistung getrennt.', {
    requires: ['home.inventory'],
    migrations: WARRANTY_MIGRATIONS,
    tables: {
      war_guarantee: { module: 'home.warranty', label: 'Garantie', titleField: 'label', bodyFields: ['provider', 'conditions', 'notes'] },
      war_statutory: { module: 'home.warranty', label: 'Gewährleistung', titleField: 'label', bodyFields: ['seller', 'notes'] },
    },
    noticeRules: WARRANTY_NOTICE_RULES,
  }],
  [13, 'home.manuals', 'Bedienungsanleitungen', 'zuhause', 5, 'Handbücher und Pflegehinweise.', {
    requires: ['home.inventory'],
    migrations: MANUAL_MIGRATIONS,
    tables: {
      man_care: { module: 'home.manuals', label: 'Pflegehinweis', titleField: 'label', bodyFields: ['care'] },
    },
  }],
  [14, 'household.cleaning', 'Reinigung', 'haushalt', 6, 'Reinigungspläne und Routinen.', {
    migrations: CLEANING_MIGRATIONS,
    tables: {
      cln_routine: { module: 'household.cleaning', label: 'Putzroutine', titleField: 'title', bodyFields: ['supplies', 'instructions'] },
      cln_log: { module: 'household.cleaning', label: 'Geputzt', titleField: 'date', bodyFields: ['note'] },
    },
    tiles: [tile('household.cleaning.faellig', 'Putzen', 'klein')],
  }],
  [15, 'household.laundry', 'Wäsche', 'haushalt', 6, 'Waschprogramme, Vorräte, Waschgänge.', {
    migrations: LAUNDRY_MIGRATIONS,
    tables: {
      lau_program: { module: 'household.laundry', label: 'Waschprogramm', titleField: 'name', bodyFields: ['notes'] },
      lau_run: { module: 'household.laundry', label: 'Waschgang', titleField: 'title', bodyFields: ['load', 'note'] },
    },
    tiles: [tile('household.laundry.laeuft', 'Wäsche', 'klein')],
  }],
  [16, 'household.pantry', 'Vorräte', 'haushalt', 6, 'Kühlschrank, Gefrierschrank, MHD und Verbrauchsdatum.', {
    migrations: PANTRY_MIGRATIONS,
    tables: {
      pan_product: { module: 'household.pantry', label: 'Lebensmittel', titleField: 'name', bodyFields: ['barcode', 'category', 'notes'] },
      pan_stock: { module: 'household.pantry', label: 'Vorrat', titleField: 'quantity', bodyFields: ['note'] },
      pan_usage: { module: 'household.pantry', label: 'Verbrauch', titleField: 'date', bodyFields: ['reason'] },
    },
    tiles: [tile('household.pantry.ablauf', 'Vorräte', 'klein')],
    noticeRules: PANTRY_NOTICE_RULES,
  }],
  [17, 'household.shopping', 'Einkaufsliste', 'haushalt', 6, 'Manuelle und vorgeschlagene Einkaufslisten.', {
    migrations: SHOPPING_MIGRATIONS,
    tables: {
      shop_list: { module: 'household.shopping', label: 'Einkaufsliste', titleField: 'name', bodyFields: ['shop', 'notes'] },
      shop_item: { module: 'household.shopping', label: 'Einkauf', titleField: 'name', bodyFields: ['note'] },
    },
    tiles: [tile('household.shopping.liste', 'Einkauf', 'klein')],
  }],
  [18, 'household.recipes', 'Kochbuch', 'haushalt', 6, 'Rezepte, Wochenplanung, Vorratsabgleich.', {
    migrations: RECIPE_MIGRATIONS,
    tables: {
      rec_recipe: { module: 'household.recipes', label: 'Rezept', titleField: 'title', bodyFields: ['tags', 'instructions', 'source', 'notes'] },
      rec_ingredient: { module: 'household.recipes', label: 'Zutat', titleField: 'name', bodyFields: ['note'] },
      rec_plan: { module: 'household.recipes', label: 'Essensplan', titleField: 'title', bodyFields: ['note'] },
    },
    tiles: [tile('household.recipes.heute', 'Essen', 'klein')],
    noticeRules: RECIPE_NOTICE_RULES,
  }],
  [19, 'org.waste', 'Abfallkalender', 'organisation', 4, 'Abfuhrtermine und Erinnerungen.', {
    migrations: WASTE_MIGRATIONS,
    tables: {
      waste_type: { module: 'org.waste', label: 'Abfallart', titleField: 'name', bodyFields: ['notes'] },
      waste_pickup: { module: 'org.waste', label: 'Abfuhrtermin', titleField: 'date', bodyFields: ['note'] },
    },
    tiles: [tile('org.waste.naechste', 'Abfuhr', 'klein')],
    noticeRules: WASTE_NOTICE_RULES,
  }],
  [20, 'energy.power', 'Strom & Energie', 'zuhause', 7, 'Zählerstände, Tarife, Kosten, Prognosen.', {
    tiles: [tile('energy.power.verbrauch', 'Strom', 'klein')],
    noticeRules: [readingReminder('energy.power'), ...costRules('energy.power')],
  }],
  [21, 'energy.climate', 'Heizung & Raumklima', 'zuhause', 7, 'Temperatur, Feuchte, Heizpläne.', {
    migrations: CLIMATE_MIGRATIONS,
    tables: {
      clm_reading: { module: 'energy.climate', label: 'Raumklima-Messwert', titleField: 'measured_at', bodyFields: ['note'] },
      clm_schedule: { module: 'energy.climate', label: 'Heizplan', titleField: 'name', bodyFields: ['notes'] },
    },
    tiles: [tile('energy.climate.raumklima', 'Raumklima', 'klein')],
    noticeRules: [readingReminder('energy.climate'), ...costRules('energy.climate'), ...CLIMATE_NOTICE_RULES],
  }],
  [22, 'energy.water', 'Wasser', 'zuhause', 7, 'Zählerstände, Verbrauch, Kosten.', {
    tiles: [tile('energy.water.verbrauch', 'Wasser', 'klein')],
    noticeRules: [readingReminder('energy.water'), ...costRules('energy.water')],
  }],
  [23, 'smarthome.devices', 'Smart Home', 'zuhause', 8, 'Geräte über Home Assistant und Simulator.', {
    migrations: DEVICE_MIGRATIONS,
    tables: {
      sh_device: { module: 'smarthome.devices', label: 'Gerät', titleField: 'name', bodyFields: ['notes'] },
      sh_event: { module: 'smarthome.devices', label: 'Geräteprotokoll', titleField: 'command', bodyFields: ['message'] },
    },
    tiles: [tile('smarthome.devices.status', 'Smart Home', 'klein')],
    noticeRules: DEVICE_NOTICE_RULES,
  }],
  [24, 'smarthome.automations', 'Automatisierungen', 'zuhause', 8, 'Wenn-Dann-Regeln, Szenen, Historie.', {
    requires: ['smarthome.devices'],
    migrations: AUTOMATION_MIGRATIONS,
    tables: {
      sa_scene: { module: 'smarthome.automations', label: 'Szene', titleField: 'name', bodyFields: ['notes'] },
      sa_rule: { module: 'smarthome.automations', label: 'Automatisierung', titleField: 'name', bodyFields: ['notes'] },
      sa_run: { module: 'smarthome.automations', label: 'Ausführung', titleField: 'trigger', bodyFields: [] },
    },
    noticeRules: AUTOMATION_NOTICE_RULES,
  }],
  [25, 'home.maintenance', 'Wartung & Reparaturen', 'zuhause', 5, 'Intervalle, Historie, Kosten.', {
    requires: ['home.inventory'],
    migrations: MAINTENANCE_MIGRATIONS,
    tables: {
      mnt_plan: { module: 'home.maintenance', label: 'Wartungsplan', titleField: 'title', bodyFields: ['instructions', 'notes'] },
      mnt_log: { module: 'home.maintenance', label: 'Wartung/Reparatur', titleField: 'title', bodyFields: ['provider', 'description', 'notes'] },
    },
    noticeRules: MAINTENANCE_NOTICE_RULES,
  }],
  [26, 'home.lease', 'Mietwohnung', 'zuhause', 5, 'Mietvertrag, Nebenkosten, Mängel, Schriftverkehr.', {
    requires: ['home.inventory'],
    migrations: LEASE_MIGRATIONS,
    tables: {
      lease_contract: { module: 'home.lease', label: 'Mietvertrag', titleField: 'landlord', bodyFields: ['manager', 'notes'] },
      lease_rent: { module: 'home.lease', label: 'Mietbetrag', titleField: 'valid_from', bodyFields: ['note'] },
      lease_statement: { module: 'home.lease', label: 'Nebenkostenabrechnung', titleField: 'period_to', bodyFields: ['notes'] },
      lease_defect: { module: 'home.lease', label: 'Mangel', titleField: 'title', bodyFields: ['description', 'notes'] },
      lease_letter: { module: 'home.lease', label: 'Schreiben', titleField: 'subject', bodyFields: ['summary'] },
    },
    tiles: [tile('home.lease.miete', 'Miete', 'klein')],
    noticeRules: LEASE_NOTICE_RULES,
  }],
  [27, 'core.documents', 'Dokumente', 'organisation', 3, 'PDF, Fotos, Scanner, Volltextsuche.', { core: true }],
  [28, 'home.emergency', 'Notfallzentrale', 'zuhause', 5, 'Notfallkontakte und wichtige Infos, offline.', {
    migrations: EMERGENCY_MIGRATIONS,
    tables: {
      emg_entry: { module: 'home.emergency', label: 'Notfalleintrag', titleField: 'title', bodyFields: ['phone', 'detail'] },
    },
    tiles: [tile('home.emergency.notfall', 'Notfall', 'klein')],
  }],
  [29, 'core.assistant', 'Assistent', 'uebersicht', 9, 'Regelbasierte Hinweise mit Begründung.', { core: true, tiles: [tile('core.hinweise', 'Hinweise', 'breit')] }],
  [30, 'platform.ios', 'iPhone-Integration', 'einstellungen', 10, 'Kurzbefehle, Kalender-Export, Mitteilungen.'],
  [31, 'core.settings', 'Einstellungen & Sicherheit', 'einstellungen', 1, 'Module, Sicherheit, Backup, Datenschutz.', { core: true, tiles: [tile('core.backup', 'Backup', 'klein'), tile('core.speicher', 'Speicher', 'klein')] }],
];

export const MODULES: ModuleManifest[] = [
  coreModule,
  ...DEFS.map(([nr, id, name, area, phase, description, extra]) => ({ nr, id, name, area, phase, description, ...extra })),
];
