'use client';

import { useEffect, useRef } from 'react';
import { memberBranchName, memberName, type Member } from '@/lib/family';
import type { MindmapNode } from '@/lib/mindmap';
import { PersonArea } from './person-area';

type RowState = {
  members: Member[];
  collapsed: Set<string>;
  onToggle: (id: string) => void;
  selected: string | null;
  /** null when no search or filter is active. */
  highlighted: Set<string> | null;
  onSelect: (person: Member) => void;
};

function Household({ node, state }: { node: MindmapNode; state: RowState }) {
  const { group, children } = node;
  const { members, collapsed, onToggle, selected, highlighted, onSelect } = state;
  const open = !collapsed.has(group.id);
  const label = group.root
    ? undefined
    : group.lineageType === 'maternal-terminal'
      ? 'Nhánh ngoại'
      : group.clanMember.gender === 'male' && group.clanMember.isClanMember
        ? memberBranchName(group.clanMember, members)
        : undefined;
  const area = (person: Member, role?: string) => (
    <PersonArea
      key={person.id}
      person={person}
      role={role}
      selected={selected === person.id}
      highlighted={!!highlighted?.has(person.id)}
      dimmed={!!highlighted && !highlighted.has(person.id)}
      onSelect={onSelect}
    />
  );

  return (
    <li>
      <div className="mindmap-row">
        {children.length > 0 && (
          <button
            type="button"
            className="mindmap-toggle"
            aria-expanded={open}
            aria-label={`${open ? 'Thu gọn' : 'Mở'} con cháu của ${memberName(group.clanMember)}`}
            onClick={() => onToggle(group.id)}
          >
            <img src={open ? '/app-icons/tree-collapse.png' : '/app-icons/tree-expand.png'} alt="" />
          </button>
        )}
        <article className={`mindmap-card ${group.root ? 'is-root' : ''}`}>
          <p className="mindmap-card-heading">
            <span>Đời thứ {group.generation}</span>
            {label && <span>{label}</span>}
            {group.parentageLabel && <span>{group.parentageLabel}</span>}
          </p>
          <div className="mindmap-people">
            {area(group.clanMember, group.root ? 'Thủy tổ' : group.wifeRoles[group.clanMember.id])}
            {group.spouses.map((spouse) =>
              area(
                spouse,
                group.wifeRoles[spouse.id] || (spouse.gender === 'female' ? 'Vợ' : 'Chồng'),
              ),
            )}
          </div>
        </article>
        {!open && (
          <button type="button" className="mindmap-more" onClick={() => onToggle(group.id)}>
            +{node.descendants} người
          </button>
        )}
      </div>
      {open && children.length > 0 && (
        <ul>
          {children.map((child) => (
            <Household key={child.group.id} node={child} state={state} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function Mindmap({
  nodes,
  target,
  onTargetShown,
  ...state
}: RowState & {
  nodes: MindmapNode[];
  /** A person to bring into view once their row is rendered. */
  target: string | null;
  onTargetShown: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!target) return;
    const row = scroller.current?.querySelector(`[data-person="${CSS.escape(target)}"]`);
    if (!row) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    onTargetShown();
  }, [nodes, onTargetShown, state.collapsed, target]);

  return (
    <div className="mindmap" ref={scroller}>
      <ul className="mindmap-tree" aria-label="Gia phả dạng mindmap">
        {nodes.map((node) => (
          <Household key={node.group.id} node={node} state={state} />
        ))}
      </ul>
    </div>
  );
}
