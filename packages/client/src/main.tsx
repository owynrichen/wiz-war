import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { installErrorReporting, ReportingBoundary } from './errorReporting';
import { setMissingKeyHandler } from './i18n';
import { installTelemetry, warn } from './telemetry';

installErrorReporting();
setMissingKeyHandler((key) => warn('wizwar.client.i18n.missing_key', 'Missing interface text', { 'wizwar.i18n.key': key }));
// the OpenTelemetry SDK loads after the first paint, and not at all when the player opted out
installTelemetry();

// the Library's old effect-version picks (wiz-war-txh.9.15, now settled): clear them from this device
try {
  for (const k of Object.keys(localStorage)) if (k.startsWith('wizwar.fxVariant.')) localStorage.removeItem(k);
} catch {
  // storage blocked: nothing to clear
}

// the style page (specs/007-ui-redesign FR-010): ?ui=gallery, loaded only when asked for
const Gallery = new URLSearchParams(location.search).get('ui') === 'gallery' ? lazy(() => import('./ui/Gallery')) : null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReportingBoundary>
      {Gallery ? (
        <Suspense fallback={null}>
          <Gallery />
        </Suspense>
      ) : (
        <App />
      )}
    </ReportingBoundary>
  </StrictMode>,
);

// the card fit check (e2e/cards.mjs): only loaded when asked for
if (new URLSearchParams(location.search).has('cardcheck')) void import('./cardCheck').then((m) => Object.assign(window, { wizwarCardCheck: m }));
