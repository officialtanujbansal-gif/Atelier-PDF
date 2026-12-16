/**
 * Base URL of the hosted Atelier PDF server (the one running server.ts).
 *
 * - Web / AI Studio deployment: leave VITE_API_BASE_URL unset, requests go to the same origin.
 * - Windows (Electron) and Android (Capacitor) builds have no bundled server, so set
 *   VITE_API_BASE_URL at build time to your deployed server (e.g. https://your-app.run.app)
 *   to keep "Ask Gemini" working. The Gemini API key stays on that server, never in the app.
 */
export const API_BASE: string = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(
  /\/+$/,
  '',
);

export const apiUrl = (path: string): string => `${API_BASE}${path}`;
