import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { Dialog, Field, Input, Button } from './ui';

interface RenameWorkspaceModalProps {
  currentName: string;
  onConfirm: (name: string) => Promise<void>;
  onClose: () => void;
}

const RenameWorkspaceModal: React.FC<RenameWorkspaceModalProps> = ({
  currentName,
  onConfirm,
  onClose,
}) => {
  const [name, setName] = useState(currentName);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isValid = name.trim().length > 0 && name.trim() !== currentName;

  const handleSubmit = async () => {
    if (!isValid) return;
    setLoading(true);
    setError('');
    try {
      await onConfirm(name.trim());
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
      title="Rename workspace"
      icon={<Pencil className="w-4 h-4" />}
      iconTone="accent"
      footer={
        <>
          <Button variant="ghost" disabled={loading} onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!isValid} loading={loading} onClick={handleSubmit}>{loading ? 'Renaming…' : 'Rename'}</Button>
        </>
      }
    >
      <Field label="Workspace name" htmlFor="ws-rename">
        <Input
          id="ws-rename"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && isValid && handleSubmit()}
        />
      </Field>
      {error && <p className="text-danger-fg text-sm mt-3" role="alert">{error}</p>}
    </Dialog>
  );
};

export default RenameWorkspaceModal;
