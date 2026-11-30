import React, { useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';

interface ErrorToastProps {
  message: string;
  onDismiss: () => void;
}

const ErrorToast: React.FC<ErrorToastProps> = ({ message, onDismiss }) => {
  useEffect(() => {
    const timer = setTimeout(onDismiss, 5000);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);

  return (
    <div
      role="alert"
      className="fixed bottom-4 right-4 z-50 bg-red-100 border border-red-400 text-red-700 dark:bg-red-950 dark:border-red-800 dark:text-red-300 pl-3 pr-1.5 py-2 rounded-surface flex items-center gap-2.5 shadow-lg max-w-sm"
    >
      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span className="text-sm">{message}</span>
      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        className="focus-ring ml-auto shrink-0 w-7 h-7 rounded-control flex items-center justify-center text-red-700 hover:text-red-900 hover:bg-red-200 dark:text-red-300 dark:hover:text-red-100 dark:hover:bg-red-900/60 transition-colors"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};

export default ErrorToast;
