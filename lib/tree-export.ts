import { memberBranchName, memberName, memberYearRange, type Member } from './family.ts';
import type { FamilyLink, GenerationLane, Household } from './tree-layout.ts';

const PADDING = 60;
const TITLE_HEIGHT = 110;
const LANE_WIDTH = 120;
const LINE = '#74502f';

export type TreeDrawing = { svg: string; width: number; height: number };

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** SVG text does not wrap or clip; the average glyph is about 0.56em wide. */
function fit(text: string, width: number, size: number) {
  const max = Math.floor(width / (size * 0.56));
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Draws the tree as one vector image, so it stays sharp at any print size. */
export function drawTree({
  groups,
  links,
  lanes,
  hidden,
  members,
  title,
  subtitle,
  fontCss = '',
}: {
  groups: Household[];
  links: FamilyLink[];
  lanes: GenerationLane[];
  hidden: ReadonlySet<string>;
  members: Member[];
  title: string;
  subtitle: string;
  fontCss?: string;
}): TreeDrawing {
  const shown = groups.filter((group) => !hidden.has(group.id));
  const byId = new Map(shown.map((group) => [group.id, group]));
  const minX = Math.min(...shown.map((group) => group.x)) - LANE_WIDTH;
  const minY = Math.min(...shown.map((group) => group.y));
  const maxX = Math.max(...shown.map((group) => group.x + group.width));
  const maxY = Math.max(...shown.map((group) => group.y + group.height));
  const width = Math.ceil(Math.max(maxX - minX, 720) + PADDING * 2);
  const height = Math.ceil(maxY - minY + PADDING * 2 + TITLE_HEIGHT);
  const dx = (width - (maxX - minX)) / 2 - minX;
  const dy = PADDING + TITLE_HEIGHT - minY;
  const out: string[] = [];

  const text = (
    x: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    value: string,
    anchor: 'start' | 'middle' | 'end' = 'start',
  ) =>
    out.push(
      `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${escape(value)}</text>`,
    );

  text(width / 2, PADDING + 24, 34, 700, '#7e2424', title, 'middle');
  text(width / 2, PADDING + 56, 16, 400, '#62594f', subtitle, 'middle');

  for (const lane of lanes) {
    if (!shown.some((group) => group.generation === lane.generation)) continue;
    text(minX + dx, lane.y + dy + 24, 13, 700, '#8d7559', `ĐỜI THỨ ${lane.generation}`);
  }

  const bySource = new Map<string, FamilyLink[]>();
  for (const link of links) {
    if (!byId.has(link.source) || !byId.has(link.target)) continue;
    const key = `${link.source}|${link.branchType === 'source-context'}`;
    bySource.set(key, [...(bySource.get(key) || []), link]);
  }
  const path = (d: string, dashed: boolean) =>
    out.push(
      `<path d="${d}" fill="none" stroke="${LINE}" stroke-width="1.5"${dashed ? ' stroke-dasharray="5 5"' : ''}/>`,
    );
  for (const siblings of bySource.values()) {
    const source = byId.get(siblings[0].source)!;
    const context = siblings[0].branchType === 'source-context';
    const sourceX = source.x + source.width / 2 + dx;
    const sourceY = source.y + source.height + dy;
    const busY = sourceY + (context ? 60 : 48);
    const xs = siblings.map((link) => {
      const target = byId.get(link.target)!;
      const x = target.x + target.width / 2 + dx;
      path(`M${x} ${busY}V${target.y + dy}`, link.branchType !== 'direct');
      return x;
    });
    path(
      `M${sourceX} ${sourceY}V${busY}M${Math.min(sourceX, ...xs)} ${busY}H${Math.max(sourceX, ...xs)}`,
      context,
    );
  }

  for (const group of shown) {
    const x = group.x + dx;
    const y = group.y + dy;
    const inner = group.width - 28;
    const maternal = group.lineageType === 'maternal-terminal';
    out.push(
      `<rect x="${x}" y="${y}" width="${group.width}" height="${group.height}" rx="8" fill="${group.root ? '#fff3da' : maternal ? '#fffaf3' : '#ffffff'}" stroke="${group.root ? '#a74032' : '#cdb691'}" stroke-width="${group.root ? 2.5 : 1}"${group.kind === 'terminal' ? ' stroke-dasharray="5 4"' : ''}/>`,
    );
    text(x + 14, y + 20, 10, 700, '#8d7559', group.root ? 'KHỞI NGUỒN DÒNG HỌ' : `ĐỜI THỨ ${group.generation}`);
    if (!group.root && (maternal || (group.clanMember.gender === 'male' && group.clanMember.isClanMember))) {
      const branch = maternal ? 'Nhánh ngoại' : memberBranchName(group.clanMember, members);
      text(x + group.width - 14, y + 20, 10, 600, '#93704a', fit(branch, inner / 2, 10), 'end');
    }
    let rowY = y + 46;
    if (group.parentageLabel) {
      text(x + 14, y + 36, 10, 600, '#a36e3e', fit(group.parentageLabel, inner, 10));
      rowY += 14;
    }
    group.people.forEach((person, index) => {
      if (index === 1) {
        out.push(`<path d="M${x + 14} ${rowY - 17}h${inner}" stroke="#e6dccf"/>`);
      }
      const role =
        group.wifeRoles[person.id] ||
        (index === 0
          ? group.root
            ? 'Thủy tổ'
            : ''
          : person.gender === 'female'
            ? 'Vợ · phối ngẫu'
            : 'Chồng · phối ngẫu');
      text(x + 14, rowY, 14, 700, '#332820', fit(memberName(person), inner, 14));
      const details = [memberYearRange(person), role].filter(Boolean).join(' · ');
      text(x + 14, rowY + 17, 11, 400, '#62594f', fit(details, inner, 11));
      rowY += 52;
    });
  }

  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="'Be Vietnam Pro', Arial, sans-serif"><style>${fontCss}</style><rect width="100%" height="100%" fill="#fdfbf6"/>${out.join('')}</svg>`,
  };
}

// Browsers give up, often silently, above these canvas sizes.
const MAX_SIDE = 16_000;
const MAX_AREA = 100_000_000;

export function imageScale(width: number, height: number) {
  return Math.min(2, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)));
}
