import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function classifyGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('api key not valid') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'Gemini API key was rejected. Please verify or select a valid key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Gemini rate limit or quota reached. Please wait a moment or check your API key tier in Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: raw || 'Unable to reach Gemini right now. Please try again.',
  };
}

interface ChatHistoryEntry {
  role: 'user' | 'assistant';
  text: string;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // The Windows (Electron) and Android (Capacitor) apps call this server from their own origins.
  const allowedOrigins = new Set([
    'app://atelier',
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    ...(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  ]);
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/gemini/ask', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error:
          'Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      question?: unknown;
      docName?: unknown;
      currentPage?: unknown;
      totalPages?: unknown;
      activeSection?: unknown;
      outlineSummary?: unknown;
      pageText?: unknown;
      docExcerpt?: unknown;
      history?: unknown;
    };

    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Please enter a question for Gemini.' });
      return;
    }

    const docName = typeof body.docName === 'string' ? body.docName.slice(0, 180) : '';
    const currentPage =
      typeof body.currentPage === 'number' && Number.isFinite(body.currentPage)
        ? Math.max(1, Math.floor(body.currentPage))
        : null;
    const totalPages =
      typeof body.totalPages === 'number' && Number.isFinite(body.totalPages)
        ? Math.max(1, Math.floor(body.totalPages))
        : null;
    const activeSection =
      typeof body.activeSection === 'string' ? body.activeSection.slice(0, 200) : '';
    const outlineSummary =
      typeof body.outlineSummary === 'string' ? body.outlineSummary.slice(0, 2500) : '';
    const pageText = typeof body.pageText === 'string' ? body.pageText.slice(0, 9000) : '';
    const docExcerpt = typeof body.docExcerpt === 'string' ? body.docExcerpt.slice(0, 14000) : '';

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const safeHistory: ChatHistoryEntry[] = rawHistory
      .filter(
        (item): item is ChatHistoryEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          ((item as ChatHistoryEntry).role === 'user' ||
            (item as ChatHistoryEntry).role === 'assistant') &&
          typeof (item as ChatHistoryEntry).text === 'string',
      )
      .slice(-8)
      .map((item) => ({
        role: item.role,
        text: item.text.slice(0, 2500),
      }));

    const contextSections: string[] = [];
    if (docName) {
      contextSections.push(
        `Open PDF: "${docName}"${
          currentPage && totalPages ? ` (Viewing page ${currentPage} of ${totalPages})` : ''
        }`,
      );
    }
    if (activeSection) {
      contextSections.push(`Active section: ${activeSection}`);
    }
    if (outlineSummary) {
      contextSections.push(`Detected sections / outline:\n${outlineSummary}`);
    }
    if (pageText) {
      contextSections.push(`Current page text (Page ${currentPage ?? 1}):\n${pageText}`);
    }
    if (docExcerpt) {
      contextSections.push(`Surrounding document text excerpt:\n${docExcerpt}`);
    }

    const historyText =
      safeHistory.length > 0
        ? `Previous conversation:\n${safeHistory
            .map((m) => `${m.role === 'user' ? 'User' : 'Gemini'}: ${m.text}`)
            .join('\n\n')}`
        : '';

    const fullPrompt = [
      contextSections.length > 0 ? contextSections.join('\n\n') : 'No PDF document is currently open.',
      historyText,
      `User question: ${question}`,
    ]
      .filter(Boolean)
      .join('\n\n---\n\n');

    const systemInstruction =
      'You are Ask Gemini inside Atelier PDF, a concise, accurate reading and research assistant. ' +
      'Ground your answers in the provided PDF page, section, and document text whenever available. ' +
      'Cite page numbers like [Page 3] when referencing specific passages so the reader can jump directly to them. ' +
      'Use crisp formatting with short paragraphs or bullet points and keep answers focused and practical.';

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
        abortController.abort();
      }
    });

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded && !clientDisconnected) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !clientDisconnected) {
        res.write(': ping\n\n');
      }
    }, 3500);

    const isRetryableModelFailure = (err: unknown): boolean => {
      const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
      return (
        raw.includes('503') ||
        raw.includes('500') ||
        raw.includes('429') ||
        raw.includes('unavailable') ||
        raw.includes('high demand') ||
        raw.includes('overloaded') ||
        raw.includes('resource_exhausted') ||
        raw.includes('timeout') ||
        raw.includes('timed out')
      );
    };

    const runModelStream = async (model: string, fastFail: boolean): Promise<boolean> => {
      const params =
        model === 'gemini-4-hydrogen'
          ? {
              model,
              input: fullPrompt,
              system_instruction: systemInstruction,
              generation_config: { thinking_level: 'low' as const },
              stream: true as const,
              store: false,
            }
          : {
              model,
              input: fullPrompt,
              system_instruction: systemInstruction,
              stream: true as const,
              store: false,
            };

      const stream = await ai.interactions.create(params, {
        signal: abortController.signal,
        timeout_ms: fastFail ? 9000 : 30000,
        ...(fastFail ? { retries: { strategy: 'none' as const } } : {}),
      });

      let emittedText = false;
      for await (const rawEvent of stream) {
        if (clientDisconnected) break;
        const event = rawEvent as unknown as {
          event_type?: string;
          delta?: { type?: string; text?: string };
          error?: { message?: string };
          interaction?: {
            outputs?: Array<{ type?: string; text?: string }>;
          };
        };

        if (event.event_type === 'error' && event.error?.message) {
          throw new Error(event.error.message);
        }

        if (
          (event.event_type === 'step.delta' || event.event_type === 'content.delta') &&
          event.delta?.type === 'text' &&
          event.delta.text
        ) {
          emittedText = true;
          sendEvent({ delta: event.delta.text });
        } else if (
          !emittedText &&
          event.event_type === 'interaction.completed' &&
          Array.isArray(event.interaction?.outputs)
        ) {
          const fallbackText = event.interaction.outputs
            .filter((o) => o?.type === 'text' && typeof o.text === 'string' && o.text)
            .map((o) => o.text as string)
            .join('');
          if (fallbackText) {
            emittedText = true;
            sendEvent({ delta: fallbackText });
          }
        }
      }
      return emittedText;
    };

    try {
      let emittedText = false;
      try {
        emittedText = await runModelStream('gemini-4-hydrogen', true);
      } catch (primaryErr) {
        if (clientDisconnected) return;
        if (!isRetryableModelFailure(primaryErr)) {
          throw primaryErr;
        }
        console.warn(
          'Primary model gemini-4-hydrogen unavailable, falling back to gemini-3.5-flash-lite:',
          primaryErr instanceof Error ? primaryErr.message : primaryErr,
        );
        emittedText = await runModelStream('gemini-3.5-flash-lite', false);
      }

      if (!clientDisconnected) {
        if (!emittedText) {
          sendEvent({
            error: 'Gemini returned an empty response. Please try rephrasing your question.',
          });
        } else {
          sendEvent({ done: true });
        }
      }
    } catch (err) {
      if (!clientDisconnected) {
        const classified = classifyGeminiError(err);
        console.error('Ask Gemini error:', err);
        sendEvent({ error: classified.message, status: classified.status });
      }
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Atelier PDF server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
