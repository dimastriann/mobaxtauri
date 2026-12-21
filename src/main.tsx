import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import DetachedTerminalView from './components/DetachedTerminalView';
import { Provider } from './components/ui/provider';
import { initAppTheme } from './store/useAppThemeStore';
import { initAppearancePrefs } from './store/useAppearancePrefsStore';
import './index.css';

// Apply the saved skin and layout preferences before the first paint.
initAppTheme();
initAppearancePrefs();

// Pop-out windows load the same bundle with ?detached=<sessionId>.
const detachedSessionId = new URLSearchParams(window.location.search).get('detached');

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Provider>
      {detachedSessionId ? <DetachedTerminalView sessionId={detachedSessionId} /> : <App />}
    </Provider>
  </React.StrictMode>,
);
