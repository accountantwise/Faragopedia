import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import { Dialog, Field, Input, Button } from './ui';

interface DuplicateWorkspaceModalProps {
  sourceName: string;
  onClose: () => void;
  onConfirm: (name: string, mode: 'full' | 'template') => Promise<void>;
}

const DuplicateWorkspaceModal: React.FC<DuplicateWorkspaceModalProps> = ({
  sourceName,
  onClose,
  onConfirm,
}) => {
  const [name, setName] = useState(`Copy of ${sourceName}`);
  const [mode, setMode] = useState<'full' | 'template'>('full');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('Name is required.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await onConfirm(name.trim(), mode);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      setLoading(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!loading}
      title="Duplicate workspace"
      icon={<Copy className="w-4 h-4" />}
      iconTone="accent"
      footer={
        <>
          <Button variant="ghost" disabled={loading} onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={loading} onClick={handleSubmit}>{loading ? 'Duplicating…' : 'Duplicate'}</Button>
        </>
      }
    >
      <Field label="Name" htmlFor="ws-dup">
        <Input id="ws-dup" value={name} onChange={e => setName(e.target.value)} />
      </Field>
      <fieldset className="mt-4 grid grid-cols-2 gap-2">
        <legend className="block text-sm font-medium text-fg mb-1.5">What to copy</legend>
        {([
          ['full', 'Full copy', 'All pages, sources and content.'],
          ['template', 'Empty knowledge base', 'Folder structure only; the setup wizard configures the rest.'],
        ] as const).map(([value, label, hint]) => (
          <label
            key={value}
            className={`p-3 rounded-control border cursor-pointer transition-colors ${
              mode === value ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-muted'
            }`}
          >
            <input type="radio" name="dup-mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="sr-only" />
            <span className={`block text-sm font-medium ${mode === value ? 'text-accent-fg' : 'text-fg'}`}>{label}</span>
            <span className="block text-xs text-fg-muted mt-0.5">{hint}</span>
          </label>
        ))}
      </fieldset>
      {error && <p className="text-danger-fg text-sm mt-3" role="alert">{error}</p>}
    </Dialog>
  );
};

export default DuplicateWorkspaceModal;
