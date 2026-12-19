import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupKinship } from '../lib/genealogy/kinship-lookup.ts';
import { getRelationship } from '../lib/genealogy/relationship-engine.ts';
import { seedMembers } from '../lib/family.ts';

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

// ong + ba -> bac (1), cha (2), co (3); grandchildren and spouses around them.
const family = [
  person('ong', 'male', [], { spouses: ['ba'] }),
  person('ba', 'female', [], { spouses: ['ong'] }),
  person('bac', 'male', ['ong', 'ba'], { siblingOrder: 1, spouses: ['bac-gai'] }),
  person('bac-gai', 'female', [], { spouses: ['bac'] }),
  person('cha', 'male', ['ong', 'ba'], { siblingOrder: 2, spouses: ['me'] }),
  person('me', 'female', ['ong-ngoai'], { spouses: ['cha'], siblingOrder: 2 }),
  person('co', 'female', ['ong', 'ba'], { siblingOrder: 3, spouses: ['duong'] }),
  person('duong', 'male', [], { spouses: ['co'] }),
  person('ong-ngoai', 'male'),
  person('cau', 'male', ['ong-ngoai'], { siblingOrder: 3, spouses: ['mo'] }),
  person('mo', 'female', [], { spouses: ['cau'] }),
  person('con-bac', 'female', ['bac', 'bac-gai'], { born: 2000 }),
  person('toi', 'male', ['cha', 'me'], { born: 1990, spouses: ['vo'] }),
  person('vo', 'female', ['nhac-phu'], { spouses: ['toi'] }),
  person('nhac-phu', 'male'),
  person('con-toi', 'male', ['toi', 'vo']),
];
const calls = (a, b, members = family) => lookupKinship(a, b, members)?.aCallsB;

test('kinship lookup covers the direct line and both sides of the family', () => {
  assert.equal(calls('toi', 'cha'), 'cha');
  assert.equal(calls('toi', 'ong'), 'ông nội');
  assert.equal(calls('toi', 'ong-ngoai'), 'ông ngoại');
  assert.equal(calls('con-toi', 'ong'), 'cụ ông');
  assert.equal(calls('ong', 'con-toi'), 'chắt');
  assert.equal(calls('toi', 'bac'), 'bác');
  assert.equal(calls('toi', 'co'), 'cô');
  assert.equal(calls('toi', 'cau'), 'cậu');
  assert.equal(calls('con-toi', 'co'), 'bà cô');
  assert.equal(calls('con-toi', 'cau'), 'ông cậu');
});

test('kinship lookup covers relatives by marriage', () => {
  assert.equal(calls('toi', 'bac-gai'), 'bác gái');
  assert.equal(calls('toi', 'duong'), 'dượng');
  assert.equal(calls('toi', 'mo'), 'mợ');
  assert.equal(calls('vo', 'cha'), 'cha chồng');
  assert.equal(calls('cha', 'vo'), 'con dâu');
  assert.equal(calls('toi', 'nhac-phu'), 'cha vợ');
  assert.equal(calls('cha', 'nhac-phu'), 'ông thông gia');
  assert.equal(calls('me', 'bac-gai'), 'chị dâu');
  assert.equal(calls('bac-gai', 'me'), 'em dâu');
});

test('cousins rank by their parents, in the lookup and in the AI engine alike', () => {
  assert.equal(calls('toi', 'con-bac'), 'chị họ');
  assert.equal(calls('con-bac', 'toi'), 'em họ');
  assert.equal(getRelationship('con-bac', 'toi', family)?.kinshipTermAtoB, 'chị họ');
});

test('kinship lookup names the records to complete instead of guessing', () => {
  const unranked = family.map((item) => ({ ...item, siblingOrder: undefined }));
  const uncle = lookupKinship('toi', 'bac', unranked);
  assert.equal(uncle.aCallsB, 'bác/chú');
  assert.equal(uncle.uncertain, true);
  assert.deepEqual(uncle.incompleteIds.toSorted(), ['bac', 'cha']);

  const motherMissing = family.map((item) => item.id === 'bac' || item.id === 'cha' ? { ...item, parents: ['ong'] } : item);
  const mother = lookupKinship('cha', 'ba', motherMissing);
  assert.equal(mother.aCallsB, 'mẹ/mẹ kế');
  assert.deepEqual(mother.incompleteIds, ['cha']);
  assert.equal(lookupKinship('toi', 'ba', motherMissing).aCallsB, 'bà nội');
  assert.equal(lookupKinship('toi', 'ba', motherMissing).uncertain, true);
});

test('kinship lookup handles unrelated, missing, identical and circular records', () => {
  const members = [...family, person('la', 'male'), person('x', 'male', ['y']), person('y', 'male', ['x'])];
  assert.equal(lookupKinship('toi', 'la', members).category, 'none');
  assert.equal(lookupKinship('toi', 'toi', members).category, 'self');
  assert.equal(lookupKinship('toi', 'khong-co', members), undefined);
  assert.ok(lookupKinship('x', 'y', members));
});

test('every pair of the real genealogy reads the same from both sides', () => {
  const linked = new Set(seedMembers.flatMap((item) => [...item.parents, ...item.spouses].map((id) => `${item.id}|${id}`)));
  let named = 0;
  let total = 0;
  for (let i = 0; i < seedMembers.length; i += 1) {
    for (let j = i + 1; j < seedMembers.length; j += 1) {
      const [a, b] = [seedMembers[i].id, seedMembers[j].id];
      const forward = lookupKinship(a, b, seedMembers);
      const backward = lookupKinship(b, a, seedMembers);
      total += 1;
      if (forward.aCallsB) named += 1;
      assert.equal(forward.aCallsB, backward.bCallsA);
      assert.equal(forward.bCallsA, backward.aCallsB);
      assert.equal(forward.generationGap, -backward.generationGap || 0);
      const ids = forward.chain.map((item) => item.personId);
      for (let k = 1; k < ids.length; k += 1) {
        assert.ok(linked.has(`${ids[k - 1]}|${ids[k]}`) || linked.has(`${ids[k]}|${ids[k - 1]}`), `${a} ${b}`);
      }
    }
  }
  assert.ok(named / total > 0.8);
});
