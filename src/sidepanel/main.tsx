import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/tokens.css';
import '../popup/popup.css';
import { App } from '../popup/App';

document.body.classList.add('surface-sidepanel');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App surface="sidepanel" />
  </StrictMode>,
);
