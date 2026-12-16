import {Capacitor} from '@capacitor/core';
import {Directory, Filesystem} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';

/**
 * Android WebViews ignore <a download> for blob URLs, so "Save to PC", note exports and
 * sketch exports would silently do nothing. The base app triggers every download with
 * `a.click()` on an anchor that has a `download` name and a blob: href, so we intercept
 * exactly that and hand the file to Android's share sheet ("Save to Drive / Files / send").
 */
export function installNativeDownloads(): void {
  if (!Capacitor.isNativePlatform()) return;

  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function patchedClick(this: HTMLAnchorElement) {
    if (this.download && this.href.startsWith('blob:')) {
      void saveBlobUrl(this.href, this.download);
      return;
    }
    originalClick.call(this);
  };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
  });
}

async function saveBlobUrl(url: string, fileName: string): Promise<void> {
  try {
    const blob = await (await fetch(url)).blob();
    const safeName = fileName.replace(/[\\/:*?"<>|]/g, '_').trim() || 'document';
    const written = await Filesystem.writeFile({
      path: `exports/${safeName}`,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({title: safeName, files: [written.uri], dialogTitle: 'Save or share'});
  } catch (err) {
    // Closing the share sheet rejects with "Share canceled"; that is not an error for the user.
    const message = err instanceof Error ? err.message : String(err);
    if (!/cancel/i.test(message)) console.error('Could not save file', err);
  }
}
