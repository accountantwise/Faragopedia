import React, { useEffect, useState } from 'react';
import { RefreshCw, Download, Settings, Upload, Sun, Moon, Monitor, Loader2 } from 'lucide-react';
import { Dialog } from './ui';
import { API_BASE } from '../config';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  theme: 'light' | 'dark' | 'system';
  onThemeChange: (t: 'light' | 'dark' | 'system') => void;
  onReconfigure: () => void;
}

const THEMES: { value: 'light' | 'dark' | 'system'; label: string; icon: React.ReactNode }[] = [
  { value: 'light', label: 'Light', icon: <Sun className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: 'system', label: 'System', icon: <Monitor className="w-3.5 h-3.5" aria-hidden="true" /> },
  { value: 'dark', label: 'Dark', icon: <Moon className="w-3.5 h-3.5" aria-hidden="true" /> },
];

// Module level, not inside SettingsDrawer, so they keep their identity across
// re-renders (a theme change would otherwise remount them and drop keyboard focus).
const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h3 className="text-xs font-medium text-fg-muted mb-2">{title}</h3>
    {children}
  </section>
);

const Row: React.FC<{ icon: React.ReactNode; label: string; hint?: string; onClick: () => void; disabled?: boolean }> = ({ icon, label, hint, onClick, disabled }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="focus-ring w-full flex items-start gap-3 px-3 py-2.5 rounded-control hover:bg-surface-muted text-left transition-colors disabled:opacity-50"
  >
    <span className="mt-0.5 shrink-0 text-fg-muted" aria-hidden="true">{icon}</span>
    <span className="min-w-0">
      <span className="block text-sm font-medium text-fg">{label}</span>
      {hint && <span className="block text-xs text-fg-muted mt-0.5">{hint}</span>}
    </span>
  </button>
);

const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  theme,
  onThemeChange,
  onReconfigure,
}) => {
  const [wikiName, setWikiName] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState('');

  useEffect(() => {
    if (open && !wikiName) {
      fetch(`${API_BASE}/setup/config`)
        .then(r => r.ok ? r.json() : null)
        .then(data => { if (data?.wiki_name) setWikiName(data.wiki_name); })
        .catch(() => {});
    }
  }, [open, wikiName]);

  const handleExportFull = () => {
    window.open(`${API_BASE}/export/bundle/full`, '_blank');
  };

  const handleExportTemplate = () => {
    window.open(`${API_BASE}/export/bundle/template`, '_blank');
  };

  const handleImport = () => {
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
        if (data.type === 'template') {
          sessionStorage.setItem('templateImport', JSON.stringify({
            wiki_name: data.wiki_name,
            org_name: data.org_name,
            org_description: data.org_description,
            entity_types: data.entity_types,
          }));
        }
        window.location.reload();
      } catch {
        setImportError('Import failed. Please try again.');
      } finally {
        setImportLoading(false);
      }
    };
    input.click();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      side="right"
      title={<span className="flex items-center gap-2"><Settings className="w-4 h-4 text-fg-muted" aria-hidden="true" />Settings</span>}
      footer={wikiName ? <p className="mr-auto text-xs text-fg-subtle">{wikiName}</p> : undefined}
    >
      <div className="space-y-6">
        <Section title="Appearance">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-control bg-surface-muted" role="radiogroup" aria-label="Theme">
            {THEMES.map(t => (
              <button
                key={t.value}
                role="radio"
                aria-checked={theme === t.value}
                onClick={() => onThemeChange(t.value)}
                className={`focus-ring h-8 rounded-control text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                  theme === t.value ? 'bg-accent text-white shadow-sm' : 'text-fg-muted hover:text-fg'
                }`}
              >
                {t.icon}{t.label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Knowledge base">
          <div className="-mx-3">
            <Row icon={<RefreshCw className="w-4 h-4" />} label="Reconfigure knowledge base" hint="Re-run the setup wizard: name, sections and fields." onClick={onReconfigure} />
          </div>
        </Section>

        <Section title="Export">
          <div className="-mx-3 space-y-0.5">
            <Row icon={<Download className="w-4 h-4" />} label="Export everything" hint="All pages, sources, archive and snapshots." onClick={handleExportFull} />
            <Row icon={<Download className="w-4 h-4" />} label="Export template" hint="Sections and fields only, no content." onClick={handleExportTemplate} />
          </div>
        </Section>

        <Section title="Import">
          <div className="-mx-3">
            <Row icon={importLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              label={importLoading ? 'Importing…' : 'Import a bundle'} hint="A .zip made by Export." onClick={handleImport} disabled={importLoading} />
          </div>
          {importError && <p className="text-xs text-danger-fg mt-1" role="alert">{importError}</p>}
        </Section>
      </div>
    </Dialog>
  );
};

export default SettingsDrawer;
