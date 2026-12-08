/** Getrennte Datenräume (ARCHITEKTUR.md §6, SIMULATIONSKONZEPT.md §2). */
export type Dataspace = 'produktiv' | 'simulation';

export const DATASPACE_FILES: Record<Dataspace, string> = {
  produktiv: '/myhome-produktiv.sqlite3',
  simulation: '/myhome-simulation.sqlite3',
};

export const DATASPACE_LABEL: Record<Dataspace, string> = {
  produktiv: 'Persönliche Daten',
  simulation: 'Simulation',
};
