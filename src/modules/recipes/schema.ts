import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Kochbuch & Essensplanung (Modul 18), Präfix rec_. Zutaten verweisen optional auf Vorräte-Produkte (nur über deren API). */
export const RECIPE_MIGRATIONS: MigrationSet = {
  module: 'household.recipes',
  migrations: [
    {
      version: 1,
      name: 'Rezepte, Zutaten, Wochenplan',
      sql: `
CREATE TABLE rec_recipe (${STD},
  title TEXT NOT NULL,
  servings INTEGER NOT NULL DEFAULT 2 CHECK (servings BETWEEN 1 AND 100),
  minutes INTEGER,
  category TEXT,
  tags TEXT,
  instructions TEXT,
  source TEXT,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  notes TEXT);
CREATE TABLE rec_ingredient (${STD},
  recipe_id TEXT NOT NULL REFERENCES rec_recipe(id),
  product_id TEXT,
  name TEXT NOT NULL,
  quantity TEXT,
  unit TEXT,
  note TEXT,
  optional INTEGER NOT NULL DEFAULT 0 CHECK (optional IN (0, 1)),
  sort INTEGER NOT NULL DEFAULT 0);
CREATE INDEX rec_ingredient_recipe ON rec_ingredient(recipe_id);
CREATE TABLE rec_plan (${STD},
  date TEXT NOT NULL,
  meal TEXT NOT NULL DEFAULT 'abend' CHECK (meal IN ('fruehstueck', 'mittag', 'abend', 'snack')),
  recipe_id TEXT,
  title TEXT,
  servings INTEGER NOT NULL DEFAULT 2 CHECK (servings BETWEEN 1 AND 100),
  cooked_on TEXT,
  note TEXT);
CREATE INDEX rec_plan_date ON rec_plan(date);
`,
    },
  ],
};
