// Entry point: styles, the game canvas and the Preact UI root (see src/ui/app.tsx).
import './styles/main.css';
import { startApp } from './ui/app';

startApp(document.getElementById('world') as HTMLCanvasElement, document.getElementById('ui')!);
