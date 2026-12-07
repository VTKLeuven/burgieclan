/**
 * What `subjectSections` reads of a timetable. In the app that is the planning of Burgieclan as vtk.be
 * passes it on; here it is the study planner itself (`StudyPlanner`, its `subjects` and `events`).
 */
export type Timetable = { subjects: { key: string; label: string }[]; sessions: { subject: string; date: string }[] };

/**
 * De vakken onder "Waaraan werk je?", per semester (december 2026). De planning
 * zegt niet in welk semester een vak valt, maar wel wanneer elke les is, en
 * Burgieclan bewaart ook de lessen die voorbij zijn.
 *
 * Deze grenzen zijn gevraagd en niet die van `semesterKey` in
 * `src/planning/overview.ts`: 20 september tot 5 februari is het eerste semester,
 * 5 februari tot 5 juli het tweede, en daartussen is het zomer. De blok van januari
 * hoort zo volledig bij het eerste.
 */
export type Semester = 1 | 2;

/** Null in de zomer. `date` is "YYYY-MM-DD", en de dag van de grens hoort bij wat begint. */
export function semesterOf(date: string): Semester | null {
  const day = date.slice(5, 10);
  if (day >= '09-20' || day < '02-05') return 1;
  return day < '07-05' ? 2 : null;
}

/** Het jaar waarin het academiejaar begon. */
function academicYear(date: string): number {
  const year = Number(date.slice(0, 4));
  return date.slice(5, 10) >= '09-20' ? year : year - 1;
}

export type SubjectSection = { key: 'sem1' | 'sem2' | 'other' | 'older'; subjects: string[]; open: boolean };

/** Zo'n deel van de lessen moet in een semester vallen: een feedbackmoment in maart maakt van een vak geen jaarvak. */
const MIN_SHARE = 0.25;

const same = (name: string) => name.trim().toLowerCase();

/**
 * De lijst in stukken. Het lopende semester staat open, het andere dicht, en in de
 * zomer allebei dicht. Een jaarvak staat één keer, bij het lopende semester. Wat je
 * zelf toevoegde en niet in je rooster staat, is `other`; een vak zonder lessen dit
 * academiejaar is `older`.
 */
export function subjectSections(planning: Timetable | null, own: string[], today: string): SubjectSection[] {
  const now = semesterOf(today);
  const year = academicYear(today);
  const counts = new Map<string, { 1: number; 2: number }>();
  for (const session of planning?.sessions ?? []) {
    const semester = semesterOf(session.date);
    if (!semester || academicYear(session.date) < year) continue;
    const count = counts.get(session.subject) ?? { 1: 0, 2: 0 };
    count[semester] += 1;
    counts.set(session.subject, count);
  }

  const lists: Record<SubjectSection['key'], string[]> = { sem1: [], sem2: [], other: [], older: [] };
  const known = new Set<string>();
  const add = (key: SubjectSection['key'], label: string) => {
    if (!label.trim() || known.has(same(label))) return;
    known.add(same(label));
    lists[key].push(label);
  };
  for (const subject of planning?.subjects ?? []) {
    const label = subject.label.slice(0, 60);
    const count = counts.get(subject.key);
    if (!count) {
      add('older', label);
      continue;
    }
    const total = count[1] + count[2];
    const inNow = now !== null && count[now] / total >= MIN_SHARE;
    add((inNow ? now : count[1] >= count[2] ? 1 : 2) === 1 ? 'sem1' : 'sem2', label);
  }
  for (const label of own) add('other', label);

  const order: SubjectSection['key'][] = now === 2 ? ['sem2', 'sem1', 'other', 'older'] : ['sem1', 'sem2', 'other', 'older'];
  const open = { sem1: now === 1, sem2: now === 2, other: true, older: false };
  return order.filter((key) => lists[key].length > 0).map((key) => ({ key, subjects: lists[key], open: open[key] }));
}
