import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// the card fit check (e2e/cards.mjs): only loaded when asked for
if (new URLSearchParams(location.search).has('cardcheck')) void import('./cardCheck').then((m) => Object.assign(window, { wizwarCardCheck: m }));
