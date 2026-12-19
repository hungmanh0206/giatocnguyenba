'use client';

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox';
import { memberBranchName, memberName, memberYearRange, searchMembers, type Member } from '@/lib/family';
import { Avatar } from './member-avatar';

/** Accents typed in full must match: "Tường" is not "Tưởng". */
function matches(person: Member, query: string) {
  if (!searchMembers([person], query).length) return false;
  const typed = query.trim().normalize('NFC').toLocaleLowerCase('vi');
  const hasAccents = /[\u0300-\u036fđ]/.test(typed.normalize('NFD'));
  return !hasAccents || typed.split(/\s+/).every((word) =>
    [person.name, person.displayName, person.tabooName, person.styleName].some((name) =>
      name?.normalize('NFC').toLocaleLowerCase('vi').includes(word),
    ),
  );
}

export function PersonPicker({
  id,
  label,
  members,
  value,
  onChange,
}: {
  id: string;
  label: string;
  members: Member[];
  value: Member | null;
  onChange: (person: Member | null) => void;
}) {
  return (
    <div className="person-picker">
      <label htmlFor={id}>{label}</label>
      <Combobox
        items={members}
        value={value}
        onValueChange={(person: Member | null) => onChange(person)}
        itemToStringLabel={(person: Member) => memberName(person)}
        isItemEqualToValue={(item: Member, selected: Member) => item.id === selected.id}
        filter={(person: Member, query: string) => matches(person, query)}
        autoHighlight
      >
        <ComboboxInput id={id} className="person-picker-input" placeholder="Nhập họ tên" showClear={!!value} />
        <ComboboxContent className="person-picker-popup">
          <ComboboxEmpty>Không tìm thấy thành viên.</ComboboxEmpty>
          <ComboboxList>
            {(person: Member) => (
              <ComboboxItem className="person-picker-item" key={person.id} value={person}>
                <Avatar person={person} />
                <span>
                  <strong>{memberName(person)}</strong>
                  <small>
                    Đời {person.generation} · {memberBranchName(person, members)} · {memberYearRange(person)}
                  </small>
                </span>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}
