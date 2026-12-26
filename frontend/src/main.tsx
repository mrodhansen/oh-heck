import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AuthProvider } from './useAuth';
import { startApiStatusWatcher } from './api/health';
import { startSyncListeners } from './offline/sync';
import { startPwaUpdateWatcher } from './pwa/update';
import { disablePageZoom } from './noZoom';
import '@fontsource-variable/dm-sans/wght.css';
import '@fontsource-variable/fraunces/wght.css';
import './styles.css';

const baseraw = import.meta.env.BASE_URL || '/';
const basename = baseraw.endsWith('/') ? baseraw.slice(0, -1) : baseraw;

disablePageZoom();
startApiStatusWatcher();
startSyncListeners();
startPwaUpdateWatcher();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basename || undefined}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
