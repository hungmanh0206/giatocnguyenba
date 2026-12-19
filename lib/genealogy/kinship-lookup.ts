import {
  memberName,
  parentRelationsOf,
  spouseRelationsOf,
  type Member,
  type ParentageKind,
} from '../family.ts';
import { ancestorTerm, descendantTerm, parentTerm } from './vietnamese-kinship-engine.ts';

/**
 * Two-way form of address for any pair in the genealogy. `getRelationship`
 * answers "what is A to B" for close blood relatives and feeds the AI tools;
 * this module answers "what does A call B", and also covers distant relatives
 * and relatives by marriage. The idea of resolving blood first and then each
 * marriage follows Gia Phả OS (MIT, see THIRD_PARTY_NOTICES.md).
 */
export type KinshipChainStep = {
  personId: string;
  name: string;
  /** What this person is to the previous one; empty for the first person. */
  relation: string;
};

export type KinshipCategory = 'self' | 'blood' | 'marriage' | 'distant' | 'none';

export type KinshipLookup = {
  category: KinshipCategory;
  /** A gọi B là… ; null when there is no customary term. */
  aCallsB: string | null;
  bCallsA: string | null;
  summary: string;
  /** Missing data that keeps the term from being certain. */
  notes: string[];
  /** Records to complete so that the answer becomes certain. */
  incompleteIds: string[];
  uncertain: boolean;
  commonAncestorId?: string;
  /** Positive when B is above A. */
  generationGap: number;
  chain: KinshipChainStep[];
};

type Seniority = 'older' | 'younger' | 'unknown';
type Gender = Member['gender'];
type Line = { person: Member; kinds: ParentageKind[]; path: Member[] };

type Graph = {
  byId: Map<string, Member>;
  parents: Map<string, Array<{ parent: Member; kind: ParentageKind }>>;
  spouses: Map<string, Member[]>;
  children: Map<string, Member[]>;
};

/** B as seen from A: `up` generations to the shared ancestor, `down` to B. */
type BloodRelation = {
  up: number;
  down: number;
  target: Member;
  seniority: Seniority;
  /** Gender of A's own parent on the line: nội or ngoại. */
  parentGender: Gender;
  /** Gender of A's ancestor who is a sibling of B's ancestor. */
  branchGender: Gender;
  directKind: ParentageKind;
};

type BloodResult = {
  forward: BloodRelation;
  backward: BloodRelation;
  ancestor: Member;
  pathA: Member[];
  pathB: Member[];
  branchA?: Member;
  branchB?: Member;
};

const pick = (gender: Gender, male: string, female: string, unknown = `${male}/${female}`) =>
  gender === 'male' ? male : gender === 'female' ? female : unknown;

function buildGraph(members: Member[]): Graph {
  const byId = new Map(members.map((person) => [person.id, person]));
  const parents: Graph['parents'] = new Map();
  const spouses: Graph['spouses'] = new Map(members.map((person) => [person.id, []]));
  const children: Graph['children'] = new Map();

  for (const person of members) {
    const links = parentRelationsOf(person).flatMap(({ parentId, kind }) => {
      const parent = byId.get(parentId);
      return parent && parent.id !== person.id ? [{ parent, kind }] : [];
    });
    parents.set(person.id, links);
    for (const { parent, kind } of links) {
      if (kind === 'step') continue;
      children.set(parent.id, [...(children.get(parent.id) || []), person]);
    }
  }
  // A marriage may be recorded on one side only.
  const addSpouse = (person: Member, spouse: Member) => {
    const list = spouses.get(person.id)!;
    if (!list.some((item) => item.id === spouse.id)) list.push(spouse);
  };
  for (const person of members) {
    const ordered = spouseRelationsOf(person).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const { spouseId } of ordered) {
      const spouse = byId.get(spouseId);
      if (spouse && spouse.id !== person.id) addSpouse(person, spouse);
    }
  }
  for (const person of members) {
    for (const spouse of spouses.get(person.id)!) addSpouse(spouse, person);
  }
  return { byId, parents, spouses, children };
}

/** Every ancestor with the shortest line to it; the person is included at depth 0. */
function ancestorLines(person: Member, graph: Graph) {
  const lines = new Map<string, Line>([[person.id, { person, kinds: [], path: [person] }]]);
  const queue = [lines.get(person.id)!];
  for (let index = 0; index < queue.length; index += 1) {
    const line = queue[index];
    for (const { parent, kind } of graph.parents.get(line.person.id) || []) {
      if (kind === 'step' || lines.has(parent.id)) continue;
      const next = { person: parent, kinds: [...line.kinds, kind], path: [...line.path, parent] };
      lines.set(parent.id, next);
      queue.push(next);
    }
  }
  return lines;
}

function compare(left?: number, right?: number): Seniority {
  if (left === undefined || right === undefined || left === right) return 'unknown';
  return left < right ? 'older' : 'younger';
}

const parentOfGender = (person: Member, gender: Gender, graph: Graph) =>
  (graph.parents.get(person.id) || []).find(
    (link) => link.kind !== 'step' && link.parent.gender === gender,
  )?.parent;

/** Children of one father are numbered together here, whoever their mother is. */
function seniorityOf(person: Member, other: Member, graph: Graph): Seniority {
  const father = parentOfGender(person, 'male', graph);
  const otherFather = parentOfGender(other, 'male', graph);
  const sameNumbering = father || otherFather ? father?.id === otherFather?.id : true;
  const byOrder = compare(person.siblingOrder, other.siblingOrder);
  const byYear = compare(person.born, other.born);
  if (sameNumbering) return byOrder !== 'unknown' ? byOrder : byYear;
  return byYear;
}

const opposite = (value: Seniority): Seniority =>
  value === 'older' ? 'younger' : value === 'younger' ? 'older' : 'unknown';

function findBlood(a: Member, b: Member, graph: Graph): BloodResult | null {
  const linesA = ancestorLines(a, graph);
  const linesB = ancestorLines(b, graph);
  let best: { lineA: Line; lineB: Line } | null = null;
  const size = (pair: { lineA: Line; lineB: Line }) => pair.lineA.path.length + pair.lineB.path.length;
  for (const [id, lineA] of linesA) {
    const lineB = linesB.get(id);
    if (!lineB) continue;
    const pair = { lineA, lineB };
    // Both grandparents tie: name the grandfather, as the genealogy does.
    if (
      !best ||
      size(pair) < size(best) ||
      (size(pair) === size(best) &&
        best.lineA.person.gender !== 'male' &&
        lineA.person.gender === 'male')
    ) {
      best = pair;
    }
  }
  if (!best) return null;

  const pathA = best.lineA.path;
  const pathB = best.lineB.path;
  const up = pathA.length - 1;
  const down = pathB.length - 1;
  const branchA = pathA[up - 1];
  const branchB = pathB[down - 1];
  const seniority = branchA && branchB ? seniorityOf(branchB, branchA, graph) : 'unknown';
  const relation = (
    target: Member,
    ownPath: Member[],
    ownDepth: number,
    otherDepth: number,
    rank: Seniority,
    kinds: ParentageKind[],
  ): BloodRelation => ({
    up: ownDepth,
    down: otherDepth,
    target,
    seniority: rank,
    parentGender: ownPath[1]?.gender ?? 'unknown',
    branchGender: ownPath[ownDepth - 1]?.gender ?? 'unknown',
    directKind: kinds[0] ?? 'biological',
  });
  const directKinds = up === 0 ? best.lineB.kinds : best.lineA.kinds;
  return {
    forward: relation(b, pathA, up, down, seniority, directKinds),
    // From an ancestor down, nội/ngoại follows the descendant's own parent.
    backward: relation(a, pathB, down, up, opposite(seniority), directKinds),
    ancestor: best.lineA.person,
    pathA,
    pathB,
    branchA,
    branchB,
  };
}

/** Bác, chú, cô, cậu, dì. An older sibling of the mother is "bác" in the North. */
function elderTerm(side: Gender, seniority: Seniority, gender: Gender) {
  const younger =
    side === 'male'
      ? pick(gender, 'chú', 'cô')
      : side === 'female'
        ? pick(gender, 'cậu', 'dì')
        : pick(gender, 'chú/cậu', 'cô/dì');
  if (seniority === 'older') return 'bác';
  return seniority === 'younger' ? younger : `bác/${younger}`;
}

function elderPrefix(gap: number, gender: Gender) {
  if (gap === 2) return pick(gender, 'ông', 'bà');
  if (gap === 3) return 'cụ';
  return gap === 4 ? 'kỵ' : '';
}

function juniorTerm(gap: number) {
  if (gap <= 2) return 'cháu';
  if (gap === 3) return 'chắt';
  return gap === 4 ? 'chút (chít)' : '';
}

function siblingStem(seniority: Seniority, gender: Gender) {
  if (seniority === 'older') return pick(gender, 'anh', 'chị');
  if (seniority === 'younger') return 'em';
  return `${pick(gender, 'anh', 'chị')}/em`;
}

/** What the viewer calls a blood relative. */
function bloodTerm(relation: BloodRelation, mirrorParentGender: Gender): string {
  const { up, down, target, seniority } = relation;
  const gap = up - down;
  const side =
    relation.parentGender === 'male' ? 'paternal' : relation.parentGender === 'female' ? 'maternal' : 'unknown';

  if (down === 0) {
    if (up === 1) return parentTerm(target.gender, relation.directKind);
    return up === 4 ? pick(target.gender, 'kỵ ông', 'kỵ bà') : ancestorTerm(target.gender, up, side);
  }
  if (up === 0) {
    if (down === 1) {
      return relation.directKind === 'adoptive' ? 'con nuôi' : pick(target.gender, 'con trai', 'con gái', 'con');
    }
    if (down === 2) {
      const childSide =
        mirrorParentGender === 'male' ? 'paternal' : mirrorParentGender === 'female' ? 'maternal' : 'unknown';
      return descendantTerm(target.gender, down, childSide);
    }
    return juniorTerm(down) || `hậu duệ cách ${down} đời`;
  }

  if (gap === 0) {
    const stem = siblingStem(seniority, target.gender);
    if (up > 1) return `${stem} họ`;
    if (seniority === 'older') return pick(target.gender, 'anh trai', 'chị gái', 'anh/chị');
    if (seniority === 'younger') return pick(target.gender, 'em trai', 'em gái', 'em');
    return stem;
  }

  const close = down === 1;
  if (gap > 0) {
    if (gap === 1) {
      return elderTerm(relation.parentGender, seniority, target.gender) + (close ? '' : ' họ');
    }
    const prefix = elderPrefix(gap, target.gender);
    if (!prefix) return `bậc tổ trong họ (trên ${gap} đời)`;
    return close ? `${prefix} ${elderTerm(relation.branchGender, seniority, target.gender)}` : `${prefix} họ`;
  }
  const term = juniorTerm(-gap);
  return term ? term + (up === 1 ? '' : ' họ') : `hậu duệ trong họ (dưới ${-gap} đời)`;
}

const SPOUSE_OF_ELDER: Record<string, string> = {
  bác: 'bác',
  chú: 'thím',
  cô: 'dượng',
  cậu: 'mợ',
  dì: 'dượng',
};

/** What the viewer calls the husband or wife of a blood relative. */
function spouseOfRelativeTerm(relation: BloodRelation, spouse: Member, relativeTerm: string): string {
  const { up, down, seniority, target } = relation;
  const gap = up - down;
  const { gender } = spouse;
  if (up === 0 || gap < 0) {
    const stem = up === 0 ? (down === 1 ? 'con' : juniorTerm(down)) : juniorTerm(-gap);
    if (!stem) return `${pick(gender, 'chồng', 'vợ')} của ${relativeTerm}`;
    return `${stem} ${pick(gender, 'rể', 'dâu')}${up > 1 ? ' họ' : ''}`;
  }
  if (gap === 0) {
    return `${siblingStem(seniority, gender)} ${pick(gender, 'rể', 'dâu')}${up > 1 ? ' họ' : ''}`;
  }
  const suffix = down > 1 ? ' họ' : '';
  const prefix = gap === 1 ? '' : elderPrefix(gap, gender);
  if (gap > 1 && (!prefix || suffix)) {
    return prefix ? `${prefix} họ` : `${pick(gender, 'chồng', 'vợ')} của ${relativeTerm}`;
  }
  const side = gap === 1 ? relation.parentGender : relation.branchGender;
  const terms = elderTerm(side, seniority, target.gender)
    .split('/')
    .map((term) => SPOUSE_OF_ELDER[term]);
  const base = [...new Set(terms)].join('/');
  const gendered = gap === 1 && base === 'bác' ? pick(gender, 'bác trai', 'bác gái', 'bác') : base;
  return `${prefix ? `${prefix} ` : ''}${gendered}${suffix}`;
}

/** What someone calls a blood relative of their own husband or wife. */
function relativeOfSpouseTerm(relation: BloodRelation, term: string, spouse: Member): string {
  const suffix = pick(spouse.gender, 'chồng', 'vợ');
  if (relation.down === 0 && relation.up === 1) {
    return relation.directKind === 'adoptive' ? `${term} (bên ${suffix})` : `${term} ${suffix}`;
  }
  if (relation.up === relation.down) {
    const stem = siblingStem(relation.seniority, relation.target.gender);
    return relation.up === 1 ? `${stem} ${suffix}` : `${stem} họ (bên ${suffix})`;
  }
  return relation.up > relation.down ? `${term} (bên ${suffix})` : term;
}

const wifeOf = (person: Member) => pick(person.gender, 'chồng', 'vợ', 'phối ngẫu');

function parentStep(parent: Member, kind: ParentageKind = 'biological') {
  return parentTerm(parent.gender, kind);
}

function childStep(child: Member) {
  return pick(child.gender, 'con trai', 'con gái', 'con');
}

function bloodChain(blood: BloodResult): KinshipChainStep[] {
  const up = blood.pathA.map((person, index) => ({
    personId: person.id,
    name: memberName(person),
    relation: index === 0 ? '' : parentStep(person),
  }));
  const down = blood.pathB
    .slice(0, -1)
    .reverse()
    .map((person) => ({ personId: person.id, name: memberName(person), relation: childStep(person) }));
  return [...up, ...down];
}

const step = (person: Member, relation: string): KinshipChainStep => ({
  personId: person.id,
  name: memberName(person),
  relation,
});

/** Puts a spouse before the chain: the old first person becomes their partner. */
function withSpouseFirst(person: Member, partner: Member, chain: KinshipChainStep[]) {
  return [step(person, ''), { ...chain[0], relation: wifeOf(partner) }, ...chain.slice(1)];
}

type Draft = Omit<KinshipLookup, 'uncertain' | 'generationGap'> & { generationGap?: number };

function bloodTerms(blood: BloodResult) {
  const aCallsB = bloodTerm(blood.forward, blood.backward.parentGender);
  const bCallsA = bloodTerm(blood.backward, blood.forward.parentGender);
  const { up, down } = blood.forward;
  const notes: string[] = [];
  const incompleteIds: string[] = [];
  // Rank only changes the wording between siblings, cousins, and bác/chú/cô.
  const rankMatters = up > 0 && down > 0 && (up === down || Math.min(up, down) === 1 || Math.abs(up - down) === 1);
  if (rankMatters && blood.forward.seniority === 'unknown' && blood.branchA && blood.branchB && /\//.test(aCallsB + bCallsA)) {
    notes.push(
      `Chưa rõ ${memberName(blood.branchA)} và ${memberName(blood.branchB)} ai là bậc trên. Bổ sung thứ tự con hoặc năm sinh để xác định.`,
    );
    incompleteIds.push(blood.branchA.id, blood.branchB.id);
  }
  return { aCallsB, bCallsA, notes, incompleteIds };
}

function bloodSummary(a: Member, b: Member, blood: BloodResult, graph: Graph) {
  const { up, down, parentGender } = blood.forward;
  if (up === 0 || down === 0) return 'Quan hệ trực hệ.';
  const line =
    parentGender === 'male' ? 'bên nội' : parentGender === 'female' ? 'bên ngoại' : 'trong họ';
  const ancestor = memberName(blood.ancestor);
  if (up === 1 && down === 1) {
    const differs = (gender: Gender) => {
      const left = parentOfGender(a, gender, graph);
      const right = parentOfGender(b, gender, graph);
      return left && right && left.id !== right.id;
    };
    const half = differs('female') ? 'cùng cha khác mẹ, ' : differs('male') ? 'cùng mẹ khác cha, ' : '';
    return `Anh chị em ${half}${half ? '' : 'cùng '}là con của ${ancestor}.`;
  }
  const gap = up - down;
  const rank =
    gap === 0
      ? 'ngang hàng'
      : `${memberName(gap > 0 ? b : a)} ở bậc trên ${Math.abs(gap)} đời`;
  return `Họ hàng ${line} của ${memberName(a)}, ${rank}. Tổ tiên chung gần nhất là ${ancestor}.`;
}

/** A stepmother is not assumed: many old records name the father only. */
function spouseOfAncestor(
  person: Member,
  partner: Member,
  descendant: Member,
  blood: BloodResult,
  partnerTerm: string,
) {
  const path = blood.pathB.length > 1 ? blood.pathB : blood.pathA;
  const depth = path.length - 1;
  const child = path[depth - 1];
  const missing = child.parents.length < 2;
  const note = `Hồ sơ ${memberName(child)} chỉ ghi ${partner.gender === 'male' ? 'cha' : 'mẹ'}, chưa ghi ${partner.gender === 'male' ? 'mẹ' : 'cha'}, nên chưa chắc ${memberName(person)} có phải người sinh thành.`;
  if (depth === 1) {
    const own = parentTerm(person.gender, 'biological');
    const stepTerm = parentTerm(person.gender, 'step');
    return {
      term: missing ? `${own}/${stepTerm}` : stepTerm,
      reverse: missing
        ? `${pick(descendant.gender, 'con trai', 'con gái', 'con')}/con riêng của ${wifeOf(partner)}`
        : `con riêng của ${wifeOf(partner)}`,
      notes: missing ? [note] : [],
      incompleteIds: missing ? [child.id] : [],
    };
  }
  const parentGender = path[1]?.gender;
  const side = parentGender === 'male' ? 'paternal' : parentGender === 'female' ? 'maternal' : 'unknown';
  const direct =
    depth === 4 ? pick(person.gender, 'kỵ ông', 'kỵ bà') : ancestorTerm(person.gender, depth, side);
  return {
    term: missing ? direct : `${wifeOf(person)} của ${partnerTerm}`,
    reverse: missing ? juniorTerm(depth) || `hậu duệ cách ${depth} đời` : `cháu của ${wifeOf(partner)}`,
    notes: missing ? [note] : [],
    incompleteIds: missing ? [child.id] : [],
  };
}

/** A is married to `partner`, a blood relative of B. */
function throughSpouse(a: Member, partner: Member, b: Member, graph: Graph): Draft | null {
  const blood = findBlood(partner, b, graph);
  if (!blood) return null;
  const terms = bloodTerms(blood);
  const shared = {
    category: 'marriage' as const,
    summary: `Quan hệ qua hôn nhân: ${memberName(a)} là ${wifeOf(a)} của ${memberName(partner)}.`,
    chain: withSpouseFirst(a, partner, bloodChain(blood)),
    generationGap: blood.forward.up - blood.forward.down,
  };
  if (blood.forward.up === 0) {
    const ancestral = spouseOfAncestor(a, partner, b, blood, terms.bCallsA);
    return {
      ...shared,
      aCallsB: ancestral.reverse,
      bCallsA: ancestral.term,
      notes: ancestral.notes,
      incompleteIds: ancestral.incompleteIds,
    };
  }
  return {
    ...shared,
    aCallsB: relativeOfSpouseTerm(blood.forward, terms.aCallsB, partner),
    bCallsA: spouseOfRelativeTerm(blood.backward, a, terms.bCallsA),
    notes: terms.notes,
    incompleteIds: terms.incompleteIds,
  };
}

function reverseChain(chain: KinshipChainStep[], graph: Graph): KinshipChainStep[] {
  const people = [...chain].reverse().map((item) => graph.byId.get(item.personId)!);
  return people.map((person, index) => step(person, index ? relationToPrevious(people[index - 1], person, graph) : ''));
}

function relationToPrevious(previous: Member, person: Member, graph: Graph) {
  const asParent = (graph.parents.get(previous.id) || []).find((link) => link.parent.id === person.id);
  if (asParent) return parentStep(person, asParent.kind);
  if ((graph.parents.get(person.id) || []).some((link) => link.parent.id === previous.id)) return childStep(person);
  return wifeOf(person);
}

function flip(draft: Draft, graph: Graph): Draft {
  return {
    ...draft,
    aCallsB: draft.bCallsA,
    bCallsA: draft.aCallsB,
    generationGap: -(draft.generationGap ?? 0),
    chain: reverseChain(draft.chain, graph),
  };
}

/** Both married into the family: the partners are blood relatives. */
function throughBothSpouses(a: Member, b: Member, graph: Graph): Draft | null {
  let best: { partnerA: Member; partnerB: Member; blood: BloodResult } | null = null;
  for (const partnerA of graph.spouses.get(a.id)!) {
    for (const partnerB of graph.spouses.get(b.id)!) {
      if (partnerA.id === partnerB.id) continue;
      const blood = findBlood(partnerA, partnerB, graph);
      if (blood && (!best || blood.pathA.length + blood.pathB.length < best.blood.pathA.length + best.blood.pathB.length)) {
        best = { partnerA, partnerB, blood };
      }
    }
  }
  if (!best) return null;
  const { partnerA, partnerB, blood } = best;
  const terms = bloodTerms(blood);
  const { up, down } = blood.forward;
  let aCallsB: string;
  let bCallsA: string;
  let { notes, incompleteIds } = terms;
  let summary = `Quan hệ qua hôn nhân của cả hai: ${memberName(partnerA)} và ${memberName(partnerB)} là họ hàng.`;

  if (up === 0 || down === 0) {
    // One partner descends from the other.
    const bIsElder = down === 0;
    const elder = bIsElder ? b : a;
    const elderPartner = bIsElder ? partnerB : partnerA;
    const juniorPartner = bIsElder ? partnerA : partnerB;
    const junior = bIsElder ? a : b;
    const ancestral = spouseOfAncestor(elder, elderPartner, juniorPartner, blood, bIsElder ? terms.aCallsB : terms.bCallsA);
    const depth = Math.max(up, down);
    const elderCalled = depth === 1
      ? ancestral.term
          .split('/')
          .map((term) => `${term}${/ (kế|dượng)$/.test(term) ? ' của' : ''} ${wifeOf(juniorPartner)}`)
          .join('/')
      : `${ancestral.term} (bên ${wifeOf(juniorPartner)})`;
    const juniorCalled = spouseOfRelativeTerm(
      bIsElder ? blood.backward : blood.forward,
      junior,
      bIsElder ? terms.bCallsA : terms.aCallsB,
    );
    aCallsB = bIsElder ? elderCalled : juniorCalled;
    bCallsA = bIsElder ? juniorCalled : elderCalled;
    notes = ancestral.notes;
    incompleteIds = ancestral.incompleteIds;
  } else {
    aCallsB = spouseOfRelativeTerm(blood.forward, b, terms.aCallsB);
    bCallsA = spouseOfRelativeTerm(blood.backward, a, terms.bCallsA);
    if (up === 1 && down === 1) {
      if (a.gender === 'male' && b.gender === 'male') summary = 'Anh em đồng hao (cột chèo): vợ của hai người là chị em.';
      if (a.gender === 'female' && b.gender === 'female') summary = 'Chị em dâu: chồng của hai người là anh em.';
    }
  }
  return {
    category: 'marriage',
    aCallsB,
    bCallsA,
    summary,
    notes,
    incompleteIds,
    generationGap: up - down,
    chain: [...withSpouseFirst(a, partnerA, bloodChain(blood)), step(b, wifeOf(b))],
  };
}

function coSpouses(a: Member, b: Member, graph: Graph): Draft | null {
  const spousesB = new Set(graph.spouses.get(b.id)!.map((person) => person.id));
  const shared = graph.spouses.get(a.id)!.find((person) => spousesB.has(person.id));
  if (!shared) return null;
  const order = graph.spouses.get(shared.id)!.map((person) => person.id);
  const aFirst = order.indexOf(a.id) < order.indexOf(b.id);
  const wives = a.gender === 'female' && b.gender === 'female';
  return {
    category: 'marriage',
    aCallsB: wives ? (aFirst ? 'em' : 'chị') : null,
    bCallsA: wives ? (aFirst ? 'chị' : 'em') : null,
    summary: `${memberName(a)} và ${memberName(b)} đều là ${wives ? 'vợ' : 'phối ngẫu'} của ${memberName(shared)}; ngôi thứ theo thứ tự ghi trong gia phả.`,
    notes: [],
    incompleteIds: [],
    chain: [step(a, ''), step(shared, wifeOf(shared)), step(b, wifeOf(b))],
  };
}

function coParents(a: Member, b: Member, graph: Graph): Draft | null {
  for (const childA of graph.children.get(a.id) || []) {
    for (const childB of graph.spouses.get(childA.id)!) {
      if (!(graph.children.get(b.id) || []).some((child) => child.id === childB.id)) continue;
      const term = (person: Member) => `${pick(person.gender, 'ông', 'bà')} thông gia`;
      return {
        category: 'marriage',
        aCallsB: term(b),
        bCallsA: term(a),
        summary: `Thông gia: ${memberName(childA)} và ${memberName(childB)} là vợ chồng.`,
        notes: [],
        incompleteIds: [],
        chain: [step(a, ''), step(childA, childStep(childA)), step(childB, wifeOf(childB)), step(b, parentStep(b))],
      };
    }
  }
  return null;
}

/** No customary term: show how the two records connect instead of guessing. */
function shortestChain(a: Member, b: Member, graph: Graph): KinshipChainStep[] {
  const previous = new Map<string, Member | null>([[a.id, null]]);
  const queue = [a];
  for (let index = 0; index < queue.length && !previous.has(b.id); index += 1) {
    const person = queue[index];
    const near = [
      ...(graph.parents.get(person.id) || []).map((link) => link.parent),
      ...(graph.children.get(person.id) || []),
      ...graph.spouses.get(person.id)!,
    ];
    for (const next of near) {
      if (previous.has(next.id)) continue;
      previous.set(next.id, person);
      queue.push(next);
    }
  }
  if (!previous.has(b.id)) return [];
  const people: Member[] = [];
  for (let person: Member | null = b; person; person = previous.get(person.id) ?? null) people.unshift(person);
  return people.map((person, index) => step(person, index ? relationToPrevious(people[index - 1], person, graph) : ''));
}

const shortest = (drafts: Array<Draft | null>) =>
  drafts
    .filter((draft): draft is Draft => draft !== null)
    .sort((left, right) => left.chain.length - right.chain.length)[0];

function resolve(a: Member, b: Member, graph: Graph): Draft {
  const base = { notes: [] as string[], incompleteIds: [] as string[] };
  if (a.id === b.id) {
    return { ...base, category: 'self', aCallsB: null, bCallsA: null, summary: 'Hãy chọn hai người khác nhau.', chain: [] };
  }
  if (graph.spouses.get(a.id)!.some((person) => person.id === b.id)) {
    return {
      ...base,
      category: 'marriage',
      aCallsB: wifeOf(b),
      bCallsA: wifeOf(a),
      summary: 'Quan hệ vợ chồng được ghi trong gia phả.',
      chain: [step(a, ''), step(b, wifeOf(b))],
    };
  }

  for (const [child, parent, parentIsB] of [[a, b, true], [b, a, false]] as const) {
    const link = (graph.parents.get(child.id) || []).find((item) => item.parent.id === parent.id);
    if (link?.kind !== 'step') continue;
    const parentCalled = parentTerm(parent.gender, 'step');
    return {
      ...base,
      category: 'marriage',
      aCallsB: parentIsB ? parentCalled : 'con riêng',
      bCallsA: parentIsB ? 'con riêng' : parentCalled,
      summary: 'Quan hệ cha mẹ kế được ghi trong gia phả.',
      generationGap: parentIsB ? 1 : -1,
      chain: [step(a, ''), step(b, parentIsB ? parentCalled : 'con riêng')],
    };
  }

  const blood = findBlood(a, b, graph);
  if (blood) {
    return {
      ...bloodTerms(blood),
      category: 'blood',
      summary: bloodSummary(a, b, blood, graph),
      commonAncestorId: blood.ancestor.id,
      generationGap: blood.forward.up - blood.forward.down,
      chain: bloodChain(blood),
    };
  }

  const throughB = shortest(graph.spouses.get(b.id)!.map((partner) => throughSpouse(b, partner, a, graph)));
  const married = shortest([
    ...graph.spouses.get(a.id)!.map((partner) => throughSpouse(a, partner, b, graph)),
    throughB ? flip(throughB, graph) : null,
  ]);
  const found =
    married || coSpouses(a, b, graph) || coParents(a, b, graph) || throughBothSpouses(a, b, graph);
  if (found) return found;

  const chain = shortestChain(a, b, graph);
  return chain.length
    ? {
        ...base,
        category: 'distant',
        aCallsB: null,
        bCallsA: null,
        summary: 'Hai người chỉ liên hệ qua nhiều cuộc hôn nhân, không có danh xưng cố định. Thường xưng hô theo tuổi tác.',
        generationGap: a.generation - b.generation,
        chain,
      }
    : {
        ...base,
        category: 'none',
        aCallsB: null,
        bCallsA: null,
        summary: 'Gia phả chưa ghi nhận mối liên hệ nào giữa hai người.',
        generationGap: a.generation - b.generation,
        chain: [],
      };
}

export function lookupKinship(
  firstId: string,
  secondId: string,
  members: Member[],
): KinshipLookup | undefined {
  const graph = buildGraph(members);
  const a = graph.byId.get(firstId);
  const b = graph.byId.get(secondId);
  if (!a || !b) return undefined;
  const draft = resolve(a, b, graph);
  // `|| 0` also turns -0, left by flipping a pair, into 0.
  return { ...draft, generationGap: draft.generationGap || 0, uncertain: draft.notes.length > 0 };
}
