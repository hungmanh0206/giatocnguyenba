'use client';

import { useState, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Member } from '@/lib/family';
import { captureToPng, captureView, printCapture, type Capture } from '@/lib/capture-view';
import { FULL_TREE, isFullTree, type TreeScope } from '@/lib/tree-view';
import { Choice } from './common';
import { HeritageIcon } from './heritage-icon';
import { PersonPicker } from './person-picker';

async function downloadImage(capture: Capture) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await captureToPng(capture));
  link.download = 'cay-gia-pha.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export function TreeOptions({
  members,
  scope,
  onScopeChange,
  depth,
  defaultDepth,
  mindmap,
  onDepthChange,
  maxGeneration,
  compact,
  onCompactChange,
  canvas,
}: {
  members: Member[];
  scope: TreeScope;
  onScopeChange: (scope: TreeScope) => void;
  depth: string;
  /** What the current view opens with. */
  defaultDepth: string;
  mindmap: boolean;
  onDepthChange: (depth: string) => void;
  maxGeneration: number;
  compact: boolean;
  onCompactChange: (compact: boolean) => void;
  /** The element that shows the tree or the mindmap. */
  canvas: RefObject<HTMLElement | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const root = members.find((person) => person.id === scope.rootId) || null;
  const changed = !isFullTree(scope) || depth !== defaultDepth;

  async function run(action: (capture: Capture) => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      if (!canvas.current) throw new Error('Nothing to export');
      await action(await captureView(canvas.current));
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
        {!mindmap && (
          <label className="tree-options-check" htmlFor="tree-compact">
            <Checkbox id="tree-compact" checked={compact} onCheckedChange={onCompactChange} />
            Thu hẹp cây: xếp dọc anh em chưa có con
          </label>
        )}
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
              onDepthChange(defaultDepth);
            }}
          >
            {mindmap ? 'Đặt lại hiển thị' : 'Xem lại toàn bộ cây'}
          </Button>
        )}
        <div className="tree-options-export">
          <p>Xuất đúng như đang thấy, gồm mọi nhánh đang mở</p>
          <Button variant="outline" disabled={busy} onClick={() => void run(downloadImage)}>
            Tải ảnh PNG
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void run(printCapture)}>
            In hoặc lưu PDF
          </Button>
          {busy && <small role="status">Đang tạo tệp...</small>}
          {error && <small className="login-error" role="alert">{error}</small>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
