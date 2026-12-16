package com.atelier.pdf;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Parcelable;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

/**
 * Receives files the user opens with Atelier PDF ("Open with" / Share) and
 * copies them into the app cache so the web layer can fetch them.
 * Emits a "fileOpened" event with { path, name, mime }. The event is retained
 * until a listener is attached, so cold starts from a file are not lost.
 */
@CapacitorPlugin(name = "OpenFile")
public class OpenFilePlugin extends Plugin {

    @Override
    public void load() {
        handleIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            Parcelable extra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (extra instanceof Uri) uri = (Uri) extra;
        }
        if (uri == null) return;

        // Make sure the same intent is not processed twice (e.g. after rotation).
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);

        final Uri source = uri;
        final String mimeHint = intent.getType();
        new Thread(() -> copyAndNotify(source, mimeHint)).start();
    }

    private void copyAndNotify(Uri uri, String mimeHint) {
        try {
            ContentResolver resolver = getContext().getContentResolver();
            String name = queryDisplayName(resolver, uri);
            String mime = resolver.getType(uri);
            if (mime == null) mime = mimeHint;
            if (name == null || name.isEmpty()) {
                name = "document";
            }
            if (!name.contains(".")) {
                String ext = mime != null ? MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) : null;
                name = name + "." + (ext != null ? ext : "pdf");
            }

            File dir = new File(getContext().getCacheDir(), "opened");
            if (!dir.exists()) dir.mkdirs();
            // Clear files from earlier opens to keep the cache small.
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();

            String safeName = name.replaceAll("[\\\\/:*?\"<>|]", "_");
            File out = new File(dir, safeName);
            try (InputStream in = resolver.openInputStream(uri);
                 FileOutputStream os = new FileOutputStream(out)) {
                if (in == null) return;
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            }

            JSObject data = new JSObject();
            data.put("path", out.getAbsolutePath());
            data.put("name", name);
            data.put("mime", mime == null ? "" : mime);
            notifyListeners("fileOpened", data, true);
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("message", String.valueOf(e.getMessage()));
            notifyListeners("fileOpenError", err, true);
        }
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        if ("content".equals(uri.getScheme())) {
            try (Cursor c = resolver.query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) return c.getString(idx);
                }
            } catch (Exception ignored) {
            }
        }
        String last = uri.getLastPathSegment();
        if (last != null) {
            int slash = last.lastIndexOf('/');
            return slash >= 0 ? last.substring(slash + 1) : last;
        }
        return null;
    }
}
