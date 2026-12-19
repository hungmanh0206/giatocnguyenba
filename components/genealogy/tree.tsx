'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  BaseEdge,
  Background,
  getViewportForBounds,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Button } from '@/components/ui/button';
import {
  branchName,
  memberBranchName,
  memberName,
  memberYearRange,
  searchMembers,
  type Member,
} from '@/lib/family';
import {
  collapsedDescendantGroups,
  layoutFamily,
  type Household,
} from '@/lib/tree-layout';
import { lookupKinship } from '@/lib/genealogy/kinship-lookup';
import {
  collapseAtGeneration,
  FULL_TREE,
  isFullTree,
  scopeMembers,
  type TreeScope,
} from '@/lib/tree-view';
import { Avatar } from './home';
import { HeritageIcon } from './heritage-icon';
import { MembersPage, QuickView } from './members';
import { Choice, branchOptions, generationOptions, SearchBox } from './common';
import { KinshipPage } from './kinship';
import { StatsPage } from './stats';
import { TreeOptions } from './tree-options';
import { useFamily } from './provider';

type FamilyUnitData = {
  group: Household;
  selected: string | null;
  highlighted: string[];
  dimmed: string[];
  members: Member[];
  collapsed: boolean;
  hasChildren: boolean;
  select: (person: Member) => void;
  collapse: (id: string) => void;
};

type FamilyUnitNode = Node<FamilyUnitData, 'family-unit' | 'root-family'>;
type GenerationBandNode = Node<{ generation: number }, 'generation-band'>;

type FamilyBranchEdgeData = {
  children: Array<{
    targetX: number;
    maternal: boolean;
    sourceContext: boolean;
  }>;
  sourceContext?: boolean;
};
type FamilyBranchEdgeType = Edge<FamilyBranchEdgeData, 'family-branch'>;

/** Low enough for the whole genealogy to fit on one screen. */
const MIN_ZOOM = 0.05;
const FAMILY_CONNECTOR_COLOR = '#74502f';

function FamilyBranchEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
  ...edge
}: EdgeProps<FamilyBranchEdgeType>) {
  const children = data?.children.length
    ? data.children
    : [{ targetX, maternal: false, sourceContext: false }];
  const busY =
    sourceY +
    Math.max(
      data?.sourceContext ? 46 : 32,
      Math.min(data?.sourceContext ? 66 : 58, (targetY - sourceY) * 0.38),
    );
  const left = Math.min(...children.map((child) => child.targetX));
  const right = Math.max(...children.map((child) => child.targetX));
  const trunkPath = `M ${sourceX},${sourceY} L ${sourceX},${busY} L ${left},${busY} L ${right},${busY}`;

  return (
    <>
      <BaseEdge
        {...edge}
        id={`${edge.id}-trunk`}
        path={trunkPath}
        style={{
          ...edge.style,
          stroke: FAMILY_CONNECTOR_COLOR,
          strokeDasharray: data?.sourceContext ? '5 5' : undefined,
        }}
      />
      {children.map((child, index) => (
        <BaseEdge
          {...edge}
          id={`${edge.id}-child-${index}`}
          key={index}
          path={`M ${child.targetX},${busY} L ${child.targetX},${targetY}`}
          style={{
            ...edge.style,
            stroke: FAMILY_CONNECTOR_COLOR,
            strokeDasharray:
              child.maternal || child.sourceContext ? '5 5' : undefined,
          }}
        />
      ))}
    </>
  );
}

function PersonArea({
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

function FamilyUnitNodeCard({ data }: Pick<NodeProps<FamilyUnitNode>, 'data'>) {
  const { group } = data;
  const terminal = group.kind === 'terminal';
  const root = group.root;
  const branchLabel =
    !root &&
    (group.lineageType === 'maternal-terminal'
      ? 'Nhánh ngoại'
      : group.clanMember.gender === 'male' && group.clanMember.isClanMember
        ? memberBranchName(group.clanMember, data.members)
        : undefined);
  const memberRole =
    (root ? 'Thủy tổ' : group.wifeRoles[group.clanMember.id]) ||
    (terminal ? 'Con trực tiếp' : undefined);

  return (
    <article
      className={`family-unit ${root ? 'root-family-unit' : ''} ${terminal ? 'terminal-family-unit' : ''} ${group.lineageType === 'maternal-terminal' ? 'maternal-family-unit' : ''}`}
      style={{ width: group.width, minHeight: group.height }}
    >
      {!root && <Handle type="target" position={Position.Top} id="family-in" />}
      <div className="family-unit-heading">
        <span className="family-generation-label">
          {root
            ? 'KHỞI NGUỒN DÒNG HỌ'
            : `ĐỜI THỨ ${group.generation}`}
        </span>
        {branchLabel && <small className="family-branch-label">{branchLabel}</small>}
      </div>
      {group.parentageLabel && (
        <span className="family-parentage-label">{group.parentageLabel}</span>
      )}
      <PersonArea
        person={group.clanMember}
        role={memberRole}
        selected={data.selected === group.clanMember.id}
        highlighted={data.highlighted.includes(group.clanMember.id)}
        dimmed={data.dimmed.includes(group.clanMember.id)}
        onSelect={data.select}
      />
      {group.spouses.length > 0 && (
        <div className="family-spouse-list">
          {group.spouses.map((spouse, index) => (
            <div className="family-spouse-entry" key={spouse.id}>
              {index === 0 && <span className="family-unit-divider" />}
              <PersonArea
                person={spouse}
                role={
                  (root && spouse.gender === 'female' ? 'Phu nhân' : group.wifeRoles[spouse.id]) ||
                  (spouse.gender === 'female' ? 'Vợ · phối ngẫu' : 'Chồng · phối ngẫu')
                }
                selected={data.selected === spouse.id}
                highlighted={data.highlighted.includes(spouse.id)}
                dimmed={data.dimmed.includes(spouse.id)}
                onSelect={data.select}
              />
            </div>
          ))}
        </div>
      )}
      {data.hasChildren && (
        <>
          <Handle type="source" position={Position.Bottom} id="family-out" />
          <Button
            variant="outline"
            className="collapse-node nodrag nopan"
            title={data.collapsed ? 'Mở hậu duệ' : 'Thu gọn hậu duệ'}
            aria-label={data.collapsed ? 'Mở hậu duệ' : 'Thu gọn hậu duệ'}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              data.collapse(group.id);
            }}
          >
            <img
              className="collapse-node-icon"
              src={
                data.collapsed
                  ? '/app-icons/tree-expand.png'
                  : '/app-icons/tree-collapse.png'
              }
              alt=""
            />
          </Button>
        </>
      )}
    </article>
  );
}

function RootFamilyNode({ data }: NodeProps<FamilyUnitNode>) {
  return <FamilyUnitNodeCard data={data} />;
}

function GenerationBand({ data }: NodeProps<GenerationBandNode>) {
  return <div className="generation-band">ĐỜI THỨ {data.generation}</div>;
}

const nodeTypes = {
  'family-unit': FamilyUnitNodeCard,
  'root-family': RootFamilyNode,
  'generation-band': GenerationBand,
};

const edgeTypes = {
  'family-branch': FamilyBranchEdge,
};

const treeTabs = [
  { id: 'tree', href: '/family-tree', icon: 'tree', label: 'Cây gia phả' },
  { id: 'members', href: '/family-tree?tab=members', icon: 'profile', label: 'Thành viên' },
  { id: 'kinship', href: '/family-tree?tab=kinship', icon: 'branch', label: 'Danh xưng' },
  { id: 'stats', href: '/family-tree?tab=stats', icon: 'analytics', label: 'Thống kê' },
] as const;

export function TreePage() {
  const params = useSearchParams();
  const activeTab = treeTabs.find((tab) => tab.id === params.get('tab'))?.id || 'tree';

  return (
    <main id="main" className="family-tree-page">
      <div className="family-tree-tabs-band">
        <div className="container">
          <nav className="family-tree-tabs genealogy-tabs" role="tablist" aria-label="Xem gia phả">
            {treeTabs.map((tab) => (
              <Link
                className={activeTab === tab.id ? 'is-active' : ''}
                href={tab.href}
                key={tab.id}
                role="tab"
                aria-selected={activeTab === tab.id}
              >
                <HeritageIcon name={tab.icon} size={18} />
                {tab.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
      {activeTab === 'members' && <MembersPage embedded />}
      {activeTab === 'kinship' && <KinshipPage />}
      {activeTab === 'stats' && <StatsPage />}
      {activeTab === 'tree' && (
        <ReactFlowProvider>
          <TreeCanvas />
        </ReactFlowProvider>
      )}
    </main>
  );
}

type TreeFocus = {
  /** null frames the whole visible tree. */
  ids: string[] | null;
  minZoom: number;
  maxZoom: number;
  duration: number;
};

function TreeCanvas() {
  const { members } = useFamily();
  const params = useSearchParams();
  const router = useRouter();
  const selectedPersonParam = params.get('person');
  const [query, setQuery] = useState('');
  const [branch, setBranch] = useState('all');
  const [generation, setGeneration] = useState(params.get('generation') || 'all');
  const [scope, setScope] = useState<TreeScope>(FULL_TREE);
  const [depth, setDepth] = useState('all');
  const [focus, setFocus] = useState<TreeFocus | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Member | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const dismissedPersonId = useRef<string | null>(null);
  const handledPersonId = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const initialTreeLayout = useRef(false);
  const flow = useReactFlow();
  const scopedMembers = useMemo(() => scopeMembers(members, scope), [members, scope]);
  const model = useMemo(
    () => layoutFamily(scopedMembers, collapsed),
    [collapsed, scopedMembers],
  );
  const treeMembers = useMemo(
    () => scopedMembers.filter((member) => model.visibleMemberIds.has(member.id)),
    [model.visibleMemberIds, scopedMembers],
  );
  // Two people whose connection is shown: /family-tree?from=…&to=…
  const fromId = params.get('from');
  const toId = params.get('to');
  const connection = useMemo(() => {
    const result = fromId && toId ? lookupKinship(fromId, toId, members) : undefined;
    return result?.chain.length ? result.chain : null;
  }, [fromId, members, toId]);
  const connectionIds = useMemo(
    () => connection && new Set(connection.map((item) => item.personId)),
    [connection],
  );
  const searchMatchIds = useMemo(
    () => new Set(searchMembers(treeMembers, query).map((member) => member.id)),
    [query, treeMembers],
  );
  const hasActiveEmphasis =
    !!connectionIds || !!query.trim() || branch !== 'all' || generation !== 'all';
  const highlightedMemberIds = useMemo(
    () =>
      new Set(
        treeMembers
          .filter(
            (member) =>
              (!connectionIds || connectionIds.has(member.id)) &&
              (!query.trim() || searchMatchIds.has(member.id)) &&
              (branch === 'all' || member.branch === Number(branch)) &&
              (generation === 'all' || member.generation === Number(generation)),
          )
          .map((member) => member.id),
      ),
    [branch, connectionIds, generation, query, searchMatchIds, treeMembers],
  );
  const maxGeneration = Math.max(
    1,
    ...members.map((member) => member.generation),
  );
  const hidden = useMemo(
    () => collapsedDescendantGroups(model.links, collapsed),
    [collapsed, model.links],
  );

  // Collapsing or filtering moves every household, so the view is framed only
  // after the new layout is in place.
  useEffect(() => {
    if (!ready || !focus) return;
    const frame = requestAnimationFrame(() => {
      const ids = focus.ids && new Set(focus.ids);
      const groups = model.groups.filter(
        (group) =>
          !hidden.has(group.id) && (!ids || group.people.some((person) => ids.has(person.id))),
      );
      const area = canvas.current;
      setFocus(null);
      if (!groups.length || !area) return;
      const x = Math.min(...groups.map((group) => group.x));
      const y = Math.min(...groups.map((group) => group.y));
      const bounds = {
        x,
        y,
        width: Math.max(...groups.map((group) => group.x + group.width)) - x,
        height: Math.max(...groups.map((group) => group.y + group.height)) - y,
      };
      void flow.setViewport(
        getViewportForBounds(
          bounds,
          area.clientWidth,
          area.clientHeight,
          focus.minZoom,
          focus.maxZoom,
          0.12,
        ),
        { duration: focus.duration },
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [flow, focus, hidden, model, ready]);

  const showWholeTree = useCallback((minZoom = MIN_ZOOM, duration = 400) => {
    const compact = window.matchMedia('(max-width: 720px)').matches;
    setFocus({ ids: null, minZoom, maxZoom: compact ? 0.78 : 0.92, duration });
  }, []);

  const changeScope = useCallback(
    (next: TreeScope) => {
      setScope(next);
      setSelected(null);
      showWholeTree();
    },
    [showWholeTree],
  );

  function changeDepth(value: string) {
    setDepth(value);
    setCollapsed(
      value === 'all'
        ? new Set()
        : collapseAtGeneration(model.groups, model.links, Number(value)),
    );
    showWholeTree();
  }

  const focusPerson = useCallback(
    (person: Member, showQuickView = true) => {
      setCollapsed(new Set());
      setDepth('all');
      if (!model.visibleMemberIds.has(person.id)) setScope(FULL_TREE);
      setSelected(showQuickView ? person : null);
      setQuery('');
      setFocus({ ids: [person.id], minZoom: MIN_ZOOM, maxZoom: 0.98, duration: 450 });
    },
    [model.visibleMemberIds],
  );

  const selectPerson = useCallback(
    (person: Member) => {
      if (window.matchMedia('(max-width: 767px)').matches) {
        router.push(`/members/${person.id}`);
        return;
      }
      focusPerson(person);
    },
    [focusPerson, router],
  );

  useEffect(() => {
    if (!ready) return;
    const id = selectedPersonParam;
    if (!id) {
      dismissedPersonId.current = null;
      handledPersonId.current = null;
      return;
    }
    if (
      dismissedPersonId.current === id ||
      handledPersonId.current === id
    ) {
      return;
    }
    const person = members.find((member) => member.id === id);
    if (!person) return;
    const frame = requestAnimationFrame(() => {
      if (
        dismissedPersonId.current === id ||
        handledPersonId.current === id
      ) {
        return;
      }

      handledPersonId.current = id;
      focusPerson(person, false);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusPerson, members, ready, selectedPersonParam]);

  const closeQuickView = useCallback(() => {
    const id = selectedPersonParam;
    if (id) {
      dismissedPersonId.current = id;
      handledPersonId.current = id;
    }
    setSelected(null);
    if (!id) return;

    const next = new URLSearchParams(params.toString());
    next.delete('person');
    const search = next.toString();
    router.replace(search ? `/family-tree?${search}` : '/family-tree', {
      scroll: false,
    });
  }, [params, router, selectedPersonParam]);

  useEffect(() => {
    if (!ready || initialTreeLayout.current) return;
    initialTreeLayout.current = true;
    if (selectedPersonParam || connectionIds) return;
    // Opens at a readable size; "Vừa màn hình" shows everything.
    showWholeTree(0.2, 0);
  }, [connectionIds, ready, selectedPersonParam, showWholeTree]);

  useEffect(() => {
    if (!ready || !connectionIds) return;
    setScope(FULL_TREE);
    setCollapsed(new Set());
    setDepth('all');
    setFocus({ ids: [...connectionIds], minZoom: MIN_ZOOM, maxZoom: 0.98, duration: 450 });
  }, [connectionIds, ready]);

  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', changed);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      if (document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
    };
  }, []);

  const familyNodes: FamilyUnitNode[] = model.groups.map((group) => ({
    id: group.id,
    type: group.root ? 'root-family' : 'family-unit',
    position: { x: group.x, y: group.y },
    hidden: hidden.has(group.id),
    draggable: false,
    data: {
      group,
      selected: selected?.id || null,
      members,
      highlighted: hasActiveEmphasis
        ? group.people
            .filter((person) => highlightedMemberIds.has(person.id))
            .map((person) => person.id)
        : [],
      dimmed: hasActiveEmphasis
        ? group.people
            .filter((person) => !highlightedMemberIds.has(person.id))
            .map((person) => person.id)
        : [],
      collapsed: collapsed.has(group.id),
      hasChildren: model.links.some((link) => link.source === group.id),
      select: selectPerson,
      collapse: (id) =>
        setCollapsed((current) => {
          const next = new Set(current);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        }),
    },
  }));
  const leftEdge = Math.min(...model.groups.map((group) => group.x), 0);
  const generationNodes: GenerationBandNode[] = model.generationLanes.map(
    (lane) => ({
      id: `generation-${lane.generation}`,
      type: 'generation-band',
      position: { x: leftEdge - 178, y: lane.y + 12 },
      draggable: false,
      selectable: false,
      hidden: model.groups
        .filter((group) => group.generation === lane.generation)
        .every((group) => hidden.has(group.id)),
      data: { generation: lane.generation },
    }),
  );
  const edges: FamilyBranchEdgeType[] = [];
  const linksBySource = new Map<string, typeof model.links>();
  for (const link of model.links) {
    const links = linksBySource.get(link.source) || [];
    links.push(link);
    linksBySource.set(link.source, links);
  }
  for (const [source, links] of linksBySource) {
    for (const sourceContext of [false, true]) {
      const targets = links
        .filter((link) => (link.branchType === 'source-context') === sourceContext)
        .map((link) => ({ link, group: model.groups.find((group) => group.id === link.target) }))
        .filter(
          (entry): entry is { link: (typeof links)[number]; group: Household } =>
            !!entry.group,
        );
      if (!targets.length) continue;

      edges.push({
        id: `${source}-family-bus-${sourceContext ? 'context' : 'direct'}`,
        source,
        target: targets[0].group.id,
        sourceHandle: 'family-out',
        targetHandle: 'family-in',
        type: 'family-branch',
        hidden:
          hidden.has(source) ||
          targets.every(({ group }) => hidden.has(group.id)),
        data: {
          sourceContext,
          children: targets.map(({ link, group }) => ({
            targetX: group.x + group.width / 2,
            maternal: link.branchType === 'maternal-terminal',
            sourceContext: link.branchType === 'source-context',
          })),
        },
        style: { stroke: FAMILY_CONNECTOR_COLOR, strokeWidth: 1.35 },
      });
    }
  }
  const scopeRoot = scope.rootId && members.find((member) => member.id === scope.rootId);
  const shownCount = model.groups
    .filter((group) => !hidden.has(group.id))
    .reduce((total, group) => total + group.people.length, 0);
  const found = treeMembers.filter((member) => searchMatchIds.has(member.id)).slice(0, 6);

  function reset() {
    setCollapsed(new Set());
    setBranch('all');
    setGeneration('all');
    setQuery('');
    setSelected(null);
    setScope(FULL_TREE);
    setDepth('all');
    if (params.size) router.replace('/family-tree', { scroll: false });
    showWholeTree();
  }

  return (
    <section
      className={`tree-page ${full ? 'is-fullscreen' : ''}`}
      ref={container}
    >
      <div className="tree-toolbar-band">
        <div className="tree-toolbar">
          <div className="tree-title">
            <HeritageIcon name="tree" size={22} />
            <div>
              <h1>Cây gia phả</h1>
              <small>
                {scopeRoot ? `Nhánh ${memberName(scopeRoot)}` : 'Họ Nguyễn Bá'} ·{' '}
                {isFullTree(scope) && !collapsed.size
                  ? `${treeMembers.length} người được ghi nhận`
                  : `đang hiện ${shownCount}/${members.length} người`}
              </small>
            </div>
          </div>
          <div className="tree-toolbar-actions">
            <div className="tree-search">
              <SearchBox
                query={query}
                setQuery={setQuery}
                ariaLabel="Tìm trong gia phả"
              />
              {query && (
                <div className="search-results">
                  {found.length ? (
                    found.map((person) => (
                      <button
                        className="relative-button"
                        onClick={() => selectPerson(person)}
                        key={person.id}
                      >
                        <Avatar person={person} />
                        <span>
                          <strong>{memberName(person)}</strong>
                          <small>
                            Đời {person.generation} · {memberBranchName(person, members)}
                          </small>
                        </span>
                      </button>
                    ))
                  ) : (
                    <p>Không tìm thấy thành viên.</p>
                  )}
                </div>
              )}
            </div>
            <Choice
              label="Lọc chi"
              value={branch}
              onChange={setBranch}
              options={branchOptions}
            />
            <Choice
              label="Lọc đời"
              value={generation}
              onChange={setGeneration}
              options={generationOptions.filter(
                (option) =>
                  option.value === 'all' || Number(option.value) <= maxGeneration,
              )}
            />
            <TreeOptions
              members={members}
              scope={scope}
              onScopeChange={changeScope}
              depth={depth}
              onDepthChange={changeDepth}
              maxGeneration={maxGeneration}
              drawing={() => ({
                groups: model.groups,
                links: model.links,
                lanes: model.generationLanes,
                hidden,
                members,
                title: scopeRoot ? `Nhánh ${memberName(scopeRoot)}` : 'Gia phả họ Nguyễn Bá',
                subtitle: `${shownCount} người · Lập ngày ${new Date().toLocaleDateString('vi-VN')}`,
              })}
            />
          </div>
        </div>
      </div>
      <div
        className="tree-canvas"
        ref={canvas}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === '+' || event.key === '=') void flow.zoomIn({ duration: 200 });
          else if (event.key === '-') void flow.zoomOut({ duration: 200 });
          else if (event.key === '0') showWholeTree();
        }}
      >
        <div className="tree-legend" aria-label="Cách đọc cây gia phả">
          <strong>Cách đọc cây</strong>
          <div>
            <span>
              <i className="tree-legend-line" /> Thành viên dòng họ ở trên
            </span>
            <span>
              <i className="tree-legend-line is-dashed" /> Nhánh ngoại hoặc vợ hai theo gia phả
            </span>
          </div>
        </div>
        <ReactFlow
          nodes={[...familyNodes, ...generationNodes]}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesConnectable={false}
          nodesDraggable={false}
          elementsSelectable={false}
          minZoom={MIN_ZOOM}
          maxZoom={1.8}
          onInit={(instance) => {
            setReady(true);
          }}
          onMove={(_, viewport) => setZoom(viewport.zoom)}
        >
          <Background color="#d8d1c3" gap={28} size={1} />
        </ReactFlow>
        <div className="tree-controls">
          <Button
            variant="ghost"
            className="icon-button"
            onClick={() => flow.zoomOut({ duration: 200 })}
            title="Thu nhỏ"
            aria-label="Thu nhỏ"
          >
            <HeritageIcon name="zoom-out" size={19} />
          </Button>
          <output>{Math.round(zoom * 100)}%</output>
          <Button
            variant="ghost"
            className="icon-button"
            onClick={() => flow.zoomIn({ duration: 200 })}
            title="Phóng to"
            aria-label="Phóng to"
          >
            <HeritageIcon name="zoom-in" size={19} />
          </Button>
          <span />
          <Button
            variant="ghost"
            className="icon-button"
            onClick={() => showWholeTree()}
            title="Vừa màn hình"
            aria-label="Vừa màn hình"
          >
            <HeritageIcon name="fit-view" size={19} />
          </Button>
          <span />
          <Button
            variant="ghost"
            className="icon-button"
            onClick={async () => {
              try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else await document.documentElement.requestFullscreen();
              } catch {
                setFull(false);
              }
            }}
            title="Toàn màn hình"
            aria-label="Toàn màn hình"
          >
            <img
              className="tree-fullscreen-icon"
              src="/app-icons/tree-fullscreen.png"
              alt=""
            />
          </Button>
          <Button
            variant="ghost"
            className="icon-button"
            onClick={reset}
            title="Đặt lại chế độ xem"
            aria-label="Đặt lại chế độ xem"
          >
            <HeritageIcon name="reset" size={19} />
          </Button>
        </div>
        {connection && (
          <div className="active-filter tree-connection">
            <span>
              Đường liên hệ giữa <b>{connection[0].name}</b> và{' '}
              <b>{connection[connection.length - 1].name}</b>{' '}
              <Link href={`/family-tree?tab=kinship&a=${fromId}&b=${toId}`}>Xem danh xưng</Link>
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Bỏ làm nổi bật đường liên hệ"
              onClick={() => router.replace('/family-tree', { scroll: false })}
            >
              <HeritageIcon name="close" size={18} />
            </Button>
          </div>
        )}
        {!connection && (branch !== 'all' || generation !== 'all') && (
          <div className="active-filter">
            Đang làm nổi bật{' '}
            {branch !== 'all' ? branchName(Number(branch)) : ''}{' '}
            {generation !== 'all' ? `· Đời ${generation}` : ''}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Xóa bộ lọc"
              onClick={() => {
                setBranch('all');
                setGeneration('all');
              }}
            >
              <HeritageIcon name="close" size={18} />
            </Button>
          </div>
        )}
      </div>
      <QuickView
        person={selected}
        onClose={closeQuickView}
        onSelect={selectPerson}
        onShowBranch={(person) => changeScope({ ...scope, rootId: person.id })}
      />
    </section>
  );
}
