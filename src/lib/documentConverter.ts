import mammothBrowser from 'mammoth/mammoth.browser';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const SUPPORTED_FILE_ACCEPT = [
  '.pdf',
  '.docx',
  '.txt',
  '.md',
  '.markdown',
  '.rtf',
  '.html',
  '.htm',
  '.csv',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/html',
  'text/csv',
  'application/json',
  'application/rtf',
  'image/png',
  'image/jpeg',
  'image/webp',
].join(',');

const SUPPORTED_EXTENSIONS = new Set([
  'pdf',
  'docx',
  'txt',
  'md',
  'markdown',
  'rtf',
  'html',
  'htm',
  'csv',
  'json',
  'png',
  'jpg',
  'jpeg',
  'webp',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp']);

interface StructuredBlock {
  kind: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'code' | 'hr';
  text: string;
}

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx === -1) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

export function isSupportedDocumentFile(file: { name: string; type?: string }): boolean {
  const ext = getExtension(file.name);
  if (SUPPORTED_EXTENSIONS.has(ext)) return true;
  const mime = (file.type || '').toLowerCase();
  return (
    mime === 'application/pdf' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/rtf' ||
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/webp'
  );
}

function sanitizeWinAnsi(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25CF\u25AA]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ');
}

function hasHeavyNonLatinText(blocks: StructuredBlock[]): boolean {
  let total = 0;
  let nonLatin = 0;
  for (const b of blocks) {
    for (const ch of b.text) {
      if (ch.trim()) {
        total++;
        const code = ch.charCodeAt(0);
        if (code > 255 && !/[\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/.test(ch)) {
          nonLatin++;
        }
      }
    }
  }
  return total > 0 && nonLatin / total > 0.15;
}

function parseHtmlToBlocks(html: string): StructuredBlock[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const blocks: StructuredBlock[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt) blocks.push({ kind: 'p', text: txt });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'script' || tag === 'style' || tag === 'head') return;

    if (tag === 'h1') {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) blocks.push({ kind: 'h1', text: t });
      return;
    }
    if (tag === 'h2') {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) blocks.push({ kind: 'h2', text: t });
      return;
    }
    if (tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) blocks.push({ kind: 'h3', text: t });
      return;
    }
    if (tag === 'hr') {
      blocks.push({ kind: 'hr', text: '' });
      return;
    }
    if (tag === 'li') {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) blocks.push({ kind: 'li', text: t });
      return;
    }
    if (tag === 'pre' || tag === 'code') {
      const t = (el.textContent || '').trim();
      if (t) {
        for (const line of t.split('\n')) {
          blocks.push({ kind: 'code', text: line });
        }
      }
      return;
    }
    if (tag === 'tr') {
      const cells = Array.from(el.querySelectorAll('th, td'))
        .map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (cells.length > 0) {
        blocks.push({ kind: 'p', text: cells.join('   |   ') });
      }
      return;
    }
    if (tag === 'p' || tag === 'blockquote') {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) blocks.push({ kind: 'p', text: t });
      return;
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  walk(doc.body);
  return blocks;
}

function parseMarkdownToBlocks(md: string): StructuredBlock[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: StructuredBlock[] = [];
  let inCode = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      blocks.push({ kind: 'code', text: rawLine });
      continue;
    }
    if (!trimmed) continue;

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ kind: 'hr', text: '' });
    } else if (trimmed.startsWith('### ')) {
      blocks.push({ kind: 'h3', text: trimmed.slice(4).trim() });
    } else if (trimmed.startsWith('## ')) {
      blocks.push({ kind: 'h2', text: trimmed.slice(3).trim() });
    } else if (trimmed.startsWith('# ')) {
      blocks.push({ kind: 'h1', text: trimmed.slice(2).trim() });
    } else if (/^[-*+]\s+/.test(trimmed)) {
      blocks.push({ kind: 'li', text: trimmed.replace(/^[-*+]\s+/, '').trim() });
    } else if (/^\d+\.\s+/.test(trimmed)) {
      blocks.push({ kind: 'li', text: trimmed });
    } else {
      const cleaned = trimmed
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/__(.*?)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
      blocks.push({ kind: 'p', text: cleaned });
    }
  }

  return blocks;
}

function stripRtfToText(rtf: string): string {
  return rtf
    .replace(/\{\\([a-z]+)[^{}]*\}/gi, (match, word: string) =>
      ['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer'].includes(
        word.toLowerCase(),
      )
        ? ''
        : match,
    )
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\line/g, '\n')
    .replace(/\\tab/g, '    ')
    .replace(/\\'([0-9a-f]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parsePlainTextToBlocks(text: string, ext: string): StructuredBlock[] {
  let content = text;
  if (ext === 'json') {
    try {
      content = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // Keep raw text if invalid JSON
    }
  } else if (ext === 'rtf') {
    content = stripRtfToText(text);
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: StructuredBlock[] = [];
  for (const line of lines) {
    if (ext === 'json') {
      blocks.push({ kind: 'code', text: line });
    } else if (ext === 'csv') {
      const trimmed = line.trim();
      if (trimmed) {
        blocks.push({ kind: 'p', text: trimmed.split(',').map((c) => c.trim()).join('   |   ') });
      }
    } else {
      const trimmed = line.trim();
      if (trimmed) blocks.push({ kind: 'p', text: trimmed });
    }
  }
  return blocks;
}

async function renderUnicodeBlocksToPdf(
  title: string,
  blocks: StructuredBlock[],
): Promise<ArrayBuffer> {
  const pdfDoc = await PDFDocument.create();
  const pageW = 595.28;
  const pageH = 841.89;
  const scale = 2;
  const marginX = 52;
  const marginTop = 64;
  const marginBottom = 56;
  const maxTextW = pageW - marginX * 2;

  const createCanvasPage = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(pageW * scale);
    canvas.height = Math.round(pageH * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pageW, pageH);
    return { canvas, ctx };
  };

  const pages: HTMLCanvasElement[] = [];
  let { canvas, ctx } = createCanvasPage();
  pages.push(canvas);
  let y = marginTop;

  // Document title header
  ctx.fillStyle = '#1D1D1F';
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, marginX, y, maxTextW);
  y += 14;
  ctx.strokeStyle = 'rgba(29,29,31,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(marginX, y);
  ctx.lineTo(pageW - marginX, y);
  ctx.stroke();
  y += 24;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - marginBottom) {
      const next = createCanvasPage();
      canvas = next.canvas;
      ctx = next.ctx;
      pages.push(canvas);
      y = marginTop;
    }
  };

  for (const block of blocks) {
    if (block.kind === 'hr') {
      ensureSpace(18);
      ctx.strokeStyle = 'rgba(29,29,31,0.18)';
      ctx.beginPath();
      ctx.moveTo(marginX, y);
      ctx.lineTo(pageW - marginX, y);
      ctx.stroke();
      y += 18;
      continue;
    }

    const fontSize =
      block.kind === 'h1' ? 17 : block.kind === 'h2' ? 14 : block.kind === 'h3' ? 12.5 : 10.5;
    const lineHeight = fontSize * 1.5;
    const isHeading = block.kind === 'h1' || block.kind === 'h2' || block.kind === 'h3';
    const indent = block.kind === 'li' ? 14 : 0;

    ctx.font =
      block.kind === 'code'
        ? `400 ${fontSize}px monospace`
        : `${isHeading ? '700' : '400'} ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = isHeading ? '#1D1D1F' : '#2D2D30';

    const prefix = block.kind === 'li' ? '• ' : '';
    const words = (prefix + block.text).split(/\s+/);
    let line = '';

    if (isHeading) y += 6;

    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width > maxTextW - indent && line) {
        ensureSpace(lineHeight);
        ctx.fillText(line, marginX + indent, y);
        y += lineHeight;
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) {
      ensureSpace(lineHeight);
      ctx.fillText(line, marginX + indent, y);
      y += lineHeight;
    }
    y += isHeading ? 6 : 5;
  }

  for (const pageCanvas of pages) {
    const dataUrl = pageCanvas.toDataURL('image/png');
    const pngBytes = await fetch(dataUrl).then((r) => r.arrayBuffer());
    const img = await pdfDoc.embedPng(pngBytes);
    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(img, { x: 0, y: 0, width: pageW, height: pageH });
  }

  const out = await pdfDoc.save();
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

async function renderBlocksToVectorPdf(
  title: string,
  blocks: StructuredBlock[],
): Promise<ArrayBuffer> {
  if (hasHeavyNonLatinText(blocks)) {
    return renderUnicodeBlocksToPdf(title, blocks);
  }

  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const pageW = 595.28;
  const pageH = 841.89;
  const marginX = 54;
  const marginTop = 62;
  const marginBottom = 56;
  const maxWidth = pageW - marginX * 2;

  let page = pdfDoc.addPage([pageW, pageH]);
  let y = pageH - marginTop;

  const drawFooter = (p: ReturnType<typeof pdfDoc.addPage>, pageNum: number) => {
    p.drawText(`Page ${pageNum}`, {
      x: pageW - marginX - 42,
      y: 28,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.45, 0.45, 0.48),
    });
  };

  let pageIndex = 1;
  drawFooter(page, pageIndex);

  const nextPage = () => {
    page = pdfDoc.addPage([pageW, pageH]);
    pageIndex++;
    drawFooter(page, pageIndex);
    y = pageH - marginTop;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < marginBottom) {
      nextPage();
    }
  };

  // Document title banner
  const cleanTitle = sanitizeWinAnsi(title).trim() || 'Document';
  page.drawText(cleanTitle.slice(0, 74), {
    x: marginX,
    y,
    size: 16,
    font: fontBold,
    color: rgb(0.11, 0.11, 0.12),
  });
  y -= 14;
  page.drawLine({
    start: { x: marginX, y },
    end: { x: pageW - marginX, y },
    thickness: 0.75,
    color: rgb(0.84, 0.84, 0.86),
  });
  y -= 22;

  const wrapLine = (
    text: string,
    font: typeof fontRegular,
    size: number,
    availWidth: number,
  ): string[] => {
    const clean = sanitizeWinAnsi(text);
    const words = clean.split(' ');
    const lines: string[] = [];
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= availWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Handle extra-long tokens cleanly
        if (font.widthOfTextAtSize(word, size) > availWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, size) > availWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
    return lines.length > 0 ? lines : [''];
  };

  const safeBlocks: StructuredBlock[] =
    blocks.length > 0 ? blocks : [{ kind: 'p', text: '(Empty document)' }];

  for (const block of safeBlocks) {
    if (block.kind === 'hr') {
      ensureSpace(16);
      page.drawLine({
        start: { x: marginX, y: y - 4 },
        end: { x: pageW - marginX, y: y - 4 },
        thickness: 0.6,
        color: rgb(0.82, 0.82, 0.84),
      });
      y -= 16;
      continue;
    }

    const isHeading = block.kind === 'h1' || block.kind === 'h2' || block.kind === 'h3';
    const font =
      block.kind === 'code' ? fontMono : isHeading ? fontBold : fontRegular;
    const size =
      block.kind === 'h1'
        ? 16
        : block.kind === 'h2'
          ? 13.5
          : block.kind === 'h3'
            ? 12
            : block.kind === 'code'
              ? 9.2
              : 10.5;
    const lineHeight = size * 1.48;
    const indent = block.kind === 'li' ? 14 : block.kind === 'code' ? 10 : 0;
    const textValue = block.kind === 'li' ? `- ${block.text}` : block.text;
    const lines = wrapLine(textValue, font, size, maxWidth - indent);

    if (isHeading) {
      y -= 6;
      ensureSpace(lineHeight * 2);
    }

    for (const line of lines) {
      ensureSpace(lineHeight);
      page.drawText(line, {
        x: marginX + indent,
        y,
        size,
        font,
        color: isHeading ? rgb(0.11, 0.11, 0.12) : rgb(0.18, 0.18, 0.2),
      });
      y -= lineHeight;
    }

    y -= isHeading ? 6 : block.kind === 'code' ? 1 : 5;
  }

  const out = await pdfDoc.save();
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

async function convertImageToPdf(buffer: ArrayBuffer, ext: string): Promise<ArrayBuffer> {
  const pdfDoc = await PDFDocument.create();
  let embeddedImg;

  if (ext === 'png') {
    embeddedImg = await pdfDoc.embedPng(buffer);
  } else if (ext === 'jpg' || ext === 'jpeg') {
    embeddedImg = await pdfDoc.embedJpg(buffer);
  } else {
    // Convert webp/other image formats to PNG via browser Image + Canvas
    const blob = new Blob([buffer]);
    const url = URL.createObjectURL(blob);
    try {
      const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not decode image file.'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = imgEl.naturalWidth || 800;
      canvas.height = imgEl.naturalHeight || 600;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(imgEl, 0, 0);
      const pngBytes = await fetch(canvas.toDataURL('image/png')).then((r) => r.arrayBuffer());
      embeddedImg = await pdfDoc.embedPng(pngBytes);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const margin = 36;
  const maxPageW = 595.28;
  const maxPageH = 841.89;
  const imgW = embeddedImg.width;
  const imgH = embeddedImg.height;
  const scale = Math.min((maxPageW - margin * 2) / imgW, (maxPageH - margin * 2) / imgH, 1);
  const drawW = imgW * scale;
  const drawH = imgH * scale;

  const pageW = Math.max(drawW + margin * 2, Math.min(maxPageW, drawW + margin * 2));
  const pageH = Math.max(drawH + margin * 2, Math.min(maxPageH, drawH + margin * 2));
  const page = pdfDoc.addPage([pageW, pageH]);
  page.drawImage(embeddedImg, {
    x: (pageW - drawW) / 2,
    y: (pageH - drawH) / 2,
    width: drawW,
    height: drawH,
  });

  const out = await pdfDoc.save();
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

/**
 * Converts supported non-PDF files (Word .docx, Markdown, Text, RTF, HTML, CSV, JSON, PNG/JPG/WEBP)
 * strictly locally on the end user's PC into PDF bytes so all reader, section, markup, eraser,
 * notepad, and Gemini features work identically.
 */
export async function convertBufferToPdfBytes(
  name: string,
  buffer: ArrayBuffer,
  mimeType = '',
): Promise<{ bytes: ArrayBuffer; displayName: string; convertedFrom?: string }> {
  const ext = getExtension(name);
  const lowerMime = mimeType.toLowerCase();

  if (ext === 'pdf' || lowerMime === 'application/pdf') {
    return { bytes: buffer, displayName: name };
  }

  if (
    ext === 'docx' ||
    lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const mammothApi =
      mammothBrowser && typeof mammothBrowser.convertToHtml === 'function'
        ? mammothBrowser
        : (window as unknown as { mammoth?: typeof mammothBrowser }).mammoth;
    if (!mammothApi) {
      throw new Error('Word (.docx) converter failed to initialize.');
    }
    const result = await mammothApi.convertToHtml({ arrayBuffer: buffer.slice(0) });
    const blocks = parseHtmlToBlocks(result.value || '');
    const title = name.replace(/\.docx$/i, '');
    const pdfBytes = await renderBlocksToVectorPdf(title, blocks);
    return { bytes: pdfBytes, displayName: name, convertedFrom: 'Word (.docx)' };
  }

  if (IMAGE_EXTENSIONS.has(ext) || lowerMime.startsWith('image/')) {
    const imgExt = IMAGE_EXTENSIONS.has(ext)
      ? ext
      : lowerMime.includes('png')
        ? 'png'
        : lowerMime.includes('jpeg') || lowerMime.includes('jpg')
          ? 'jpg'
          : 'webp';
    const pdfBytes = await convertImageToPdf(buffer, imgExt);
    return { bytes: pdfBytes, displayName: name, convertedFrom: imgExt.toUpperCase() };
  }

  const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  const title = name.replace(/\.[^.]+$/, '');

  if (ext === 'html' || ext === 'htm' || lowerMime === 'text/html') {
    const blocks = parseHtmlToBlocks(text);
    const pdfBytes = await renderBlocksToVectorPdf(title, blocks);
    return { bytes: pdfBytes, displayName: name, convertedFrom: 'HTML' };
  }

  if (ext === 'md' || ext === 'markdown' || lowerMime === 'text/markdown') {
    const blocks = parseMarkdownToBlocks(text);
    const pdfBytes = await renderBlocksToVectorPdf(title, blocks);
    return { bytes: pdfBytes, displayName: name, convertedFrom: 'Markdown' };
  }

  const blocks = parsePlainTextToBlocks(text, ext || 'txt');
  const label = ext ? ext.toUpperCase() : 'Text';
  const pdfBytes = await renderBlocksToVectorPdf(title, blocks);
  return { bytes: pdfBytes, displayName: name, convertedFrom: label };
}

export async function convertFileToPdfBytes(
  file: File,
): Promise<{ bytes: ArrayBuffer; displayName: string; convertedFrom?: string }> {
  const buffer = await file.arrayBuffer();
  return convertBufferToPdfBytes(file.name, buffer, file.type);
}
