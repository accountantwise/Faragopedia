import React from 'react'
import ReactDOM from 'react-dom/client'
import { LucideProvider } from 'lucide-react'
import App from './App'
import './index.css'
import { OperationToastProvider } from './OperationToastContext'

// Dev builds only: /?ui shows every shared component in light and dark (ADR 0013).
// The DEV check is compile-time, so the gallery is not in the production bundle.
const UIGallery = import.meta.env.DEV && new URLSearchParams(window.location.search).has('ui')
  ? React.lazy(() => import('./components/ui/UIGallery'))
  : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* One stroke width for every icon; a prop on an icon still overrides it. */}
    <LucideProvider strokeWidth={1.75}>
      {UIGallery ? (
        <React.Suspense fallback={null}><UIGallery /></React.Suspense>
      ) : (
        <OperationToastProvider>
          <App />
        </OperationToastProvider>
      )}
    </LucideProvider>
  </React.StrictMode>,
)
