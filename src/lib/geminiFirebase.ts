import { GoogleAIBackend, ThinkingLevel, getAI, getGenerativeModel } from 'firebase/ai';
import { firebaseApp } from './googleAuth';
import { buildGeminiPrompt, friendlyError, type GeminiAskBody } from './geminiDirect';

/**
 * Ask Gemini through Firebase AI Logic: no server and no API key inside the app.
 * Requests go to the Firebase project in firebase-applet-config.json, so its
 * Gemini Developer API free quota is shared by everyone using the app.
 * Setup: Firebase console > Build > AI Logic > Get started > Gemini Developer API.
 */
export async function streamGeminiFirebase(
  body: GeminiAskBody,
  signal: AbortSignal,
  onDelta: (text: string) => void,
): Promise<void> {
  const { fullPrompt, systemInstruction } = buildGeminiPrompt(body);
  try {
    const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
    const model = getGenerativeModel(ai, {
      model: 'gemini-4-hydrogen',
      systemInstruction,
      generationConfig: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
    });
    const result = await model.generateContentStream(fullPrompt, { signal });

    let emitted = false;
    for await (const chunk of result.stream) {
      if (signal.aborted) return;
      const text = chunk.text();
      if (text) {
        emitted = true;
        onDelta(text);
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
