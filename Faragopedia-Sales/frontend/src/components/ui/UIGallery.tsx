import React, { useState } from 'react';
import { Plus, Save, Trash2, Pencil, Download, FolderPlus, Upload, FilePlus, Search, Settings } from 'lucide-react';
import { Button, IconButton, Badge, Input, Select, Checkbox } from './index';

/** Dev-only reference page for the shared components (open /?ui on the Vite dev server). */
const Panel: React.FC<{ dark?: boolean }> = ({ dark }) => {
  const [loading, setLoading] = useState(false);
  return (
    <div className={dark ? 'dark' : ''}>
      <div className="bg-surface text-fg p-8 space-y-8 min-h-full">
        <h2 className="text-xl font-semibold">{dark ? 'Dark' : 'Light'}</h2>

        <section className="space-y-3">
          <h3 className="text-ui font-medium text-fg-muted">Buttons</h3>
          {(['sm', 'md', 'lg'] as const).map(size => (
            <div key={size} className="flex flex-wrap items-center gap-2">
              <Button size={size} variant="primary" icon={<Plus className="w-4 h-4" />}>New page</Button>
              <Button size={size} variant="secondary" icon={<Pencil className="w-4 h-4" />}>Edit</Button>
              <Button size={size} variant="ghost">Cancel</Button>
              <Button size={size} variant="danger" icon={<Trash2 className="w-4 h-4" />}>Archive</Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" loading={loading} onClick={() => { setLoading(true); setTimeout(() => setLoading(false), 1500); }}
              icon={<Save className="w-4 h-4" />}>Save (click)</Button>
            <Button variant="secondary" disabled>Disabled</Button>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-ui font-medium text-fg-muted">Icon buttons (hover or Tab for the tooltip)</h3>
          <div className="flex items-center gap-1">
            <IconButton label="New folder" icon={<FolderPlus className="w-4 h-4" />} />
            <IconButton label="Import markdown" icon={<Upload className="w-4 h-4" />} />
            <IconButton label="New page" variant="accent" icon={<FilePlus className="w-4 h-4" />} />
            <IconButton label="Download" variant="secondary" icon={<Download className="w-4 h-4" />} />
            <IconButton label="Delete" variant="danger" icon={<Trash2 className="w-4 h-4" />} />
            <IconButton label="Rename" size="sm" icon={<Pencil className="w-3.5 h-3.5" />} />
            <IconButton label="Settings" disabled icon={<Settings className="w-4 h-4" />} />
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-ui font-medium text-fg-muted">Badges</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Badge>Client</Badge>
            <Badge tone="accent">fashion</Badge>
            <Badge tone="solid">3</Badge>
            <Badge tone="success">Ingested</Badge>
            <Badge tone="warning">Pending</Badge>
            <Badge tone="danger">Failed</Badge>
          </div>
        </section>

        <section className="space-y-3 max-w-sm">
          <h3 className="text-ui font-medium text-fg-muted">Fields</h3>
          <div className="relative">
            <Search className="w-4 h-4 text-fg-subtle absolute left-2.5 top-2" />
            <Input placeholder="Search the knowledge base…" className="pl-8" />
          </div>
          <Select defaultValue="clients">
            <option value="clients">Clients</option>
            <option value="photographers">Photographers</option>
          </Select>
          <label className="flex items-center gap-2 text-sm"><Checkbox defaultChecked /> Select all</label>
        </section>

        <section className="space-y-2">
          <h3 className="text-ui font-medium text-fg-muted">Type scale</h3>
          <p className="text-2xl font-semibold">Page title 24 / 600</p>
          <p className="text-xl font-semibold">Section heading 20 / 600</p>
          <p className="text-base">Body 16 / 400: reading text in pages.</p>
          <p className="text-sm">UI 14 / 400: lists, menus, forms.</p>
          <p className="text-ui font-medium text-fg-muted">Label 13 / 500, muted</p>
          <p className="text-xs text-fg-subtle tabular-nums">Meta 12 / 400 · 1,557 pages · 12m</p>
        </section>

        <section className="space-y-2">
          <h3 className="text-ui font-medium text-fg-muted">Surfaces</h3>
          <div className="flex gap-3">
            <div className="w-40 h-20 rounded-surface bg-surface border border-line p-3 text-xs">surface</div>
            <div className="w-40 h-20 rounded-surface bg-surface-muted p-3 text-xs">surface-muted</div>
            <div className="w-40 h-20 rounded-surface bg-surface-raised border border-line shadow-lg p-3 text-xs">surface-raised (dialog)</div>
          </div>
        </section>
      </div>
    </div>
  );
};

const UIGallery: React.FC = () => (
  <div className="grid grid-cols-1 xl:grid-cols-2 min-h-screen">
    <Panel />
    <Panel dark />
  </div>
);

export default UIGallery;
