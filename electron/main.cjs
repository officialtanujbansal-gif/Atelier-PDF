const { app, BrowserWindow, ipcMain, protocol, net, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const SUPPORTED = new Set([
  '.pdf', '.docx', '.txt', '.md', '.markdown', '.rtf', '.html', '.htm',
  '.csv', '.json', '.png', '.jpg', '.jpeg', '.webp',
]);

// Serve the built web app from a stable, secure origin (app://atelier) so that
// IndexedDB storage, service workers and pdf.js workers behave like on the web.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

let mainWindow = null;
let rendererReady = false;
const pendingFiles = [];

function extractFilePaths(argv) {
  // In dev (`electron .`) argv[1] is the app path; packaged apps start at argv[1] too.
  return argv
    .slice(1)
    .filter((a) => !a.startsWith('-'))
    .filter((a) => SUPPORTED.has(path.extname(a).toLowerCase()))
    .filter((a) => {
      try {
        return fs.statSync(a).isFile();
      } catch {
        return false;
      }
    });
}

function queueFile(filePath) {
  try {
    const data = fs.readFileSync(filePath);
    const payload = { name: path.basename(filePath), data };
    if (mainWindow && rendererReady) {
      mainWindow.webContents.send('atelier:open-file', payload);
    } else {
      pendingFiles.push(payload);
    }
  } catch (err) {
    console.error('Could not read', filePath, err);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 900,
    minHeight: 600,
    title: 'Atelier PDF',
    icon: path.join(__dirname, '..', 'packaging', 'icon.png'),
    backgroundColor: '#F7F8FA',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  rendererReady = false;
  mainWindow.loadURL(process.env.ATELIER_DEV_URL || 'app://atelier/index.html');

  // Google sign-in opens a popup; keep everything else in the user's browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const host = new URL(url).hostname;
    const isAuthPopup =
      host.endsWith('google.com') || host.endsWith('firebaseapp.com') || host.endsWith('googleapis.com');
    if (isAuthPopup) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 520, height: 700 } };
    }
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    rendererReady = false;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  // Opening another file while the app is already running lands here.
  app.on('second-instance', (_event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    extractFilePaths(argv).forEach(queueFile);
  });

  // macOS / future-proofing
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    queueFile(filePath);
  });

  ipcMain.on('atelier:renderer-ready', () => {
    rendererReady = true;
    while (pendingFiles.length && mainWindow) {
      mainWindow.webContents.send('atelier:open-file', pendingFiles.shift());
    }
  });

  app.whenReady().then(() => {
    const distDir = path.join(__dirname, '..', 'dist');
    protocol.handle('app', (request) => {
      const { pathname } = new URL(request.url);
      let rel = decodeURIComponent(pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const target = path.normalize(path.join(distDir, rel));
      if (!target.startsWith(distDir)) {
        return new Response('Forbidden', { status: 403 });
      }
      const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(distDir, 'index.html');
      return net.fetch(pathToFileURL(file).toString());
    });

    createWindow();
    extractFilePaths(process.argv).forEach(queueFile);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
