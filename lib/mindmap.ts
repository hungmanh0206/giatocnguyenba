import type { FamilyLink, Household } from './tree-layout.ts';

export type MindmapNode = {
  group: Household;
  children: MindmapNode[];
  /** People below this household, spouses included. */
  descendants: number;
};

/** The households of `layoutFamily` as nested rows, siblings in tree order. */
export function buildMindmap(groups: Household[], links: FamilyLink[]): MindmapNode[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const childrenBySource = new Map<string, Household[]>();
  const placed = new Set<string>();
  for (const link of links) {
    const child = byId.get(link.target);
    // One row for each household, even when two parents lead to it.
    if (!child || !byId.has(link.source) || placed.has(child.id)) continue;
    placed.add(child.id);
    childrenBySource.set(link.source, [...(childrenBySource.get(link.source) || []), child]);
  }
  const build = (group: Household): MindmapNode => {
    const children = (childrenBySource.get(group.id) || [])
      .sort((a, b) => a.x - b.x || a.y - b.y)
      .map(build);
    return {
      group,
      children,
      descendants: children.reduce(
        (total, child) => total + child.group.people.length + child.descendants,
        0,
      ),
    };
  };
  return groups
    .filter((group) => !placed.has(group.id))
    .sort((a, b) => a.x - b.x)
    .map(build);
}

/** Households that must be open for these people to be visible. */
export function householdsAbove(
  personIds: Iterable<string>,
  groups: Array<Pick<Household, 'id' | 'people'>>,
  links: Array<Pick<FamilyLink, 'source' | 'target'>>,
) {
  const wanted = new Set(personIds);
  const sources = new Map<string, string[]>();
  for (const link of links) {
    sources.set(link.target, [...(sources.get(link.target) || []), link.source]);
  }
  const above = new Set<string>();
  const queue = groups
    .filter((group) => group.people.some((person) => wanted.has(person.id)))
    .map((group) => group.id);
  while (queue.length) {
    for (const source of sources.get(queue.pop()!) || []) {
      if (above.has(source)) continue;
      above.add(source);
      queue.push(source);
    }
  }
  return above;
}
