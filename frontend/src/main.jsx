import '@fontsource-variable/anek-latin/standard.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/kit.css';
import './styles/parts.css';
import './styles/shell.css';
import './styles/student.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
