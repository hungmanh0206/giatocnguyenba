import test from 'node:test';
import assert from 'node:assert/strict';
import { seedMembers } from '../lib/family.ts';
import { computeFamilyStats } from '../lib/genealogy/family-stats.ts';
import { drawTree, imageScale } from '../lib/tree-export.ts';
import { collapsedDescendantGroups, layoutFamily } from '../lib/tree-layout.ts';
import { collapseAtGeneration, FULL_TREE, scopeMembers } from '../lib/tree-view.ts';

const person = (id, gender, parents = [], extra = {}) => ({
  id,
  name: id,
  gender,
  isClanMember: true,
  lineageType: 'direct',
  generation: 1,
  branch: 1,
  parents,
  spouses: [],
  ...extra,
});
const family = [
  person('to', 'male', [], { spouses: ['ba-to'], born: 1900, died: 1980 }),
  person('ba-to', 'female', [], { spouses: ['to'], isClanMember: false, born: 1904, lifeStatus: 'deceased' }),
  person('con-trai', 'male', ['to', 'ba-to'], { generation: 2, spouses: ['dau'], born: 1930, lifeStatus: 'living' }),
  person('dau', 'female', [], { generation: 2, isClanMember: false, spouses: ['con-trai'] }),
  person('con-gai', 'female', ['to', 'ba-to'], { generation: 2, spouses: ['re'] }),
  person('re', 'male', [], { generation: 2, isClanMember: false, spouses: ['con-gai'] }),
  person('chau-noi', 'male', ['con-trai', 'dau'], { generation: 3 }),
  person('chau-ngoai', 'female', ['con-gai', 're'], { generation: 3, isClanMember: false }),
];
const ids = (scope) => scopeMembers(family, { ...FULL_TREE, ...scope }).map((item) => item.id);

test('tree scope keeps a branch with its spouses and hides only what was asked', () => {
  assert.equal(ids({}).length, family.length);
  assert.deepEqual(ids({ rootId: 'con-trai' }), ['con-trai', 'dau', 'chau-noi']);
  assert.deepEqual(ids({ hideSpouses: true }), ['to', 'con-trai', 'con-gai', 'chau-noi', 'chau-ngoai']);
  assert.ok(!ids({ hideMaternal: true }).includes('chau-ngoai'));
  assert.ok(ids({ hideMaternal: true }).includes('con-gai'));
  // The daughter's own branch still shows her children.
  assert.ok(ids({ hideMaternal: true, rootId: 'con-gai' }).includes('chau-ngoai'));
});

test('a spouse who is the only recorded parent is never hidden', () => {
  const members = family.map((item) => (item.id === 'chau-noi' ? { ...item, parents: ['dau'] } : item));
  assert.ok(scopeMembers(members, { ...FULL_TREE, hideSpouses: true }).some((item) => item.id === 'dau'));
});

test('collapsing at a generation hides everyone below it', () => {
  const model = layoutFamily(seedMembers);
  const hidden = collapsedDescendantGroups(model.links, collapseAtGeneration(model.groups, model.links, 3));
  for (const group of model.groups) assert.equal(hidden.has(group.id), group.generation > 3, group.id);
});

test('statistics add up and leave out what is not recorded', () => {
  const stats = computeFamilyStats(family, family, 2026);
  assert.equal(stats.male + stats.female + stats.unknownGender, stats.total);
  assert.equal(stats.clan + stats.daughtersInLaw + stats.sonsInLaw + stats.maternal, stats.total);
  assert.equal(stats.daughtersInLaw, 2);
  assert.equal(stats.sonsInLaw, 1);
  // ba-to has no year of death, so she does not count.
  assert.deepEqual([stats.lifespan.counted, stats.lifespan.average], [1, 80]);
  assert.equal(stats.lifespan.oldestLiving?.person.id, 'con-trai');
  assert.equal(stats.zodiac.find((row) => row.label === 'Tý')?.count, 1);
  // Each couple is one family.
  assert.equal(stats.parentsCount, 3);
  assert.equal(computeFamilyStats([], family, 2026).averageChildren, null);

  const real = computeFamilyStats(seedMembers, seedMembers, 2026);
  assert.equal(real.generations.reduce((sum, row) => sum + row.total, 0), seedMembers.length);
  assert.equal(real.clan + real.daughtersInLaw + real.sonsInLaw + real.maternal, real.total);
});

test('the exported drawing escapes names and stays inside browser limits', () => {
  const members = family.map((item) => (item.id === 'to' ? { ...item, name: 'A <b> & "c"' } : item));
  const model = layoutFamily(members);
  const drawing = drawTree({
    groups: model.groups,
    links: model.links,
    lanes: model.generationLanes,
    hidden: new Set(),
    members,
    title: 'Gia phả',
    subtitle: '',
  });
  assert.ok(!drawing.svg.includes('<b>'));
  assert.ok(!/NaN|undefined|Infinity/.test(drawing.svg));
  const scale = imageScale(40_000, 2_000);
  assert.ok(40_000 * scale <= 16_000);
});
