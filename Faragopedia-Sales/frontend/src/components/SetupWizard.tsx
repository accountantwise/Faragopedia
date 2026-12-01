import React, { useEffect, useId, useState } from 'react';
import { Loader2, Plus, Trash2, ChevronDown, ChevronRight, X, Check, ArrowLeft, ArrowRight, Sparkles, Upload, Rocket } from 'lucide-react';
import { Button, IconButton, Badge, Field, Input, Textarea, Select, Checkbox } from './ui';
import octopusMark from '../assets/octopus-mark-white.svg';
import { API_BASE } from '../config';

// ── Types ────────────────────────────────────────────────────────────────────

interface EntityField {
  name: string;
  type: 'string' | 'date' | 'integer' | 'enum' | 'list';
  required?: boolean;
  values?: string[];
  default?: string;
  description?: string;
}

interface EntityType {
  folder_name: string;
  display_name: string;
  description: string;
  singular: string;
  fields: EntityField[];
  sections: string[];
}

interface SetupWizardProps {
  onComplete: () => void;
  onCancel?: () => void;
  reconfigureMode?: boolean;
  existingFolders?: string[];
}

// ── Preset fallback schemas ───────────────────────────────────────────────────

const PRESETS: Record<string, EntityType[]> = {
  'Creative Production': [
    { folder_name: 'clients', display_name: 'Clients', description: 'Client organisations', singular: 'client', fields: [{ name: 'name', type: 'string', required: true }, { name: 'status', type: 'enum', values: ['active', 'inactive'] }], sections: ['Overview', 'Notes'] },
    { folder_name: 'contacts', display_name: 'Contacts', description: 'Individual people', singular: 'contact', fields: [{ name: 'name', type: 'string', required: true }, { name: 'role', type: 'string' }], sections: ['Bio', 'Notes'] },
    { folder_name: 'photographers', display_name: 'Photographers', description: 'Photographer roster', singular: 'photographer', fields: [{ name: 'name', type: 'string', required: true }], sections: ['Bio', 'Style Notes'] },
    { folder_name: 'productions', display_name: 'Productions', description: 'Shoots and projects', singular: 'production', fields: [{ name: 'name', type: 'string', required: true }, { name: 'date', type: 'date' }], sections: ['Brief', 'Team', 'Notes'] },
    { folder_name: 'prospects', display_name: 'Prospects', description: 'Pipeline prospects', singular: 'prospect', fields: [{ name: 'name', type: 'string', required: true }], sections: ['Overview', 'Outreach'] },
  ],
  'CRM': [
    { folder_name: 'organisations', display_name: 'Organisations', description: 'Companies and orgs', singular: 'organisation', fields: [{ name: 'name', type: 'string', required: true }], sections: ['Overview', 'Contacts', 'Notes'] },
    { folder_name: 'contacts', display_name: 'Contacts', description: 'Individual contacts', singular: 'contact', fields: [{ name: 'name', type: 'string', required: true }, { name: 'email', type: 'string' }], sections: ['Bio', 'Notes'] },
    { folder_name: 'deals', display_name: 'Deals', description: 'Sales opportunities', singular: 'deal', fields: [{ name: 'name', type: 'string', required: true }, { name: 'stage', type: 'enum', values: ['prospect', 'qualified', 'closed-won', 'closed-lost'] }], sections: ['Overview', 'Notes'] },
    { folder_name: 'notes', display_name: 'Notes', description: 'Meeting and call notes', singular: 'note', fields: [{ name: 'name', type: 'string', required: true }, { name: 'date', type: 'date' }], sections: ['Content'] },
  ],
  'Research': [
    { folder_name: 'topics', display_name: 'Topics', description: 'Research topics', singular: 'topic', fields: [{ name: 'name', type: 'string', required: true }], sections: ['Overview', 'Notes'] },
    { folder_name: 'papers', display_name: 'Papers', description: 'Academic papers', singular: 'paper', fields: [{ name: 'name', type: 'string', required: true }, { name: 'year', type: 'integer' }], sections: ['Abstract', 'Notes'] },
    { folder_name: 'authors', display_name: 'Authors', description: 'Researchers and authors', singular: 'author', fields: [{ name: 'name', type: 'string', required: true }], sections: ['Bio', 'Works'] },
    { folder_name: 'notes', display_name: 'Notes', description: 'Research notes', singular: 'note', fields: [{ name: 'name', type: 'string', required: true }], sections: ['Content'] },
  ],
  'Blank': [],
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function slugify(str: string): string {
  return str.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-');
}

function blankField(): EntityField {
  return { name: '', type: 'string' };
}

function blankEntityType(): EntityType {
  return {
    folder_name: '',
    display_name: '',
    description: '',
    singular: '',
    fields: [{ name: 'name', type: 'string', required: true }],
    sections: [],
  };
}

// ── Field editor sub-component ────────────────────────────────────────────────

const FieldEditor: React.FC<{
  field: EntityField;
  onChange: (f: EntityField) => void;
  onDelete: () => void;
}> = ({ field, onChange, onDelete }) => {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <div className="border border-line rounded-control bg-surface">
      <div className="flex items-center gap-2 pl-1 pr-1 h-9">
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
          className="focus-ring flex-1 min-w-0 h-8 flex items-center gap-2 px-1.5 rounded-control text-left hover:bg-surface-muted"
        >
          {expanded ? <ChevronDown className="w-3.5 h-3.5 text-fg-subtle" aria-hidden="true" /> : <ChevronRight className="w-3.5 h-3.5 text-fg-subtle" aria-hidden="true" />}
          <span className="text-sm flex-1 truncate font-mono text-fg">{field.name || <span className="text-fg-subtle italic font-sans">Unnamed field</span>}</span>
          <Badge tone="accent">{field.type}</Badge>
          {field.required && <Badge tone="success">Required</Badge>}
        </button>
        <IconButton label={`Delete field ${field.name || ''}`.trim()} size="sm" variant="danger" tooltip={false} onClick={onDelete} icon={<Trash2 className="w-3.5 h-3.5" />} />
      </div>
      {expanded && (
        <div className="px-3 pb-3 pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-line">
          <Field label="Name" htmlFor={`${id}-name`}>
            <Input id={`${id}-name`} className="font-mono" value={field.name} onChange={e => onChange({ ...field, name: e.target.value })} />
          </Field>
          <Field label="Type" htmlFor={`${id}-type`}>
            <Select id={`${id}-type`} value={field.type} onChange={e => onChange({ ...field, type: e.target.value as EntityField['type'] })}>
              {(['string', 'date', 'integer', 'enum', 'list'] as const).map(t => <option key={t} value={t}>{t}</option>)}
            </Select>
          </Field>
          {field.type === 'enum' && (
            <Field label="Allowed values" hint="Separate with commas." htmlFor={`${id}-values`} className="sm:col-span-2">
              <Input id={`${id}-values`} value={(field.values || []).join(', ')} onChange={e => onChange({ ...field, values: e.target.value.split(',').map(v => v.trim()).filter(Boolean) })} />
            </Field>
          )}
          <Field label="Description" hint="Optional. Helps the AI fill this field in." htmlFor={`${id}-desc`} className="sm:col-span-2">
            <Input id={`${id}-desc`} value={field.description || ''} onChange={e => onChange({ ...field, description: e.target.value })} />
          </Field>
          <label className="sm:col-span-2 inline-flex items-center gap-2 text-sm text-fg cursor-pointer">
            <Checkbox checked={!!field.required} onChange={e => onChange({ ...field, required: e.target.checked })} />
            Required
          </label>
        </div>
      )}
    </div>
  );
};

// ── Section (entity type) card ───────────────────────────────────────────────

const EntityCard: React.FC<{
  et: EntityType;
  badge?: string;
  onChange: (et: EntityType) => void;
  onDelete: () => void;
}> = ({ et, badge, onChange, onDelete }) => {
  const [expanded, setExpanded] = useState(true);
  const [newSection, setNewSection] = useState('');
  const id = useId();

  return (
    <div className="border border-line rounded-surface bg-surface">
      <div className="flex items-center gap-2 pl-2 pr-2 py-2">
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
          className="focus-ring flex-1 min-w-0 flex items-center gap-2.5 px-1.5 py-1 rounded-control text-left hover:bg-surface-muted"
        >
          {expanded ? <ChevronDown className="w-4 h-4 text-fg-subtle shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-fg-subtle shrink-0" aria-hidden="true" />}
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-sm text-fg truncate">{et.display_name || <span className="text-fg-subtle italic font-normal">Unnamed section</span>}</span>
            <span className="block text-xs text-fg-subtle font-mono truncate">{et.folder_name || '—'}/{!expanded && <span className="font-sans"> · {et.fields.length} fields · {et.sections.length} headings</span>}</span>
          </span>
          {badge && <Badge tone={badge === 'new' ? 'accent' : 'success'}>{badge === 'new' ? 'New' : 'Matches existing'}</Badge>}
        </button>
        <IconButton label={`Delete section ${et.display_name || ''}`.trim()} size="sm" variant="danger" tooltip={false} onClick={onDelete} icon={<Trash2 className="w-4 h-4" />} />
      </div>

      {expanded && (
        <div className="px-4 pb-4 pt-3 border-t border-line space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Display name" htmlFor={`${id}-dn`}>
              <Input
                id={`${id}-dn`}
                value={et.display_name}
                onChange={e => {
                  const display_name = e.target.value;
                  onChange({ ...et, display_name, folder_name: slugify(display_name), singular: slugify(display_name).replace(/-?s$/, '') });
                }}
              />
            </Field>
            <Field label="Folder ID" hint="Filled in from the name; you can edit it." htmlFor={`${id}-fn`}>
              <Input id={`${id}-fn`} className="font-mono" value={et.folder_name} onChange={e => onChange({ ...et, folder_name: e.target.value })} />
            </Field>
          </div>
          <Field label="Description" hint="Tells the AI what belongs in this section." htmlFor={`${id}-desc`}>
            <Textarea id={`${id}-desc`} rows={2} value={et.description} onChange={e => onChange({ ...et, description: e.target.value })} />
          </Field>

          <div>
            <p className="text-sm font-medium text-fg mb-1.5">Fields</p>
            <div className="space-y-1">
              {et.fields.map((f, i) => (
                <FieldEditor
                  key={i}
                  field={f}
                  onChange={updated => { const fields = [...et.fields]; fields[i] = updated; onChange({ ...et, fields }); }}
                  onDelete={() => { const fields = et.fields.filter((_, idx) => idx !== i); onChange({ ...et, fields }); }}
                />
              ))}
            </div>
            <button
              type="button"
              className="focus-ring w-full mt-1.5 h-9 border border-dashed border-line rounded-control text-sm text-fg-muted hover:text-fg hover:border-fg-subtle hover:bg-surface-muted flex items-center justify-center gap-1.5 transition-colors"
              onClick={() => onChange({ ...et, fields: [...et.fields, blankField()] })}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add field
            </button>
          </div>

          <div>
            <p className="text-sm font-medium text-fg mb-1">Page headings</p>
            <p className="text-xs text-fg-muted mb-2">The sections every page of this type starts with.</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {et.sections.map((s, i) => (
                <span key={i} className="inline-flex items-center gap-0.5 h-7 pl-2.5 pr-0.5 rounded-control bg-surface-muted border border-line text-sm text-fg">
                  {s}
                  <button
                    type="button"
                    aria-label={`Remove heading ${s}`}
                    onClick={() => onChange({ ...et, sections: et.sections.filter((_, idx) => idx !== i) })}
                    className="focus-ring inline-flex items-center justify-center w-6 h-6 rounded-control text-fg-subtle hover:text-danger-fg hover:bg-danger/10"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </span>
              ))}
              <form onSubmit={e => { e.preventDefault(); if (newSection.trim()) { onChange({ ...et, sections: [...et.sections, newSection.trim()] }); setNewSection(''); } }}>
                <input
                  aria-label="Add a heading (press Enter)"
                  className="focus-ring h-7 w-36 rounded-control border border-dashed border-line bg-transparent px-2.5 text-sm text-fg placeholder:text-fg-subtle"
                  placeholder="Add heading…"
                  value={newSection}
                  onChange={e => setNewSection(e.target.value)}
                />
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ── Shared frame for every step ──────────────────────────────────────────────

const STEPS = ['Organisation', 'Sections', 'Launch'];

const WizardShell: React.FC<{ step: number; reconfigure: boolean; onCancel?: () => void; wide?: boolean; children: React.ReactNode }> = ({ step, reconfigure, onCancel, wide, children }) => (
  <div className="min-h-screen bg-surface-muted text-fg flex flex-col">
    <header className="h-14 shrink-0 border-b border-line bg-surface px-4 sm:px-6 flex items-center gap-3">
      <div className="w-7 h-7 bg-blue-600 rounded-control flex items-center justify-center shrink-0">
        <img src={octopusMark} alt="" aria-hidden="true" className="w-5 h-5" />
      </div>
      <span className="text-sm font-semibold">{reconfigure ? 'Reconfigure knowledge base' : 'Set up Faragopedia'}</span>
      {step > 0 && (
        <ol className="hidden sm:flex items-center gap-2 ml-4 text-xs" aria-label="Progress">
          {STEPS.map((label, i) => {
            const n = i + 1;
            const state = n < step ? 'done' : n === step ? 'current' : 'todo';
            return (
              <li key={label} className="flex items-center gap-2" aria-current={state === 'current' ? 'step' : undefined}>
                {i > 0 && <span className="w-6 h-px bg-line" aria-hidden="true" />}
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums ${
                  state === 'todo' ? 'bg-surface-muted text-fg-subtle border border-line' : 'bg-accent text-white'
                }`}>
                  {state === 'done' ? <Check className="w-3 h-3" aria-hidden="true" /> : n}
                </span>
                <span className={state === 'current' ? 'font-medium text-fg' : 'text-fg-muted'}>{label}</span>
              </li>
            );
          })}
        </ol>
      )}
      <span className="flex-1" />
      {step > 0 && <span className="sm:hidden text-xs text-fg-muted tabular-nums">Step {step} of 3</span>}
      {onCancel && <IconButton label="Cancel setup" tooltipSide="left" onClick={onCancel} icon={<X className="w-4 h-4" />} />}
    </header>
    <main className={`flex-1 w-full mx-auto px-4 py-6 sm:py-10 ${wide ? 'max-w-5xl' : 'max-w-lg'}`}>
      {children}
    </main>
  </div>
);

// ── Main SetupWizard component ────────────────────────────────────────────────

const SetupWizard: React.FC<SetupWizardProps> = ({ onComplete, onCancel, reconfigureMode = false, existingFolders = [] }) => {
  const [step, setStep] = useState(reconfigureMode ? 1 : 0);
  const [wikiName, setWikiName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [orgDescription, setOrgDescription] = useState('');
  const [entityTypes, setEntityTypes] = useState<EntityType[]>([]);
  const [folderActions, setFolderActions] = useState<Record<string, 'keep' | 'delete'>>({});
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmFailed, setLlmFailed] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState('');

  // Prefill in reconfigure mode
  useEffect(() => {
    if (reconfigureMode) {
      fetch(`${API_BASE}/setup/config`)
        .then(r => r.json())
        .then(d => { setWikiName(d.wiki_name || ''); setOrgName(d.org_name || ''); })
        .catch(() => {});
      const initial: Record<string, 'keep' | 'delete'> = {};
      existingFolders.forEach(f => { initial[f] = 'keep'; });
      setFolderActions(initial);
    }
  }, [reconfigureMode, existingFolders]);

  // Auto-detect template import data written by SettingsDrawer before page reload
  useEffect(() => {
    if (reconfigureMode) return;
    const raw = sessionStorage.getItem('templateImport');
    if (!raw) return;
    sessionStorage.removeItem('templateImport');
    try {
      const data = JSON.parse(raw);
      if (data.wiki_name) setWikiName(data.wiki_name);
      if (data.org_name) setOrgName(data.org_name);
      if (data.org_description) setOrgDescription(data.org_description);
      const validTypes = Array.isArray(data.entity_types)
        ? data.entity_types.filter((et: any) =>
            et && typeof et.folder_name === 'string' && Array.isArray(et.fields) && Array.isArray(et.sections)
          )
        : [];
      if (validTypes.length > 0) {
        setEntityTypes(validTypes);
        setStep(2);
      }
    } catch {
      // Malformed sessionStorage entry — ignore and start fresh
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally mount-only: reconfigureMode is constant at mount time

  const handleGenerateSchema = async () => {
    setLlmLoading(true);
    setLlmFailed(false);
    try {
      const res = await fetch(`${API_BASE}/setup/suggest-schema`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ org_name: orgName, org_description: orgDescription }),
      });
      if (!res.ok) throw new Error('LLM unavailable');
      const data = await res.json();
      setEntityTypes(data.entity_types || []);
    } catch {
      setLlmFailed(true);
      setEntityTypes([]);
    } finally {
      setLlmLoading(false);
      setStep(2);
    }
  };

  const handleLaunch = async () => {
    setLaunching(true);
    setError('');
    try {
      // Delete folders marked for deletion (reconfigure mode)
      for (const [folder, action] of Object.entries(folderActions)) {
        if (action === 'delete') {
          await fetch(`${API_BASE}/setup/folder/${folder}`, { method: 'DELETE' });
        }
      }
      const res = await fetch(`${API_BASE}/setup/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wiki_name: wikiName,
          org_name: orgName,
          org_description: orgDescription,
          entity_types: entityTypes,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.detail || 'Setup failed');
      }
      onComplete();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Setup failed');
    } finally {
      setLaunching(false);
    }
  };

  const handleImportFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      setImportLoading(true);
      setImportError('');
      const form = new FormData();
      form.append('file', file);
      try {
        const r = await fetch(`${API_BASE}/export/import`, { method: 'POST', body: form });
        if (!r.ok) {
          const err = await r.json().catch(() => ({ detail: 'Import failed' }));
          setImportError(err.detail || 'Import failed');
          return;
        }
        const data = await r.json();
        if (data.type === 'full') {
          window.location.reload();
          return;
        }
        // Template: pre-populate wizard with imported schema and jump to step 2
        if (data.wiki_name) setWikiName(data.wiki_name);
        if (data.org_name) setOrgName(data.org_name);
        if (data.org_description) setOrgDescription(data.org_description);
        const validTypes = Array.isArray(data.entity_types)
          ? data.entity_types.filter((et: any) =>
              et && typeof et.folder_name === 'string' && Array.isArray(et.fields) && Array.isArray(et.sections)
            )
          : [];
        if (validTypes.length > 0) setEntityTypes(validTypes);
        setStep(2);
      } catch {
        setImportError('Import failed. Please try again.');
      } finally {
        setImportLoading(false);
      }
    };
    input.click();
  };

  // ── Step 0: Getting started ──────────────────────────────────────────────

  if (step === 0) {
    return (
      <WizardShell step={0} reconfigure={reconfigureMode} onCancel={onCancel}>
        <h1 className="text-2xl font-semibold tracking-tight">Get started</h1>
        <p className="text-sm text-fg-muted mt-1 mb-6">Set up a new knowledge base, or restore one from a backup.</p>
        <div className="space-y-2">
          <button
            onClick={() => setStep(1)}
            className="focus-ring w-full flex items-start gap-3 p-4 rounded-surface border border-accent bg-accent-soft hover:bg-accent-soft/70 text-left transition-colors"
          >
            <span className="w-9 h-9 shrink-0 rounded-control bg-accent text-white flex items-center justify-center" aria-hidden="true"><Sparkles className="w-4 h-4" /></span>
            <span>
              <span className="block text-sm font-semibold text-accent-fg">Start fresh</span>
              <span className="block text-sm text-fg-muted mt-0.5">Describe your organisation and the AI suggests the sections, or use a preset.</span>
            </span>
          </button>
          <button
            onClick={handleImportFile}
            disabled={importLoading}
            className="focus-ring w-full flex items-start gap-3 p-4 rounded-surface border border-line bg-surface hover:bg-surface-muted text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span className="w-9 h-9 shrink-0 rounded-control bg-surface-muted text-fg-muted flex items-center justify-center" aria-hidden="true">
              {importLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            </span>
            <span>
              <span className="block text-sm font-semibold text-fg">{importLoading ? 'Importing…' : 'Import from backup'}</span>
              <span className="block text-sm text-fg-muted mt-0.5">Restore from a Faragopedia export (.zip).</span>
            </span>
          </button>
        </div>
        {importError && <p className="mt-4 text-sm text-danger-fg" role="alert">{importError}</p>}
      </WizardShell>
    );
  }

  // ── Step 1: Organisation ─────────────────────────────────────────────────

  if (step === 1) {
    const canGenerate = !!(wikiName.trim() && orgName.trim() && orgDescription.trim()) && !llmLoading;
    return (
      <WizardShell step={1} reconfigure={reconfigureMode} onCancel={onCancel}>
        <h1 className="text-2xl font-semibold tracking-tight">{reconfigureMode ? 'Reconfigure your knowledge base' : 'Tell us about your organisation'}</h1>
        <p className="text-sm text-fg-muted mt-1 mb-6">The AI uses this to suggest sections and fields for what you track.</p>
        <div className="rounded-surface border border-line bg-surface p-5 space-y-4">
          <Field label="Knowledge base name" htmlFor="sw-wiki">
            <Input id="sw-wiki" placeholder="e.g. Acme Knowledge Base" value={wikiName} onChange={e => setWikiName(e.target.value)} className="h-9" />
          </Field>
          <Field label="Organisation name" htmlFor="sw-org">
            <Input id="sw-org" placeholder="e.g. Acme Corp" value={orgName} onChange={e => setOrgName(e.target.value)} className="h-9" />
          </Field>
          <Field label="What does your organisation do?" hint="A few sentences on your work and the information you keep track of." htmlFor="sw-desc">
            <Textarea id="sw-desc" rows={4} placeholder="Describe your organisation…" value={orgDescription} onChange={e => setOrgDescription(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          {reconfigureMode && onCancel && <Button variant="ghost" size="lg" onClick={onCancel}>Cancel</Button>}
          <Button variant="primary" size="lg" disabled={!canGenerate} loading={llmLoading} onClick={handleGenerateSchema}>
            {llmLoading ? 'Suggesting sections…' : <>Suggest sections <ArrowRight className="w-4 h-4" aria-hidden="true" /></>}
          </Button>
        </div>
      </WizardShell>
    );
  }

  // ── Step 2: Sections review ──────────────────────────────────────────────

  if (step === 2) {
    const matchedFolders = new Set(entityTypes.map(et => et.folder_name));

    return (
      <WizardShell step={2} reconfigure={reconfigureMode} onCancel={onCancel} wide>
        <h1 className="text-2xl font-semibold tracking-tight">Review your sections</h1>
        <p className="text-sm text-fg-muted mt-1 mb-6">Each section is a folder of pages, like Clients or Photographers. Edit names, fields and headings, or add and remove sections.</p>

        {llmFailed && (
          <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/40 rounded-surface p-4 mb-6">
            <p className="text-sm text-amber-900 dark:text-amber-300 mb-3">The AI isn't available right now. Start from a preset instead:</p>
            <div className="flex flex-wrap gap-2">
              {Object.keys(PRESETS).map(k => (
                <Button key={k} size="sm" variant="secondary" onClick={() => setEntityTypes(PRESETS[k])}>{k}</Button>
              ))}
            </div>
          </div>
        )}

        <div className={reconfigureMode ? 'flex flex-col lg:flex-row gap-6' : ''}>
          <div className={reconfigureMode ? 'flex-1 min-w-0' : ''}>
            {reconfigureMode && <h2 className="text-sm font-semibold mb-2">New sections</h2>}
            <div className="space-y-3">
              {entityTypes.map((et, i) => {
                const badge = reconfigureMode
                  ? existingFolders.includes(et.folder_name) ? 'matches existing' : 'new'
                  : undefined;
                return (
                  <EntityCard
                    key={i}
                    et={et}
                    badge={badge}
                    onChange={updated => { const arr = [...entityTypes]; arr[i] = updated; setEntityTypes(arr); }}
                    onDelete={() => setEntityTypes(entityTypes.filter((_, idx) => idx !== i))}
                  />
                );
              })}
            </div>
            <button
              onClick={() => setEntityTypes([...entityTypes, blankEntityType()])}
              className="focus-ring w-full mt-3 h-12 border border-dashed border-line rounded-surface text-sm font-medium text-fg-muted hover:text-fg hover:border-fg-subtle hover:bg-surface flex items-center justify-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" /> Add section
            </button>
          </div>

          {reconfigureMode && (
            <aside className="lg:w-64 shrink-0">
              <h2 className="text-sm font-semibold mb-1">Existing folders</h2>
              <p className="text-xs text-fg-muted mb-2">Folders not in the new list need a decision.</p>
              <div className="space-y-2">
                {existingFolders.map(folder => {
                  const matched = matchedFolders.has(folder);
                  const action = folderActions[folder];
                  return (
                    <div key={folder} className={`rounded-control border p-3 ${matched ? 'border-green-200 dark:border-green-900/40 bg-green-50 dark:bg-green-900/10' : 'border-line bg-surface'}`}>
                      <div className="font-mono text-sm text-fg">{folder}/</div>
                      {matched ? (
                        <div className="text-xs text-green-700 dark:text-green-400 mt-0.5">Kept: matches a new section</div>
                      ) : (
                        <div className="grid grid-cols-2 gap-1 mt-2" role="radiogroup" aria-label={`What to do with ${folder}`}>
                          <button
                            role="radio" aria-checked={action === 'keep'}
                            onClick={() => setFolderActions(a => ({ ...a, [folder]: 'keep' }))}
                            className={`focus-ring h-7 text-xs font-medium rounded-control border transition-colors ${action === 'keep' ? 'bg-green-600 border-green-600 text-white' : 'border-line text-fg-muted hover:text-fg hover:bg-surface-muted'}`}
                          >Keep</button>
                          <button
                            role="radio" aria-checked={action === 'delete'}
                            onClick={() => setFolderActions(a => ({ ...a, [folder]: 'delete' }))}
                            className={`focus-ring h-7 text-xs font-medium rounded-control border transition-colors ${action === 'delete' ? 'bg-red-600 border-red-600 text-white' : 'border-line text-fg-muted hover:text-fg hover:bg-surface-muted'}`}
                          >Delete</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </aside>
          )}
        </div>

        <div className="flex justify-between gap-2 mt-6">
          <Button variant="ghost" size="lg" onClick={() => setStep(1)} icon={<ArrowLeft className="w-4 h-4" />}>Back</Button>
          <Button variant="primary" size="lg" disabled={entityTypes.length === 0} onClick={() => setStep(3)}>
            Review and launch <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>
      </WizardShell>
    );
  }

  // ── Step 3: Launch ───────────────────────────────────────────────────────

  const toDelete = Object.entries(folderActions).filter(([, a]) => a === 'delete').map(([f]) => f);
  const toKeep = existingFolders.filter(f => folderActions[f] === 'keep' && !entityTypes.find(et => et.folder_name === f));

  return (
    <WizardShell step={3} reconfigure={reconfigureMode} onCancel={onCancel}>
      <h1 className="text-2xl font-semibold tracking-tight">Ready to launch</h1>
      <p className="text-sm text-fg-muted mt-1 mb-6">Check what will be created, then launch the knowledge base.</p>

      <div className="rounded-surface border border-line bg-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-line">
          <p className="text-sm font-semibold text-fg">{wikiName}</p>
          <p className="text-xs text-fg-muted">{entityTypes.length} section{entityTypes.length !== 1 ? 's' : ''}</p>
        </div>
        <ul className="divide-y divide-line text-sm">
          {entityTypes.map(et => (
            <li key={et.folder_name} className="px-4 py-2 flex items-center gap-2">
              <Badge tone="success">Add</Badge>
              <span className="text-fg truncate">{et.display_name || et.folder_name}</span>
              <span className="ml-auto text-xs text-fg-subtle tabular-nums shrink-0">{et.fields.length} fields</span>
            </li>
          ))}
          {toKeep.map(f => (
            <li key={f} className="px-4 py-2 flex items-center gap-2">
              <Badge tone="accent">Keep</Badge><span className="font-mono text-fg truncate">{f}/</span>
            </li>
          ))}
          {toDelete.map(f => (
            <li key={f} className="px-4 py-2 flex items-center gap-2">
              <Badge tone="danger">Delete</Badge><span className="font-mono text-fg truncate">{f}/</span>
            </li>
          ))}
        </ul>
      </div>

      {toDelete.length > 0 && (
        <p className="mt-3 text-sm text-danger-fg">{toDelete.length} folder{toDelete.length !== 1 ? 's' : ''} and their pages will be deleted.</p>
      )}
      {error && <div className="mt-4 bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 rounded-control p-3 text-red-700 dark:text-red-400 text-sm" role="alert">{error}</div>}

      <div className="flex justify-between gap-2 mt-6">
        <Button variant="ghost" size="lg" onClick={() => setStep(2)} icon={<ArrowLeft className="w-4 h-4" />}>Back</Button>
        <Button variant="primary" size="lg" loading={launching} onClick={handleLaunch} icon={<Rocket className="w-4 h-4" />}>
          {launching ? 'Launching…' : 'Launch knowledge base'}
        </Button>
      </div>
    </WizardShell>
  );
};

export default SetupWizard;
