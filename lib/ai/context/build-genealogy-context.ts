import {
  memberBranchName,
  memberName,
  memberLifeStatus,
  parentRelationsOf,
  relatives,
  spouseRelationsOf,
  type Member,
} from '../../family.ts';
import { createGenealogyTools } from '../../genealogy/tools.ts';
import { computeFamilyStats } from '../../genealogy/family-stats.ts';
import { lookupKinship } from '../../genealogy/kinship-lookup.ts';
import { getRelationship } from '../../genealogy/relationship-engine.ts';
import { getMemorialEvents } from '../../lunar-calendar/service.ts';
import { vietnamToday } from '../../lunar.ts';
import type {
  AIFamilyStatistics,
  AIGenealogyContext,
  AIGenealogyPerson,
  AIPersonFact,
} from '../types.ts';

function personFact(person: Member, members: Member[]): AIPersonFact {
  const deathDate = person.deathDate
    ? `${person.deathDate.day}/${person.deathDate.month}${person.deathDate.year ? `/${person.deathDate.year}` : ''} âm lịch`
    : person.died
      ? `năm ${person.died}`
      : undefined;
  return {
    id: person.id,
    name: memberName(person),
    generation: person.generation,
    branch: memberBranchName(person, members),
    birthYear: person.born,
    lifeStatus: memberLifeStatus(person),
    deathDate,
    memorialDate: person.anniversary
      ? `${person.anniversary.day}/${person.anniversary.month} âm lịch`
      : undefined,
    needsVerification: Boolean(person.needsVerification),
    dataStatus: person.dataStatus || 'PARTIAL',
  };
}

function contextualPerson(
  person: Member,
  members: Member[],
): AIGenealogyPerson {
  const family = relatives(members, person);
  const byId = new Map(members.map((member) => [member.id, member]));
  const parents = family.parents.map((relative) =>
    personFact(relative, members),
  );
  const spouses = family.spouses.map((relative) =>
    personFact(relative, members),
  );
  const children = family.children.map((relative) =>
    personFact(relative, members),
  );
  const siblings = family.siblings.map((relative) =>
    personFact(relative, members),
  );
  return {
    person: personFact(person, members),
    ...(person.biography ? { biography: person.biography.slice(0, 900) } : {}),
    parents,
    spouses,
    children,
    siblings,
    parentRelations: parentRelationsOf(person).flatMap((relation) => {
      const parent = byId.get(relation.parentId);
      return parent
        ? [{ person: personFact(parent, members), kind: relation.kind }]
        : [];
    }),
    childRelations: family.children.flatMap((child) => {
      const relation = parentRelationsOf(child).find(
        (link) => link.parentId === person.id,
      );
      return relation
        ? [{ person: personFact(child, members), kind: relation.kind }]
        : [];
    }),
    siblingRelations: family.siblings.map((sibling) => {
      const result = getRelationship(sibling.id, person.id, members);
      return {
        person: personFact(sibling, members),
        ...(result?.relationshipCode
          ? { relationshipCode: result.relationshipCode }
          : {}),
        ...(result?.kinshipTermAtoB ? { term: result.kinshipTermAtoB } : {}),
      };
    }),
    spouseRelations: spouseRelationsOf(person).flatMap((relation) => {
      const spouse = byId.get(relation.spouseId);
      return spouse
        ? [
            {
              person: personFact(spouse, members),
              ...(relation.status ? { status: relation.status } : {}),
              ...(relation.order !== undefined
                ? { order: relation.order }
                : {}),
            },
          ]
        : [];
    }),
  };
}

function familyStatistics(members: Member[]): AIFamilyStatistics {
  const stats = computeFamilyStats(members, members, vietnamToday().getFullYear());
  const aged = (entry: typeof stats.lifespan.longest) =>
    entry ? { name: memberName(entry.person), age: entry.age } : undefined;
  const peoplePerBranch: Record<string, number> = {};
  for (const person of members) {
    const branch = memberBranchName(person, members);
    peoplePerBranch[branch] = (peoplePerBranch[branch] || 0) + 1;
  }
  return {
    total: stats.total,
    male: stats.male,
    female: stats.female,
    living: stats.living,
    deceased: stats.deceased,
    unknownLife: stats.unknownLife,
    peoplePerGeneration: Object.fromEntries(
      stats.generations.map((row) => [`đời ${row.generation}`, row.total]),
    ),
    peoplePerBranch,
    averageLifespan: stats.lifespan.average,
    longestLived: aged(stats.lifespan.longest),
    oldestLiving: aged(stats.lifespan.oldestLiving),
    mostChildren: stats.largestFamilies
      .slice(0, 3)
      .map((family) => ({ name: memberName(family.person), children: family.children })),
  };
}

function matchedPeople(members: Member[], message: string) {
  const branchMatch = /chi\s*(?:thứ\s*)?(\d+)/i.exec(message);
  const birthYearMatch = /sinh\s+năm\s*(\d{4})/i.exec(message);
  if (branchMatch) {
    return members
      .filter((person) => person.branch === Number(branchMatch[1]))
      .slice(0, 16);
  }
  if (birthYearMatch) {
    return members
      .filter((person) => person.born === Number(birthYearMatch[1]))
      .slice(0, 16);
  }
  return [];
}

function clanFounder(members: Member[]) {
  const roots = members
    .filter((person) => person.isClanMember && person.parents.length === 0)
    .sort(
      (left, right) =>
        left.generation - right.generation || left.branch - right.branch,
    );
  return (
    roots.find((person) => person.branchOrigin || person.gender === 'male') ||
    roots[0]
  );
}

export function buildGenealogyContext({
  members,
  message,
  personId,
  referencePersonIds = [],
  includeMemorials = false,
}: {
  members: Member[];
  message: string;
  personId?: string;
  referencePersonIds?: string[];
  includeMemorials?: boolean;
}): AIGenealogyContext {
  const tools = createGenealogyTools(members);
  const selected = personId ? tools.getPerson(personId) : undefined;
  const references = referencePersonIds
    .map((id) => tools.getPerson(id))
    .filter((person): person is Member => Boolean(person));
  const resolutions = tools.resolvePerson(message);
  const ambiguities = resolutions
    .filter((resolution) => resolution.status !== 'RESOLVED')
    .map((resolution) => ({
      query: resolution.query,
      candidates: resolution.people.map((person) =>
        personFact(person, members),
      ),
    }));
  // "A gọi B là gì" is about A first, so keep the order of the question.
  const asked = message.toLocaleLowerCase('vi');
  const position = (query: string) => {
    const index = asked.indexOf(query.toLocaleLowerCase('vi'));
    return index < 0 ? asked.length : index;
  };
  const resolvedPeople = resolutions
    .filter((resolution) => resolution.status === 'RESOLVED')
    .sort((left, right) => position(left.query) - position(right.query))
    .flatMap((resolution) => resolution.people);
  const people = [selected, ...resolvedPeople, ...references]
    .filter((person): person is Member => Boolean(person))
    .filter(
      (person, index, items) =>
        items.findIndex((item) => item.id === person.id) === index,
    )
    .slice(0, 2);
  const matched = matchedPeople(members, message);
  const founder = clanFounder(members);
  const relationship =
    ambiguities.length || people.length < 2
      ? undefined
      : tools.getRelationship(people[0].id, people[1].id);

  const addressing = relationship
    ? lookupKinship(people[0].id, people[1].id, members)
    : undefined;

  return {
    ...(people.length ? {} : { statistics: familyStatistics(members) }),
    people: people.map((person) => contextualPerson(person, members)),
    ...(references.length
      ? {
          referencePeople: references.map((person) =>
            contextualPerson(person, members),
          ),
        }
      : {}),
    ...(founder ? { founder: contextualPerson(founder, members) } : {}),
    ...(matched.length
      ? { matches: matched.map((person) => personFact(person, members)) }
      : {}),
    ...(relationship ? { relationship } : {}),
    ...(addressing?.aCallsB
      ? {
          addressing: {
            from: memberName(people[0]),
            to: memberName(people[1]),
            fromCallsTo: addressing.aCallsB,
            toCallsFrom: addressing.bCallsA,
            notes: addressing.notes,
          },
        }
      : {}),
    ...(ambiguities.length ? { ambiguities } : {}),
    ...(includeMemorials
      ? {
          upcomingMemorials: getMemorialEvents({
            members,
            from: vietnamToday(),
          })
            .slice(0, 5)
            .map((event) => ({
              title: event.event.title,
              lunarDate: `${event.event.lunarDay}/${event.event.lunarMonth} âm lịch`,
              solarDate: event.date.toLocaleDateString('vi-VN'),
              daysAway: event.daysAway,
            })),
        }
      : {}),
  };
}
