'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Member } from '@/lib/family';
import { drawTree, imageScale } from '@/lib/tree-export';
import { FULL_TREE, isFullTree, type TreeScope } from '@/lib/tree-view';
import { Choice } from './common';
import { HeritageIcon } from './heritage-icon';
import { PersonPicker } from './person-picker';

type Drawing = Omit<Parameters<typeof drawTree>[0], 'fontCss'>;

const FONTS = [
  [400, 'BeVietnamPro-Regular.ttf'],
  [600, 'BeVietnamPro-SemiBold.ttf'],
  [700, 'BeVietnamPro-Bold.ttf'],
] as const;

function readDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** An SVG used as an image cannot load fonts, so they travel inside it. */
async function embeddedFonts() {
  const rules = await Promise.all(
    FONTS.map(async ([weight, file]) => {
      const response = await fetch(`/fonts/Be_Vietnam_Pro/${file}`);
      if (!response.ok) throw new Error(`Font ${file}: ${response.status}`);
      const url = await readDataUrl(await response.blob());
      return `@font-face{font-family:'Be Vietnam Pro';font-weight:${weight};src:url(${url})}`;
    }),
  );
  return rules.join('');
}

async function downloadImage(drawing: Drawing) {
  const { svg, width, height } = drawTree({ ...drawing, fontCss: await embeddedFonts() });
  const source = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = imageScale(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Image too large');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'cay-gia-pha.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  } finally {
    URL.revokeObjectURL(source);
  }
}

/** PDF readers stop at 5080 mm a side. */
const MAX_PAGE_MM = 3000;

async function printTree(drawing: Drawing) {
  const { svg, width, height } = drawTree({ ...drawing, fontCss: await embeddedFonts() });
  const mm = Math.min(25.4 / 96, MAX_PAGE_MM / Math.max(width, height));
  const page = { width: Math.ceil(width * mm), height: Math.ceil(height * mm) };
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  frame.srcdoc = `<!doctype html><title>Cây gia phả</title><style>@page{size:${page.width}mm ${page.height}mm;margin:0}html,body{margin:0}svg{display:block;width:100%;height:auto;max-height:100vh;print-color-adjust:exact;-webkit-print-color-adjust:exact}</style>${svg}`;
  await new Promise((resolve) => {
    frame.addEventListener('load', resolve, { once: true });
    document.body.appendChild(frame);
  });
  await frame.contentDocument!.fonts.ready;
  const target = frame.contentWindow!;
  target.addEventListener('afterprint', () => frame.remove());
  target.focus();
  target.print();
}

export function TreeOptions({
  members,
  scope,
  onScopeChange,
  depth,
  onDepthChange,
  maxGeneration,
  compact,
  onCompactChange,
  drawing,
}: {
  members: Member[];
  scope: TreeScope;
  onScopeChange: (scope: TreeScope) => void;
  depth: string;
  onDepthChange: (depth: string) => void;
  maxGeneration: number;
  compact: boolean;
  onCompactChange: (compact: boolean) => void;
  drawing: () => Drawing;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const root = members.find((person) => person.id === scope.rootId) || null;
  const changed = !isFullTree(scope) || depth !== 'all';

  async function run(action: (drawing: Drawing) => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action(drawing());
    } catch {
      setError('Không tạo được sơ đồ. Hãy chọn một nhánh nhỏ hơn rồi thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="outline" className="tree-options-trigger" data-active={changed} />}
      >
        <HeritageIcon name="filter" size={17} />
        <span>Hiển thị</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="tree-options" aria-label="Tùy chọn hiển thị cây">
        <PersonPicker
          id="tree-root"
          label="Chỉ xem nhánh của"
          members={members}
          value={root}
          onChange={(person) => onScopeChange({ ...scope, rootId: person?.id || null })}
        />
        <div className="tree-options-field">
          <span>Mở đến</span>
          <Choice
            label="Mở cây đến đời"
            value={depth}
            onChange={onDepthChange}
            options={[
              { value: 'all', label: 'Tất cả các đời' },
              ...Array.from({ length: Math.max(0, maxGeneration - 2) }, (_, index) => ({
                value: String(index + 2),
                label: `Đời thứ ${index + 2}`,
              })),
            ]}
          />
        </div>
        <label className="tree-options-check" htmlFor="tree-compact">
          <Checkbox id="tree-compact" checked={compact} onCheckedChange={onCompactChange} />
          Thu hẹp cây: xếp dọc anh em chưa có con
        </label>
        <label className="tree-options-check" htmlFor="tree-hide-spouses">
          <Checkbox
            id="tree-hide-spouses"
            checked={scope.hideSpouses}
            onCheckedChange={(checked) => onScopeChange({ ...scope, hideSpouses: checked })}
          />
          Ẩn vợ, chồng
        </label>
        <label className="tree-options-check" htmlFor="tree-hide-maternal">
          <Checkbox
            id="tree-hide-maternal"
            checked={scope.hideMaternal}
            onCheckedChange={(checked) => onScopeChange({ ...scope, hideMaternal: checked })}
          />
          Ẩn con cháu bên ngoại
        </label>
        {changed && (
          <Button
            variant="ghost"
            onClick={() => {
              onScopeChange(FULL_TREE);
              onDepthChange('all');
            }}
          >
            Xem lại toàn bộ cây
          </Button>
        )}
        <div className="tree-options-export">
          <p>Xuất phần cây đang hiển thị</p>
          <Button variant="outline" disabled={busy} onClick={() => void run(downloadImage)}>
            Tải ảnh PNG
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void run(printTree)}>
            In hoặc lưu PDF
          </Button>
          {busy && <small role="status">Đang vẽ sơ đồ...</small>}
          {error && <small className="login-error" role="alert">{error}</small>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
