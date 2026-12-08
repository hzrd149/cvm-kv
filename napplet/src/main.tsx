import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { runtimeHasDomain } from './domain-availability.js';
import { installTheme } from './theme.js';
import { App } from './ui/App';
import './styles.css';

// The shell's colors when it offers NAP-THEME; otherwise styles.css follows the system setting.
const close = installTheme(runtimeHasDomain('theme'));
window.addEventListener('pagehide', close, { once: true });
createRoot(document.querySelector('#app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
