import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';
import './landing.css';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el contenedor de la aplicación.');

// RouteEffects owns scroll placement, including reloads; prevent a late browser restoration.
window.history.scrollRestoration = 'manual';
// A full landing load starts at the hero, even if the previous session left a fragment.
// Do this before BrowserRouter reads the URL, so it cannot schedule a later anchor scroll.
if (window.location.pathname === '/' && window.location.hash) {
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + window.location.search,
  );
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
