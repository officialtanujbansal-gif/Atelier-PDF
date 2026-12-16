# Atelier PDF

Minimalist PDF reader, editor and studio notepad.

## Web / AI Studio

```
bun install
bun run dev        # http://localhost:3000
```

Set `GEMINI_API_KEY` in `.env` for "Ask Gemini".

## Windows and Android apps

The same web app is packaged with Electron (Windows) and Capacitor (Android).
Both register Atelier PDF as a handler for PDFs (plus DOCX, TXT, MD, images on Android), so it
shows up in **Open with** / the share sheet, and the chosen file opens straight in the reader.

"Ask Gemini" needs your server (`server.ts`) because the API key must not ship inside an app.
Deploy it somewhere, then build the apps with `VITE_API_BASE_URL=https://your-server.example`.
If you serve the apps from a custom origin, list extra origins in `ALLOWED_ORIGINS` (comma separated) on the server.

### Get the installers (easiest)

Push a tag such as `v1.0.0`, or run **Actions → Build Windows and Android apps → Run workflow**.
The `.exe` installer / portable build and the Android `.apk` appear as run artifacts
(and on the GitHub release when triggered by a tag).

### Build locally

Windows (run on Windows): `bun run electron:build` → `release/Atelier-PDF-1.0.0-x64-nsis.exe`

Android (needs JDK 21 and the Android SDK, Capacitor CLI needs Node 24): `bun run android:apk`
→ `android/app/build/outputs/apk/debug/app-debug.apk`. Enable "install unknown apps" to sideload it.

Try the desktop shell without packaging: `bun run electron:dev`.

### Notes
- Google Drive sign-in uses a Firebase popup, which may not work from the app shells (their origins are not Firebase-authorized web domains). Opening and editing local files, the library, notes and Ask Gemini work without signing in.
- The debug-signed APK installs fine for personal use. For Play Store, create a release keystore and build `assembleRelease`.
- The Windows installer is unsigned, so SmartScreen may warn on first run.
