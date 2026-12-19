import { compareSiblingOrder, memberName, type Member } from './family.ts';

export const FAMILY_UNIT_WIDTH = 248;
export const FAMILY_UNIT_HEIGHT = 164;
export const COMPACT_FAMILY_UNIT_HEIGHT = 118;
export const ROOT_FAMILY_WIDTH = 310;
export const ROOT_FAMILY_HEIGHT = 202;
export const TERMINAL_NODE_WIDTH = 212;
export const TERMINAL_NODE_HEIGHT = 118;
// Kept for consumers that only need a typical tree-card measurement.
export const PERSON_WIDTH = FAMILY_UNIT_WIDTH;
export const PERSON_HEIGHT = FAMILY_UNIT_HEIGHT;
export const PERSON_GAP = 36;
const SIBLING_GAP = 32;
/** Childless siblings share a column of at most this many cards. */
const STACK_SIZE = 3;
const STACK_GAP = 18;
/** Room left of a column for the line that joins its cards. */
const STACK_RAIL = 20;
const ROOT_GAP = 104;
const GENERATION_GAP = 148;

export type Household = {
  id: string;
  clanMember: Member;
  spouses: Member[];
  people: Member[];
  wifeRoles: Record<string, string>;
  parentageLabel?: string;
  generation: number;
  lineageType: 'direct' | 'maternal-terminal';
  kind: 'family' | 'terminal';
  root: boolean;
  width: number;
  height: number;
  x: number;
  y: number;
  /** In a column of siblings: the line joins the card's left side. */
  stacked?: boolean;
};

export type FamilyLink = {
  id: string;
  source: string;
  target: string;
  childId: string;
  branchType: 'direct' | 'maternal-terminal' | 'source-context';
};

export type GenerationLane = {
  generation: number;
  y: number;
  /** Bottom of the tallest card or column; connectors run below it. */
  bottom: number;
};

export function collapsedDescendantGroups(
  links: FamilyLink[],
  collapsed: Iterable<string>,
) {
  const hidden = new Set<string>();
  const stack = [...collapsed];

  while (stack.length) {
    const parent = stack.pop()!;
    for (const link of links) {
      if (link.source === parent && !hidden.has(link.target)) {
        hidden.add(link.target);
        stack.push(link.target);
      }
    }
  }

  return hidden;
}

function legacyClanMember(person: Member) {
  return /^Nguyễn (Bá|Thị)(?:\s|$)/i.test(person.name);
}

function clanPeopleForTree(members: Member[]) {
  const marked = members.filter((person) => person.isClanMember);
  const legacy = members.filter(legacyClanMember);
  // Some existing Firestore records were created before membership was modelled.
  return marked.length ? marked : legacy.length ? legacy : members;
}

function lineageType(person: Member) {
  return (person.gender === 'female' &&
    (person.isClanMember || legacyClanMember(person))) ||
    person.lineageType === 'maternal-terminal'
    ? 'maternal-terminal'
    : 'direct';
}

function orderedPeople(members: Member[], indexOf: Map<string, number>) {
  return [...members].sort((a, b) => {
    const sourceOrder = indexOf.get(a.id)! - indexOf.get(b.id)!;
    return a.generation - b.generation || compareSiblingOrder(a, b) || sourceOrder;
  });
}

function compareGroups(
  a: Household,
  b: Household,
  indexOf: Map<string, number>,
) {
  return (
    compareSiblingOrder(a.clanMember, b.clanMember) ||
    indexOf.get(a.clanMember.id)! - indexOf.get(b.clanMember.id)!
  );
}

function wifeOrdinal(index: number) {
  const names = ['cả', 'hai', 'ba', 'tư', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười'];
  return `Bà ${names[index] || `thứ ${index + 1}`}`;
}

function wivesOf(husband: Member, lookup: Map<string, Member>) {
  return husband.spouses
    .map((id) => lookup.get(id))
    .filter((person): person is Member => !!person && person.gender === 'female');
}

function wifeRolesFor(people: Member[], lookup: Map<string, Member>) {
  const wifeRoles: Record<string, string> = {};

  for (const husband of people.filter((person) => person.gender === 'male')) {
    const wives = wivesOf(husband, lookup);
    if (wives.length < 2) continue;
    wives.forEach((wife, index) => {
      wifeRoles[wife.id] = wifeOrdinal(index);
    });
  }

  return wifeRoles;
}

function parentageLabelFor(person: Member, lookup: Map<string, Member>) {
  const parents = person.parents
    .map((id) => lookup.get(id))
    .filter((parent): parent is Member => !!parent);
  const father = parents.find((parent) => parent.gender === 'male');
  const mother = parents.find((parent) => parent.gender === 'female');
  if (!father) return mother ? `Con của ${memberName(mother)}` : undefined;

  const wives = wivesOf(father, lookup);
  if (wives.length < 2) return undefined;

  const wifeIndex = mother ? wives.findIndex((wife) => wife.id === mother.id) : -1;
  return wifeIndex >= 0 ? `Con của ${wifeOrdinal(wifeIndex)}` : 'Chưa ghi nhận mẹ';
}

function familyHeight(
  spouseCount: number,
  root: boolean,
  hasParentageLabel = false,
) {
  const base = root
    ? ROOT_FAMILY_HEIGHT
    : spouseCount > 0
      ? FAMILY_UNIT_HEIGHT
      : COMPACT_FAMILY_UNIT_HEIGHT;
  return base + Math.max(0, spouseCount - 1) * 52 + (hasParentageLabel ? 18 : 0);
}

export function layoutFamily(
  members: Member[],
  collapsed: Iterable<string> = [],
  { compact = false }: { compact?: boolean } = {},
) {
  const lookup = new Map(members.map((person) => [person.id, person]));
  const indexOf = new Map(members.map((person, index) => [person.id, index]));
  const collapsedGroups = new Set(collapsed);
  const clanPeople = orderedPeople(clanPeopleForTree(members), indexOf);
  const childrenByParent = new Map<string, Member[]>();
  for (const person of members) {
    for (const parentId of person.parents) {
      const children = childrenByParent.get(parentId) || [];
      children.push(person);
      childrenByParent.set(parentId, children);
    }
  }
  const maternalChildIds = new Set<string>();
  const maternalDescendantIds = new Set<string>();
  for (const daughter of clanPeople.filter(
    (person) => lineageType(person) === 'maternal-terminal',
  )) {
    const directChildren = childrenByParent.get(daughter.id) || [];
    // A maternal branch stays expandable when the recorded data continues
    // beyond its direct children; otherwise it remains a compact terminal branch.
    if (
      directChildren.some(
        (child) => (childrenByParent.get(child.id) || []).length > 0,
      )
    ) {
      continue;
    }
    for (const child of directChildren) {
      maternalChildIds.add(child.id);
      const descendants = [...(childrenByParent.get(child.id) || [])];
      while (descendants.length) {
        const descendant = descendants.pop()!;
        if (maternalDescendantIds.has(descendant.id)) continue;
        maternalDescendantIds.add(descendant.id);
        descendants.push(...(childrenByParent.get(descendant.id) || []));
      }
    }
  }
  const treeClanPeople = clanPeople.filter(
    (person) =>
      !maternalChildIds.has(person.id) &&
      !maternalDescendantIds.has(person.id),
  );
  const minimumGeneration = Math.min(
    ...treeClanPeople.map((person) => person.generation),
    1,
  );
  const groups: Household[] = [];
  const groupOf = new Map<string, string>();

  for (const clanMember of treeClanPeople) {
    if (groupOf.has(clanMember.id)) continue;

    const spouses = clanMember.spouses
      .map((id) => lookup.get(id))
      .filter((person): person is Member => !!person)
      .filter((person) => !groupOf.has(person.id));
    // Keep each recorded spouse in the same household, including a co-spouse
    // connected through the direct partner. This preserves multi-wife families.
    for (const spouse of [...spouses]) {
      for (const coSpouseId of spouse.spouses) {
        const coSpouse = lookup.get(coSpouseId);
        if (
          !coSpouse ||
          coSpouse.id === clanMember.id ||
          groupOf.has(coSpouse.id) ||
          spouses.some((person) => person.id === coSpouse.id)
        ) {
          continue;
        }
        spouses.push(coSpouse);
      }
    }
    const root =
      clanMember.generation === minimumGeneration &&
      clanMember.parents.length === 0;
    const id = `family-${clanMember.id}`;
    const people = [clanMember, ...spouses];
    const parentageLabel = parentageLabelFor(clanMember, lookup);
    const group: Household = {
      id,
      clanMember,
      spouses,
      people,
      wifeRoles: wifeRolesFor(people, lookup),
      parentageLabel,
      generation: clanMember.generation,
      lineageType: lineageType(clanMember),
      kind: 'family',
      root,
      width: root ? ROOT_FAMILY_WIDTH : FAMILY_UNIT_WIDTH,
      height: familyHeight(spouses.length, root, !!parentageLabel),
      x: 0,
      y: 0,
    };
    groups.push(group);
    groupOf.set(clanMember.id, id);
    spouses.forEach((spouse) => groupOf.set(spouse.id, id));
  }

  function childrenOf(group: Household) {
    const parentIds = new Set(group.people.map((person) => person.id));
    return members.filter((person) =>
      person.parents.some((parentId) => parentIds.has(parentId)) ||
      (person.sourceContextParentId !== undefined &&
        parentIds.has(person.sourceContextParentId)),
    );
  }

  // Direct children outside the clan remain visible, but never become a new family unit.
  for (const family of groups.filter((group) => group.kind === 'family')) {
    for (const child of childrenOf(family)) {
      if (groupOf.has(child.id)) continue;
      const id = `terminal-${child.id}`;
      const parentageLabel = parentageLabelFor(child, lookup);
      groups.push({
        id,
        clanMember: child,
        spouses: [],
        people: [child],
        wifeRoles: {},
        parentageLabel,
        generation: child.generation,
        lineageType: 'maternal-terminal',
        kind: 'terminal',
        root: false,
        width: TERMINAL_NODE_WIDTH,
        height: TERMINAL_NODE_HEIGHT + (parentageLabel ? 18 : 0),
        x: 0,
        y: 0,
      });
      groupOf.set(child.id, id);
    }
  }

  const links: FamilyLink[] = [];
  const linkIds = new Set<string>();
  for (const family of groups.filter((group) => group.kind === 'family')) {
    for (const child of childrenOf(family)) {
      const target = groupOf.get(child.id);
      if (!target || target === family.id) continue;
      const id = `${family.id}-${target}`;
      if (linkIds.has(id)) continue;
      linkIds.add(id);
      links.push({
        id,
        source: family.id,
        target,
        childId: child.id,
        branchType:
          child.sourceContextParentId !== undefined &&
          family.people.some(
            (person) => person.id === child.sourceContextParentId,
          )
            ? 'source-context'
            : family.lineageType === 'maternal-terminal'
              ? 'maternal-terminal'
              : 'direct',
      });
    }
  }

  const groupById = new Map(groups.map((group) => [group.id, group]));
  const childrenByGroup = new Map<string, Household[]>();
  const parentGroups = new Set<string>();
  for (const link of links) {
    const child = groupById.get(link.target);
    if (!child) continue;
    const children = childrenByGroup.get(link.source) || [];
    children.push(child);
    childrenByGroup.set(link.source, children);
    parentGroups.add(link.target);
  }
  for (const children of childrenByGroup.values()) {
    children.sort((a, b) => compareGroups(a, b, indexOf));
  }

  // Each branch is packed against the one before it, generation by generation,
  // so a small branch can sit above the wide descendants of its neighbour.
  // Siblings keep their order and no two cards of a generation overlap.
  type Contour = Map<number, { left: number; right: number }>;
  type Block = { members: Household[]; offset: number };
  const blocksOf = new Map<string, Block[]>();
  const measured = new Set<string>();

  function siblingBlocks(children: Household[]): Block[] {
    const blocks: Block[] = [];
    let run: Household[] = [];
    const flush = () => {
      const columns = Math.ceil(run.length / STACK_SIZE);
      let start = 0;
      // Spread evenly: four siblings make 2 + 2, not 3 + 1.
      for (let column = 0; column < columns; column += 1) {
        const size = Math.ceil((run.length - start) / (columns - column));
        blocks.push({ members: run.slice(start, start + size), offset: 0 });
        start += size;
      }
      run = [];
    };
    for (const child of children) {
      const sameLane = !run.length || run[0].generation === child.generation;
      if (compact && !childrenByGroup.has(child.id)) {
        if (!sameLane) flush();
        run.push(child);
      } else {
        flush();
        blocks.push({ members: [child], offset: 0 });
      }
    }
    flush();
    return blocks;
  }

  function widen(contour: Contour, generation: number, left: number, right: number) {
    const current = contour.get(generation);
    contour.set(generation, {
      left: Math.min(left, current?.left ?? left),
      right: Math.max(right, current?.right ?? right),
    });
  }

  /** Space the branch takes in each generation, relative to its top card. */
  function measureBranch(group: Household): Contour {
    measured.add(group.id);
    const contour: Contour = new Map();
    const children = collapsedGroups.has(group.id)
      ? []
      : (childrenByGroup.get(group.id) || []).filter((child) => !measured.has(child.id));
    const blocks = siblingBlocks(children);
    const placed: Contour = new Map();
    for (const block of blocks) {
      let own: Contour;
      if (block.members.length > 1) {
        block.members.forEach((member) => measured.add(member.id));
        const half = Math.max(...block.members.map((member) => member.width)) / 2;
        own = new Map([
          [block.members[0].generation, { left: -half - STACK_RAIL, right: half }],
        ]);
      } else {
        own = measureBranch(block.members[0]);
      }
      let offset = -Infinity;
      for (const [generation, span] of own) {
        const before = placed.get(generation);
        if (before) offset = Math.max(offset, before.right + SIBLING_GAP - span.left);
      }
      block.offset = Number.isFinite(offset) ? offset : 0;
      for (const [generation, span] of own) {
        widen(placed, generation, span.left + block.offset, span.right + block.offset);
      }
    }
    if (blocks.length) {
      const middle = (blocks[0].offset + blocks[blocks.length - 1].offset) / 2;
      for (const block of blocks) block.offset -= middle;
      for (const [generation, span] of placed) {
        widen(contour, generation, span.left - middle, span.right - middle);
      }
    }
    widen(contour, group.generation, -group.width / 2, group.width / 2);
    blocksOf.set(group.id, blocks);
    return contour;
  }

  // Distance from the top of the generation lane, inside a column.
  const stackOffset = new Map<string, number>();
  function placeBranch(group: Household, centre: number) {
    group.x = centre - group.width / 2;
    for (const block of blocksOf.get(group.id) || []) {
      const blockCentre = centre + block.offset;
      if (block.members.length === 1) {
        placeBranch(block.members[0], blockCentre);
        continue;
      }
      const width = Math.max(...block.members.map((member) => member.width));
      const left = blockCentre - width / 2;
      let top = 0;
      for (const member of block.members) {
        member.x = left;
        member.stacked = true;
        stackOffset.set(member.id, top);
        top += member.height + STACK_GAP;
      }
    }
  }

  let forestRight = 0;
  function placeTree(root: Household) {
    const spans = [...measureBranch(root).values()];
    const left = Math.min(...spans.map((span) => span.left));
    placeBranch(root, forestRight - left);
    forestRight += Math.max(...spans.map((span) => span.right)) - left + ROOT_GAP;
  }
  groups
    .filter((group) => !parentGroups.has(group.id))
    .sort((a, b) =>
      a.generation - b.generation || compareGroups(a, b, indexOf),
    )
    .forEach(placeTree);
  // Invalid imported relationships should not hide a person from the canvas.
  for (const group of groups) {
    if (!measured.has(group.id)) placeTree(group);
  }

  const hiddenGroups = collapsedDescendantGroups(links, collapsedGroups);
  const generations = [...new Set(groups.map((group) => group.generation))].sort(
    (a, b) => a - b,
  );
  const generationLanes: GenerationLane[] = [];
  let laneY = 42;
  for (const generation of generations) {
    const lane = groups.filter((group) => group.generation === generation);
    for (const group of lane) group.y = laneY + (stackOffset.get(group.id) || 0);
    const visible = lane.filter((group) => !hiddenGroups.has(group.id));
    const bottom = Math.max(laneY, ...visible.map((group) => group.y + group.height));
    generationLanes.push({ generation, y: laneY, bottom });
    laneY = bottom + GENERATION_GAP;
  }

  return {
    groups,
    links,
    groupOf,
    generationLanes,
    visibleMemberIds: new Set(
      groups.flatMap((group) => group.people.map((person) => person.id)),
    ),
  };
}

export type FamilyConnector = {
  id: string;
  source: string;
  targets: string[];
  lines: Array<{ d: string; dashed: boolean }>;
};

/** Lines from each household to its children, in the coordinates of the layout. */
export function familyConnectors(
  groups: Household[],
  links: FamilyLink[],
  lanes: GenerationLane[],
): FamilyConnector[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const laneBottom = new Map(lanes.map((lane) => [lane.generation, lane.bottom]));
  const bySource = new Map<string, FamilyLink[]>();
  for (const link of links) {
    if (!byId.has(link.source) || !byId.has(link.target)) continue;
    const key = `${link.source}-family-bus-${link.branchType === 'source-context' ? 'context' : 'direct'}`;
    bySource.set(key, [...(bySource.get(key) || []), link]);
  }

  return [...bySource].map(([id, siblings]) => {
    const source = byId.get(siblings[0].source)!;
    const context = siblings[0].branchType === 'source-context';
    const sourceX = source.x + source.width / 2;
    const sourceY = source.y + source.height;
    // Below every card of the parents' generation, so no line crosses one.
    const busY = (laneBottom.get(source.generation) ?? sourceY) + (context ? 66 : 50);
    const xs: number[] = [];
    const lines = siblings.map((link) => {
      const target = byId.get(link.target)!;
      const x = target.stacked ? target.x - STACK_RAIL / 2 : target.x + target.width / 2;
      xs.push(x);
      return {
        d: target.stacked
          ? `M${x} ${busY}V${target.y + 28}H${target.x}`
          : `M${x} ${busY}V${target.y}`,
        dashed: link.branchType !== 'direct',
      };
    });
    lines.unshift({
      d: `M${sourceX} ${sourceY}V${busY}M${Math.min(sourceX, ...xs)} ${busY}H${Math.max(sourceX, ...xs)}`,
      dashed: context,
    });
    return { id, source: source.id, targets: siblings.map((link) => link.target), lines };
  });
}
