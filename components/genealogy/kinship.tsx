'use client';

import { Fragment, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { memberName, type Member } from '@/lib/family';
import { lookupKinship, type KinshipLookup } from '@/lib/genealogy/kinship-lookup';
import { Avatar } from './member-avatar';
import { HeritageIcon } from './heritage-icon';
import { PersonPicker } from './person-picker';
import { useFamily } from './provider';

const TERM_GUIDE = [
  ['Cha, mẹ', 'Trên 1 đời, trực hệ', 'Bố, ba, tía, thầy; má, u, bầm, mạ'],
  ['Ông, bà', 'Trên 2 đời', 'Ông bà nội bên cha, ông bà ngoại bên mẹ'],
  ['Cụ, kỵ', 'Trên 3 và 4 đời', 'Miền Nam gọi cụ là “cố”'],
  ['Cháu, chắt, chút', 'Dưới 2, 3 và 4 đời', 'Có nơi gọi đời thứ tư là “chít”'],
  ['Bác', 'Anh, chị của cha hoặc mẹ', 'Miền Trung và Nam thường gọi anh chị của mẹ là cậu, dì'],
  ['Chú, cô', 'Em của cha', 'Miền Trung gọi cô là “o”'],
  ['Cậu, dì', 'Em của mẹ', ''],
  ['Thím, mợ, dượng', 'Vợ của chú, vợ của cậu, chồng của cô hoặc dì', 'Miền Trung gọi thím là “mự”'],
  ['Anh, chị, em họ', 'Cùng đời, khác nhánh', 'Xếp theo vai của cha mẹ, không theo tuổi'],
  ['Thông gia', 'Cha mẹ hai bên vợ chồng', 'Miền Nam gọi là “sui gia”'],
] as const;

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase('vi') + text.slice(1);

function setPair(a: string | null, b: string | null) {
  const params = new URLSearchParams({ tab: 'kinship' });
  if (a) params.set('a', a);
  if (b) params.set('b', b);
  window.history.replaceState(null, '', `/family-tree?${params}`);
}

function TermCard({ caller, called, term }: { caller: Member; called: Member; term: string | null }) {
  return (
    <div className="kinship-term">
      <p>
        <b>{memberName(caller)}</b> gọi <b>{memberName(called)}</b> là
      </p>
      <strong>{term ? capitalize(term) : 'Không có danh xưng cố định'}</strong>
    </div>
  );
}

function Result({ a, b, result }: { a: Member; b: Member; result: KinshipLookup }) {
  const { members } = useFamily();
  if (result.category === 'self' || result.category === 'none') {
    return <p className="kinship-message">{result.summary}</p>;
  }
  const incomplete = result.incompleteIds
    .map((id) => members.find((person) => person.id === id))
    .filter((person): person is Member => !!person);

  return (
    <section className="kinship-result" aria-live="polite" aria-label="Kết quả tra cứu">
      <div className="kinship-terms">
        <TermCard caller={a} called={b} term={result.aCallsB} />
        <TermCard caller={b} called={a} term={result.bCallsA} />
      </div>
      <p className="kinship-summary">{result.summary}</p>
      {result.uncertain && (
        <div className="kinship-uncertain">
          <strong>Chưa chắc chắn</strong>
          {result.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          <p>
            Xem hồ sơ:{' '}
            {incomplete.map((person, index) => (
              <Fragment key={person.id}>
                {index > 0 && ', '}
                <Link href={`/members/${person.id}`}>{memberName(person)}</Link>
              </Fragment>
            ))}
          </p>
        </div>
      )}
      <div className="kinship-path-heading">
        <h2>Đường liên hệ</h2>
        <Button
          className="action-button"
          variant="outline"
          nativeButton={false}
          render={<Link href={`/family-tree?from=${a.id}&to=${b.id}`} />}
        >
          <HeritageIcon name="tree" size={17} />
          Xem trên cây
        </Button>
      </div>
      <ol className="kinship-path">
        {result.chain.map((item) => {
          const person = members.find((member) => member.id === item.personId);
          if (!person) return null;
          return (
            <li key={item.personId} className={item.personId === result.commonAncestorId ? 'is-ancestor' : undefined}>
              {item.relation && <span className="kinship-path-relation">{item.relation}</span>}
              <Link href={`/members/${person.id}`}>
                <Avatar person={person} />
                <span>
                  <strong>{item.name}</strong>
                  <small>
                    Đời {person.generation}
                    {item.personId === result.commonAncestorId && ' · Tổ tiên chung'}
                  </small>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function KinshipPage() {
  const { members } = useFamily();
  const params = useSearchParams();
  const a = members.find((person) => person.id === params.get('a')) || null;
  const b = members.find((person) => person.id === params.get('b')) || null;
  const result = useMemo(() => (a && b ? lookupKinship(a.id, b.id, members) : undefined), [a, b, members]);

  return (
    <section className="members-tab">
      <div className="container page-space">
        <div className="page-heading">
          <div>
            <div className="eyebrow">GỌI SAO CHO ĐÚNG VAI</div>
            <h1>Tra cứu danh xưng</h1>
            <p>Chọn hai người để biết họ gọi nhau là gì và liên hệ qua ai.</p>
          </div>
        </div>
        <div className="kinship-pickers">
          <PersonPicker id="kinship-a" label="Người thứ nhất" members={members} value={a} onChange={(person) => setPair(person?.id || null, b?.id || null)} />
          <Button
            className="kinship-swap"
            variant="outline"
            disabled={!a && !b}
            onClick={() => setPair(b?.id || null, a?.id || null)}
          >
            Đổi chỗ
          </Button>
          <PersonPicker id="kinship-b" label="Người thứ hai" members={members} value={b} onChange={(person) => setPair(a?.id || null, person?.id || null)} />
        </div>
        {a && b && result ? (
          <Result a={a} b={b} result={result} />
        ) : (
          <p className="kinship-message">
            {a || b ? 'Chọn thêm một người nữa.' : 'Kết quả sẽ hiện ở đây sau khi chọn đủ hai người.'}
          </p>
        )}
        <details className="kinship-guide">
          <summary>Bảng danh xưng và cách gọi theo vùng</summary>
          <p>
            Trang này dùng cách gọi miền Bắc. Anh chị em họ xếp theo vai của cha mẹ: con của bác là anh, chị, dù ít tuổi hơn.
          </p>
          <div className="stats-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Danh xưng</th>
                  <th scope="col">Chỉ ai</th>
                  <th scope="col">Cách gọi khác</th>
                </tr>
              </thead>
              <tbody>
                {TERM_GUIDE.map(([term, meaning, other]) => (
                  <tr key={term}>
                    <th scope="row">{term}</th>
                    <td>{meaning}</td>
                    <td>{other}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </section>
  );
}
