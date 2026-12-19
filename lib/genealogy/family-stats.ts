import { memberLifeStatus, type Member } from '../family.ts';

export type CountRow = { key: string; label: string; count: number };
export type GenerationRow = {
  generation: number;
  male: number;
  female: number;
  unknown: number;
  total: number;
};
export type AgedMember = { person: Member; age: number };
export type MissingField = { key: string; label: string; people: Member[]; total: number };

export type FamilyStats = {
  total: number;
  male: number;
  female: number;
  unknownGender: number;
  clan: number;
  daughtersInLaw: number;
  sonsInLaw: number;
  /** Children of the clan's daughters, recorded outside the clan. */
  maternal: number;
  living: number;
  deceased: number;
  unknownLife: number;
  generations: GenerationRow[];
  zodiac: CountRow[];
  birthDecades: CountRow[];
  withBirthYear: number;
  lifespan: {
    counted: number;
    average: number | null;
    longest: AgedMember | null;
    oldestLiving: AgedMember | null;
  };
  parentsCount: number;
  averageChildren: number | null;
  largestFamilies: Array<{ person: Member; children: number }>;
  missing: MissingField[];
};

const ZODIAC = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'];
/** Someone older than this most likely lacks a recorded death. */
const MAX_LIVING_AGE = 120;

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * `people` is the group being counted; `members` is the whole genealogy, so
 * that children and spouses outside a filtered branch still count.
 */
export function computeFamilyStats(people: Member[], members: Member[], currentYear: number): FamilyStats {
  const byId = new Map(members.map((person) => [person.id, person]));
  const count = (test: (person: Member) => boolean) => people.filter(test).length;
  const childrenOf = new Map<string, number>();
  for (const child of members) {
    for (const parentId of new Set(child.parents)) {
      childrenOf.set(parentId, (childrenOf.get(parentId) || 0) + 1);
    }
  }

  const hasRecordedParent = (person: Member) => person.parents.some((id) => byId.has(id));
  const marriedIn = (person: Member) =>
    !person.isClanMember && !hasRecordedParent(person) && person.spouses.some((id) => byId.has(id));

  const generationMap = new Map<number, GenerationRow>();
  const zodiacCounts = ZODIAC.map(() => 0);
  const decadeCounts = new Map<number, number>();
  let lifespanSum = 0;
  let counted = 0;
  let longest: AgedMember | null = null;
  let oldestLiving: AgedMember | null = null;

  for (const person of people) {
    const row = generationMap.get(person.generation) || {
      generation: person.generation,
      male: 0,
      female: 0,
      unknown: 0,
      total: 0,
    };
    row[person.gender] += 1;
    row.total += 1;
    generationMap.set(person.generation, row);

    if (person.born === undefined) continue;
    zodiacCounts[(((person.born - 4) % 12) + 12) % 12] += 1;
    const decade = Math.floor(person.born / 10) * 10;
    decadeCounts.set(decade, (decadeCounts.get(decade) || 0) + 1);

    const deathYear = person.died ?? person.deathDate?.year;
    const status = memberLifeStatus(person);
    if (deathYear !== undefined && deathYear >= person.born) {
      const age = deathYear - person.born;
      lifespanSum += age;
      counted += 1;
      if (!longest || age > longest.age) longest = { person, age };
    } else if (deathYear === undefined && status === 'living') {
      const age = currentYear - person.born;
      if (age >= 0 && age <= MAX_LIVING_AGE && (!oldestLiving || age > oldestLiving.age)) {
        oldestLiving = { person, age };
      }
    }
  }

  // Empty decades in between stay on the axis: a gap in the data is visible.
  const decades = [...decadeCounts.keys()];
  const birthDecades: CountRow[] = [];
  if (decades.length) {
    for (let decade = Math.min(...decades); decade <= Math.max(...decades); decade += 10) {
      birthDecades.push({ key: String(decade), label: `${decade}s`, count: decadeCounts.get(decade) || 0 });
    }
  }

  // Count each family once, through the father, or the mother without one.
  const families = people
    .filter((person) => {
      if (!childrenOf.has(person.id)) return false;
      return person.gender === 'male' || !members.some((child) =>
        child.parents.includes(person.id) &&
        child.parents.some((id) => byId.get(id)?.gender === 'male'),
      );
    })
    .map((person) => ({ person, children: childrenOf.get(person.id)! }))
    .sort((a, b) => b.children - a.children || a.person.generation - b.person.generation);

  const missingField = (
    key: string,
    label: string,
    applies: (person: Member) => boolean,
    lacks: (person: Member) => boolean,
  ): MissingField => {
    const relevant = people.filter(applies);
    return { key, label, people: relevant.filter(lacks), total: relevant.length };
  };
  const firstGeneration = Math.min(...members.map((person) => person.generation));
  const isDeceased = (person: Member) => memberLifeStatus(person) === 'deceased';

  return {
    total: people.length,
    male: count((person) => person.gender === 'male'),
    female: count((person) => person.gender === 'female'),
    unknownGender: count((person) => person.gender === 'unknown'),
    clan: count((person) => person.isClanMember),
    daughtersInLaw: count((person) => marriedIn(person) && person.gender === 'female'),
    sonsInLaw: count((person) => marriedIn(person) && person.gender === 'male'),
    maternal: count((person) => !person.isClanMember && hasRecordedParent(person)),
    living: count((person) => memberLifeStatus(person) === 'living'),
    deceased: count(isDeceased),
    unknownLife: count((person) => memberLifeStatus(person) === 'unknown'),
    generations: [...generationMap.values()].sort((a, b) => a.generation - b.generation),
    zodiac: ZODIAC.map((label, index) => ({ key: label, label, count: zodiacCounts[index] })),
    birthDecades,
    withBirthYear: count((person) => person.born !== undefined),
    lifespan: {
      counted,
      average: counted ? round1(lifespanSum / counted) : null,
      longest,
      oldestLiving,
    },
    parentsCount: families.length,
    averageChildren: families.length
      ? round1(families.reduce((sum, family) => sum + family.children, 0) / families.length)
      : null,
    largestFamilies: families.slice(0, 5),
    missing: [
      missingField('born', 'Năm sinh', () => true, (person) => person.born === undefined),
      missingField('life', 'Tình trạng còn/mất', () => true, (person) => memberLifeStatus(person) === 'unknown'),
      missingField('anniversary', 'Ngày giỗ', isDeceased, (person) => !person.anniversary && !person.deathDate),
      missingField(
        'parents',
        'Đủ cha và mẹ',
        (person) => person.isClanMember && person.generation > firstGeneration,
        (person) => person.parents.filter((id) => byId.has(id)).length < 2,
      ),
      missingField('verify', 'Đã xác minh', () => true, (person) => Boolean(person.needsVerification)),
    ],
  };
}
