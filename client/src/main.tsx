import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import { ThemeProvider } from './theme/ThemeProvider';
import i18n from './i18n';
import './styles.css';
import './styles/typography.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error(i18n.t('common:rootMissing'));
}

createRoot(rootElement).render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
