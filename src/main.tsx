import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { useStore } from './state/store';
import { engine } from './engine/Engine';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);

// Handle for automated browser tests in development builds.
if (import.meta.env.DEV) {
  Object.assign(window, { __mf: { store: useStore, get engine() { return engine; } } });
}
