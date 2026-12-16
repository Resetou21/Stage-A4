import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '@generated/App';
import { HubErrorBoundary } from './components/HubErrorBoundary';
import './index.css';
import '@generated/theme-tokens.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <HubErrorBoundary hubName="Hub Responsables de Secteur">
    <App />
  </HubErrorBoundary>
);

