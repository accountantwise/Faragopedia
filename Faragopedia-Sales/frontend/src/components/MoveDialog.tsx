import React, { useState } from 'react';
import { MoveRight } from 'lucide-react';
import { Dialog, Button } from './ui';

type Props = {
  selectedCount: number;
  /** The wiki's real sections ({folder: {name}}), from WikiView's entityTypes. */
  destinations: Record<string, { name?: string }>;
  initialDestination?: string;
  onConfirm: (destination: string) => void;
  onClose: () => void;
};

// Bulk move. Used to offer a hard-coded list (clients, contacts, photographers,
// productions, prospects) that did not match the live wiki's sections.
const MoveDialog: React.FC<Props> = ({ selectedCount, destinations, initialDestination, onConfirm, onClose }) => {
  const keys = Object.keys(destinations);
  const [destination, setDestination] = useState<string>(
    initialDestination && keys.includes(initialDestination) ? initialDestination : keys[0] ?? '',
  );
  const label = `${selectedCount} page${selectedCount !== 1 ? 's' : ''}`;

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`Move ${label}`}
      description="Choose the section to move them to."
      icon={<MoveRight className="w-4 h-4" />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!destination} onClick={() => onConfirm(destination)} icon={<MoveRight className="w-4 h-4" />}>
            Move {label}
          </Button>
        </>
      }
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">Destination section</legend>
        {keys.map((key) => (
          <label
            key={key}
            className={`flex items-center gap-3 px-3 h-10 rounded-control cursor-pointer border transition-colors text-sm ${
              destination === key ? 'border-accent bg-accent-soft text-accent-fg font-medium' : 'border-line hover:bg-surface-muted text-fg'
            }`}
          >
            <input type="radio" name="destination" value={key} checked={destination === key} onChange={() => setDestination(key)} className="accent-blue-600" />
            {destinations[key]?.name || key}
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
};

export default MoveDialog;
