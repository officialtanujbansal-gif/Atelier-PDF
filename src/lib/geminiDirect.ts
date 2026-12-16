import { Capacitor } from '@capacitor/core';
import { GoogleGenAI } from '@google/genai';
import { API_BASE } from './apiBase';

/**
 * Ask Gemini without a server.
 *
 * The Windows (Electron) and Android (Capacitor) apps have no bundled backend and the
 * author's API key must never ship inside an app. When no VITE_API_BASE_URL is set,
 * each person adds their own free Gemini API key (from their Google account at
 * https://aistudio.google.com/apikey). It is stored only on their device and sent
 * straight to Google. The web version keeps using the server in server.ts.
 */

const KEY_STORAGE = 'atelier_pdf_gemini_api_key_v1';

export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey';

export function isNativeApp(): boolean {
  return Boolean(window.atelierNative) || Capacitor.isNativePlatform();
}

/** True when this build should call Gemini directly with the user's own key. */
export const useDirectGemini = (): boolean => isNativeApp() && !API_BASE;

export function getStoredGeminiKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveGeminiKey(key: string): void {
  try {
    localStorage.setItem(KEY_STORAGE, key.trim());
  } catch {
    // Storage unavailable: the key lives only for this session via the caller's state.
  }
}

export function clearGeminiKey(): void {
  try {
    localStorage.removeItem(KEY_STORAGE);
  } catch {
    // ignore
  }
}

export interface GeminiAskBody {
  question: string;
  docName: string;
  currentPage: number | null;
  totalPages: number | null;
  activeSection: string;
  outlineSummary: string;
  pageText: string;
  docExcerpt: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export function buildGeminiPrompt(body: GeminiAskBody): { fullPrompt: string; systemInstruction: string } {
  const contextSections: string[] = [];
  if (body.docName) {
    contextSections.push(
      `Open PDF: "${body.docName.slice(0, 180)}"${
        body.currentPage && body.totalPages
          ? ` (Viewing page ${body.currentPage} of ${body.totalPages})`
          : ''
      }`,
    );
  }
  if (body.activeSection) contextSections.push(`Active section: ${body.activeSection.slice(0, 200)}`);
  if (body.outlineSummary) {
    contextSections.push(`Detected sections / outline:\n${body.outlineSummary.slice(0, 2500)}`);
  }
  if (body.pageText) {
    contextSections.push(
      `Current page text (Page ${body.currentPage ?? 1}):\n${body.pageText.slice(0, 9000)}`,
    );
  }
  if (body.docExcerpt) {
    contextSections.push(`Surrounding document text excerpt:\n${body.docExcerpt.slice(0, 14000)}`);
  }

  const history = body.history.slice(-8).map((m) => ({ role: m.role, text: m.text.slice(0, 2500) }));
  const historyText =
    history.length > 0
      ? `Previous conversation:\n${history
          .map((m) => `${m.role === 'user' ? 'User' : 'Gemini'}: ${m.text}`)
          .join('\n\n')}`
      : '';

  const fullPrompt = [
    contextSections.length > 0 ? contextSections.join('\n\n') : 'No PDF document is currently open.',
    historyText,
    `User question: ${body.question}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

  const systemInstruction =
    'You are Ask Gemini inside Atelier PDF, a concise, accurate reading and research assistant. ' +
    'Ground your answers in the provided PDF page, section, and document text whenever available. ' +
    'Cite page numbers like [Page 3] when referencing specific passages so the reader can jump directly to them. ' +
    'Use crisp formatting with short paragraphs or bullet points and keep answers focused and practical.';

  return { fullPrompt, systemInstruction };
}

export function friendlyError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return new Error('Gemini rejected the request. If you use your own key, check it or paste a new one with "Change key". Otherwise Firebase AI Logic may not be enabled for this project yet.');
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new Error('The free Gemini limit was reached. Wait a moment and try again, or add your own key with "Use own key".');
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return new Error('Could not reach Gemini. Check your internet connection.');
  }
  return new Error(raw || 'Unable to reach Gemini right now. Please try again.');
}

export async function streamGeminiDirect(
  body: GeminiAskBody,
  apiKey: string,
  signal: AbortSignal,
  onDelta: (text: string) => void,
): Promise<void> {
  const { fullPrompt, systemInstruction } = buildGeminiPrompt(body);

  try {
    const ai = new GoogleGenAI({ apiKey });
    const stream = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: fullPrompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      stream: true,
      store: false,
    });

    let emitted = false;
    for await (const event of stream) {
      if (signal.aborted) return;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        emitted = true;
        onDelta(event.delta.text);
      }
    }
    if (!emitted && !signal.aborted) {
      throw new Error('Gemini returned an empty response. Please try rephrasing your question.');
    }
  } catch (err) {
    if (signal.aborted) return;
    throw friendlyError(err);
  }
}
