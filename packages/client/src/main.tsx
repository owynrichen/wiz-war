import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { installErrorReporting, ReportingBoundary } from './errorReporting';

installErrorReporting();

// the Library's old effect-version picks (wiz-war-txh.9.15, now settled): clear them from this device
try {
  for (const k of Object.keys(localStorage)) if (k.startsWith('wizwar.fxVariant.')) localStorage.removeItem(k);
} catch {
  // storage blocked: nothing to clear
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReportingBoundary>
      <App />
    </ReportingBoundary>
  </StrictMode>,
);

// the card fit check (e2e/cards.mjs): only loaded when asked for
if (new URLSearchParams(location.search).has('cardcheck')) void import('./cardCheck').then((m) => Object.assign(window, { wizwarCardCheck: m }));
