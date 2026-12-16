import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/**
 * Bridges "Open with" / double-click / Share events from the native shells
 * (Electron on Windows, Capacitor on Android) into the web app.
 * In a normal browser this is a no-op.
 */

interface ElectronOpenedFile {
  name: string;
  data: ArrayBuffer | Uint8Array;
}

interface AtelierElectronApi {
  onOpenFile: (cb: (file: ElectronOpenedFile) => void) => () => void;
  ready: () => void;
}

declare global {
  interface Window {
    atelierNative?: AtelierElectronApi;
  }
}

interface OpenFilePlugin {
  addListener(
    eventName: 'fileOpened',
    cb: (data: { path: string; name: string; mime: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'fileOpenError',
    cb: (data: { message: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const OpenFile = registerPlugin<OpenFilePlugin>('OpenFile');

export function subscribeToNativeFiles(
  onFile: (file: File) => void,
  onError?: (message: string) => void,
): () => void {
  // Windows / Electron
  if (window.atelierNative) {
    const unsubscribe = window.atelierNative.onOpenFile(({ name, data }) => {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      onFile(new File([bytes as BlobPart], name));
    });
    window.atelierNative.ready();
    return unsubscribe;
  }

  // Android / Capacitor
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    let cancelled = false;
    const handles: PluginListenerHandle[] = [];

    OpenFile.addListener('fileOpened', async ({ path, name, mime }) => {
      try {
        const res = await fetch(Capacitor.convertFileSrc(path));
        if (!res.ok) throw new Error(`Could not read the shared file (${res.status}).`);
        const blob = await res.blob();
        onFile(new File([blob], name, { type: mime || blob.type }));
      } catch (err) {
        onError?.(err instanceof Error ? err.message : 'Could not open the shared file.');
      }
    }).then((h) => {
      if (cancelled) void h.remove();
      else handles.push(h);
    });

    OpenFile.addListener('fileOpenError', ({ message }) => {
      onError?.(`Could not open the file: ${message}`);
    }).then((h) => {
      if (cancelled) void h.remove();
      else handles.push(h);
    });

    return () => {
      cancelled = true;
      handles.forEach((h) => void h.remove());
    };
  }

  return () => {};
}
