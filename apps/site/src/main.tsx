import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LeakLab } from './pages/LeakLab';
import './theme.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LeakLab />
  </StrictMode>,
);
