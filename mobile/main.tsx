import {createRoot} from 'react-dom/client';
import App from '../src/App.tsx';
import '../src/index.css';
import './mobile.css';
import MobileShell from './MobileShell.tsx';
import {installNativeDownloads} from './nativeDownload.ts';

// Android entry. The base app (src/) is used unchanged; everything phone-specific
// lives in this folder: a stylesheet, a bottom navigation shell and native file saving.
installNativeDownloads();

createRoot(document.getElementById('root')!).render(<App />);
createRoot(document.getElementById('mobile-root')!).render(<MobileShell />);
