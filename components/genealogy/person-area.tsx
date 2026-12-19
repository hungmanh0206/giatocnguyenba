'use client';

import { memberName, memberYearRange, type Member } from '@/lib/family';
import { Avatar } from './home';

export function PersonArea({
  person,
  role,
  selected,
  highlighted,
  dimmed,
  onSelect,
}: {
  person: Member;
  role?: string;
  selected: boolean;
  highlighted: boolean;
  dimmed: boolean;
  onSelect: (person: Member) => void;
}) {
  return (
    <button
      data-person={person.id}
      className={`family-member-area nodrag nopan ${selected ? 'is-selected' : ''} ${highlighted ? 'is-highlighted' : ''} ${dimmed ? 'is-dimmed' : ''}`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(person);
      }}
      aria-label={`${memberName(person)}${role ? `, ${role}` : ''}, đời ${person.generation}`}
    >
      <Avatar person={person} />
      <span className="family-member-copy">
        {role && <span className="family-member-role">{role}</span>}
        <strong>{memberName(person)}</strong>
        <span className="family-member-years">
          {memberYearRange(person)}
        </span>
      </span>
    </button>
  );
}
