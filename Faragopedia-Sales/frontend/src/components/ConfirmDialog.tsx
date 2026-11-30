import React from 'react';
import { AlertTriangle, CheckCheck } from 'lucide-react';
import { Dialog, Button } from './ui';

type Props = {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmLabel?: string;
  title?: string;
  /** 'danger' for destructive actions (archive, delete); 'primary' for the rest. */
  tone?: 'danger' | 'primary';
};

const ConfirmDialog: React.FC<Props> = ({ message, onConfirm, onCancel, confirmLabel = 'Confirm', title, tone = 'danger' }) => (
  <Dialog
    open
    onClose={onCancel}
    size="sm"
    title={title ?? 'Are you sure?'}
    icon={tone === 'danger' ? <AlertTriangle className="w-4 h-4" /> : <CheckCheck className="w-4 h-4" />}
    iconTone={tone === 'danger' ? 'danger' : 'accent'}
    footer={
      <>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} data-autofocus>{confirmLabel}</Button>
      </>
    }
  >
    <p className="text-sm text-fg-muted leading-relaxed">{message}</p>
  </Dialog>
);

export default ConfirmDialog;
