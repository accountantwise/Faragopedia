import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Dialog, Field, Input, Button } from './ui';

interface DeleteWorkspaceModalProps {
  workspaceName: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

const DeleteWorkspaceModal: React.FC<DeleteWorkspaceModalProps> = ({
  workspaceName,
  onConfirm,
  onClose,
}) => {
  const [confirmText, setConfirmText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isMatch = confirmText === workspaceName;

  const handleSubmit = async () => {
    if (!isMatch) return;
    setLoading(true);
    setError('');
    try {
      await onConfirm();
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
      title="Delete workspace permanently"
      icon={<AlertTriangle className="w-4 h-4" />}
      iconTone="danger"
      footer={
        <>
          <Button variant="ghost" disabled={loading} onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={!isMatch} loading={loading} onClick={handleSubmit}>{loading ? 'Deleting…' : 'Delete forever'}</Button>
        </>
      }
    >
      <p className="text-sm text-fg-muted mb-4">
        This <span className="text-fg font-medium">cannot be undone</span>. All pages, sources and data in{' '}
        <span className="text-fg font-medium">{workspaceName}</span> will be deleted for good.
      </p>
      <Field label="Type the workspace name to confirm" hint={<>Type <span className="font-mono text-fg">{workspaceName}</span> exactly.</>} htmlFor="ws-delete">
        <Input
          id="ws-delete"
          value={confirmText}
          onChange={e => setConfirmText(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && isMatch && handleSubmit()}
          autoComplete="off"
        />
      </Field>
      {error && <p className="text-danger-fg text-sm mt-3" role="alert">{error}</p>}
    </Dialog>
  );
};

export default DeleteWorkspaceModal;
