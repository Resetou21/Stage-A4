import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '@generated/App';
import { HubErrorBoundary } from './components/HubErrorBoundary';
import './index.css';
import '@generated/theme-tokens.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HubErrorBoundary hubName="Hub Direction & Flotte">
      <App />
    </HubErrorBoundary>
  </React.StrictMode>
);
