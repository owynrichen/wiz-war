import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { EnvBanner } from './EnvBanner';
import './styles.css';
import { installErrorReporting, ReportingBoundary } from './errorReporting';
import { captureConsole } from './diagnostics';
import { setMissingKeyHandler } from './i18n';
import { installTelemetry, warn, watchSettings } from './telemetry';
import { getSetting, settings, type SettingKey } from './settings';
import { installAudio } from './audio';
import { setSettingsSource } from './audio/audioSettings';
import { registerServiceWorker } from './offline/pwa';
import { OFFLINE_MODE } from './offline/mode';
import { watchForUpdates } from './appUpdate';

captureConsole();
installErrorReporting();
setMissingKeyHandler((key) => warn('wizwar.client.i18n.missing_key', 'Missing interface text', { 'wizwar.i18n.key': key }));
// the OpenTelemetry SDK loads after the first paint, and not at all when the player opted out
installTelemetry();
// the service worker for offline play and the install prompt (specs/017-offline-play)
registerServiceWorker();
// a tab left open across a deploy: a new build on the server, or a code chunk it no longer has (wiz-war-ew3u)
watchForUpdates({ poll: !OFFLINE_MODE });
// problem reports and telemetry made offline go out once the device is online again
window.addEventListener('load', () => void import('./offline/outbox').then((m) => m.installOutbox()), { once: true });
// load the settings first: moves the old scattered keys in (and clears the old effect-version picks) once
settings();
watchSettings();
// the audio buses read their volumes and mutes from the settings store (audio.<bus>, audio.<bus>Muted)
setSettingsSource({ get: (k) => getSetting(k as SettingKey), subscribe: (fn) => settings().subscribe(fn) });
// the audio engine loads on the first gesture (autoplay policy), never with the first paint; the saved volumes are
// wired in above, so the first sound already plays at them
installAudio();

// the style page (specs/007-ui-redesign FR-010): ?ui=gallery, loaded only when asked for
const Gallery = new URLSearchParams(location.search).get('ui') === 'gallery' ? lazy(() => import('./ui/Gallery')) : null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EnvBanner />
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
