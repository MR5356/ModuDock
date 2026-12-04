import { createRoot } from 'react-dom/client';
import App from './App';
import { WebAppShell } from './components/WebAppShell';
import './styles.css';

const shell = window.moduDockWebShell;
if (shell) document.documentElement.classList.add('web-overlay');
createRoot(document.getElementById('root')!).render(shell ? <WebAppShell {...shell} /> : <App />);
