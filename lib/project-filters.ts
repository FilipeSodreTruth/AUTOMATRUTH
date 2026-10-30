export type ProjectPerson = { id: string; name: string | null; email: string };

type FilterableProject = {
  name: string;
  description: string | null;
  erp: string;
  participants?: ProjectPerson[];
};

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function filterProjects<T extends FilterableProject>(projects: T[], erp: string, query: string, personId: string): T[] {
  const term = normalize(query);
  return projects.filter(project => project.erp === erp
    && (!personId || project.participants?.some(person => person.id === personId))
    && (!term || normalize(project.name).includes(term) || normalize(project.description ?? '').includes(term)));
}

export function getProjectPeople(projects: FilterableProject[]): ProjectPerson[] {
  const people = new Map<string, ProjectPerson>();
  for (const project of projects) {
    for (const person of project.participants ?? []) people.set(person.id, person);
  }
  return [...people.values()].sort((a, b) =>
    (a.name || a.email).localeCompare(b.name || b.email, 'pt-BR') || a.email.localeCompare(b.email, 'pt-BR'));
}
