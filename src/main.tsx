import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyTheme, getStoredThemeMode } from './utils/theme.js';

// Apply saved or system theme immediately before initial render to prevent flash
applyTheme(getStoredThemeMode());

createRoot(document.getElementById('root')!).render(<App />);
