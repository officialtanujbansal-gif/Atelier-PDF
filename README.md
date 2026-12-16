# Atelier PDF

Minimalist PDF reader, editor and studio notepad.

## Download

| Platform | Download |
| --- | --- |
| Windows installer (recommended) | [Atelier-PDF-Setup.exe](https://github.com/officialtanujbansal-gif/Atelier-PDF/releases/latest/download/Atelier-PDF-Setup.exe) |
| Windows portable (no install) | [Atelier-PDF-Portable.exe](https://github.com/officialtanujbansal-gif/Atelier-PDF/releases/latest/download/Atelier-PDF-Portable.exe) |
| Android | [Atelier-PDF-android.apk](https://github.com/officialtanujbansal-gif/Atelier-PDF/releases/latest/download/Atelier-PDF-android.apk) |

All releases: https://github.com/officialtanujbansal-gif/Atelier-PDF/releases

These links work once a release exists: push a tag like `v1.0.0` and the build workflow attaches the files automatically.
On Android, allow "install unknown apps" for your browser/file manager to install the APK.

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

**Ask Gemini in the apps** needs no server and no key from you. It uses Firebase AI Logic with the Firebase project
in `firebase-applet-config.json`, so enable it once: Firebase console → Build → AI Logic → Get started → Gemini Developer API
(free, no billing). Everyone using the apps shares that project's free Gemini quota. Anyone who hits the limit can tap
**Use own key** in the Ask Gemini panel and paste their own free key from https://aistudio.google.com/apikey
(stored only on their device). The web version keeps using the server and `GEMINI_API_KEY`.

### Get the installers (easiest)

Push a tag such as `v1.0.0`, or run **Actions → Build Windows and Android apps → Run workflow**.
The `.exe` installer / portable build and the Android `.apk` appear as run artifacts
(and on the GitHub release when triggered by a tag).

### Build locally

Windows (run on Windows): `bun run electron:build` → `release/Atelier-PDF-Setup.exe`

Android (needs JDK 21 and the Android SDK, Capacitor CLI needs Node 24): `bun run android:apk`
→ `android/app/build/outputs/apk/debug/app-debug.apk`. Enable "install unknown apps" to sideload it.

Try the desktop shell without packaging: `bun run electron:dev`.

### Notes
- Google Drive sign-in uses a Firebase popup, which may not work from the app shells (their origins are not Firebase-authorized web domains). Opening and editing local files, the library, notes and Ask Gemini work without signing in.
- The debug-signed APK installs fine for personal use. For Play Store, create a release keystore and build `assembleRelease`.
- The Windows installer is unsigned, so SmartScreen may warn on first run.
