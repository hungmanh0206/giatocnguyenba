import type { Member } from './family.ts';
import type { FamilyLink, Household } from './tree-layout.ts';

export type TreeScope = {
  /** Show this person, their descendants and the spouses of both. */
  rootId: string | null;
  hideSpouses: boolean;
  hideMaternal: boolean;
};

export const FULL_TREE: TreeScope = { rootId: null, hideSpouses: false, hideMaternal: false };

export const isFullTree = (scope: TreeScope) =>
  !scope.rootId && !scope.hideSpouses && !scope.hideMaternal;

function descendantsOf(ids: string[], members: Member[]) {
  const childrenByParent = new Map<string, string[]>();
  for (const child of members) {
    for (const parentId of child.parents) {
      childrenByParent.set(parentId, [...(childrenByParent.get(parentId) || []), child.id]);
    }
  }
  const found = new Set<string>();
  const queue = [...ids];
  while (queue.length) {
    for (const childId of childrenByParent.get(queue.pop()!) || []) {
      if (found.has(childId)) continue;
      found.add(childId);
      queue.push(childId);
    }
  }
  return found;
}

/** The members the tree should lay out. Original records are never changed. */
export function scopeMembers(members: Member[], scope: TreeScope): Member[] {
  let shown = members;
  const root = scope.rootId ? members.find((person) => person.id === scope.rootId) : undefined;

  if (root) {
    const line = descendantsOf([root.id], members).add(root.id);
    const kept = new Set(line);
    for (const person of members) {
      if (line.has(person.id)) person.spouses.forEach((id) => kept.add(id));
      else if (person.spouses.some((id) => line.has(id))) kept.add(person.id);
    }
    shown = shown.filter((person) => kept.has(person.id));
  }

  if (scope.hideMaternal) {
    const byId = new Map(members.map((person) => [person.id, person]));
    // Children of a clan daughter. With a clan father they are his line.
    const maternal = shown
      .filter((person) => {
        if (person.id === root?.id) return false;
        const clanParents = person.parents
          .map((id) => byId.get(id))
          .filter((parent) => parent?.isClanMember);
        return (
          clanParents.length > 0 &&
          clanParents.every((parent) => parent!.gender === 'female' && parent!.id !== root?.id)
        );
      })
      .map((person) => person.id);
    const hidden = new Set([...maternal, ...descendantsOf(maternal, shown)]);
    if (root) hidden.delete(root.id);
    shown = shown.filter(
      (person) =>
        !hidden.has(person.id) &&
        // Their own spouses go with them.
        (person.isClanMember ||
          !person.spouses.length ||
          person.spouses.some((id) => byId.has(id) && !hidden.has(id))),
    );
  }

  if (scope.hideSpouses) {
    const ids = new Set(shown.map((person) => person.id));
    const isSpouseOnly = (person: Member) =>
      !person.isClanMember &&
      person.id !== root?.id &&
      !person.parents.some((id) => ids.has(id)) &&
      person.spouses.some((id) => ids.has(id));
    const hidden = new Set(shown.filter(isSpouseOnly).map((person) => person.id));
    // Keep a spouse who is the only link between a child and the tree.
    for (const child of shown) {
      const parents = child.parents.filter((id) => ids.has(id));
      if (parents.length && parents.every((id) => hidden.has(id))) hidden.delete(parents[0]);
    }
    shown = shown.filter((person) => !hidden.has(person.id));
  }
  return shown;
}

/** Households to collapse so that the tree stops at `generation`. */
export function collapseAtGeneration(
  groups: Array<Pick<Household, 'id' | 'generation'>>,
  links: Array<Pick<FamilyLink, 'source'>>,
  generation: number,
) {
  const withChildren = new Set(links.map((link) => link.source));
  return new Set(
    groups
      .filter((group) => group.generation >= generation && withChildren.has(group.id))
      .map((group) => group.id),
  );
}
