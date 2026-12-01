import React from 'react';
import { Book, MessageSquare, Layers, Archive, Activity, Network, Settings } from 'lucide-react';
import WorkspaceSwitcher from './WorkspaceSwitcher';
import { IconButton, cn } from './ui';

interface SidebarProps {
  currentView: string;
  onViewChange: (view: string) => void;
  wikiName: string;
  onOpenSettings: () => void;
  workspaces: { id: string; name: string; archived?: boolean }[];
  activeWorkspaceId: string;
  onSwitchWorkspace: (id: string) => void;
  onNewWorkspace: () => void;
  onArchiveWorkspace: (id: string) => void;
  onUnarchiveWorkspace: (id: string) => void;
  onDuplicateWorkspace: (id: string, name: string, mode: 'full' | 'template') => Promise<void>;
  onDeleteWorkspace: (id: string) => Promise<void>;
  onRenameWorkspace: (id: string, name: string) => Promise<void>;
}

const Sidebar: React.FC<SidebarProps> = ({
  currentView, onViewChange, wikiName, onOpenSettings,
  workspaces, activeWorkspaceId,
  onSwitchWorkspace, onNewWorkspace,
  onArchiveWorkspace, onUnarchiveWorkspace, onDuplicateWorkspace,
  onDeleteWorkspace, onRenameWorkspace,
}) => {
  const menuItems = [
    { name: 'Wiki', label: 'Knowledge base', icon: <Book className="w-5 h-5" aria-hidden="true" /> },
    { name: 'Sources', label: 'Sources', icon: <Layers className="w-5 h-5" aria-hidden="true" /> },
    { name: 'Chat', label: 'Chat', icon: <MessageSquare className="w-5 h-5" aria-hidden="true" /> },
    { name: 'Links', label: 'Links', icon: <Network className="w-5 h-5" aria-hidden="true" /> },
    { name: 'Archive', label: 'Archive', icon: <Archive className="w-5 h-5" aria-hidden="true" /> },
    { name: 'Lint', label: 'Lint', icon: <Activity className="w-5 h-5" aria-hidden="true" /> },
  ];

  return (
    <div className="flex flex-col h-screen w-64 bg-gray-800 text-white">
      <WorkspaceSwitcher
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        onSwitch={onSwitchWorkspace}
        onNewWorkspace={onNewWorkspace}
        onArchive={onArchiveWorkspace}
        onUnarchive={onUnarchiveWorkspace}
        onDuplicate={onDuplicateWorkspace}
        onDelete={onDeleteWorkspace}
        onRename={onRenameWorkspace}
      />

      <nav className="flex-grow px-3 py-3" aria-label="Main">
        <ul className="space-y-0.5">
          {menuItems.map((item) => {
            const active = currentView === item.name;
            return (
              <li key={item.name}>
                <button
                  onClick={() => onViewChange(item.name)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'focus-ring w-full h-9 px-3 rounded-control flex items-center gap-3 text-sm font-medium transition-colors',
                    active ? 'bg-blue-600 text-white' : 'text-gray-300 hover:bg-gray-700/70 hover:text-white',
                  )}
                >
                  <span className={active ? 'text-white' : 'text-gray-400'}>{item.icon}</span>
                  {item.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="px-3 py-2 border-t border-gray-700 flex items-center justify-between gap-2">
        <p className="px-1 text-xs text-gray-500 truncate">
          {wikiName} <span className="text-gray-600">· v0.2.0</span>
        </p>
        <IconButton
          label="Settings"
          variant="onDark"
          tooltipSide="top"
          onClick={onOpenSettings}
          icon={<Settings className="w-5 h-5" />}
        />
      </div>
    </div>
  );
};

export default Sidebar;
