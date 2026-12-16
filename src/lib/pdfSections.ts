import type * as pdfjsLib from 'pdfjs-dist';
import type { PdfSectionItem } from '../types';

interface TextLineCandidate {
  text: string;
  fontSize: number;
  y: number;
  page: number;
}

const HEADING_PATTERNS: RegExp[] = [
  /^(chapter|section|part|unit|module|lesson|appendix|phase|book)\s+([0-9]+|[ivxlcdm]+)\b/i,
  /^(\d+(\.\d+){0,2})[.)]?\s+[A-Z][^\n]{2,80}$/,
  /^(abstract|executive summary|summary|introduction|overview|background|table of contents|contents|methodology|methods|results|findings|analysis|discussion|conclusion|conclusions|references|bibliography|acknowledgements|glossary|index)\b/i,
];

function cleanLineText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function isLikelyNoiseHeading(text: string): boolean {
  if (text.length < 3 || text.length > 96) return true;
  if (/^\d+$/.test(text)) return true;
  if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(text)) return true;
  if (/^https?:\/\//i.test(text)) return true;
  if (/^[•\-_=*·.|]+$/.test(text)) return true;
  return false;
}

async function resolveOutlineDestPage(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  dest: string | unknown[] | null | undefined,
): Promise<number> {
  if (!dest) return 1;
  try {
    const resolved = typeof dest === 'string' ? await pdfDoc.getDestination(dest) : dest;
    if (Array.isArray(resolved) && resolved.length > 0 && resolved[0]) {
      const ref = resolved[0] as Parameters<pdfjsLib.PDFDocumentProxy['getPageIndex']>[0];
      const idx = await pdfDoc.getPageIndex(ref);
      if (Number.isFinite(idx) && idx >= 0) {
        return idx + 1;
      }
    }
  } catch {
    // fallback below
  }
  return 1;
}

type RawOutlineNode = {
  title: string;
  dest?: string | unknown[] | null;
  items?: RawOutlineNode[];
};

async function convertOutlineItems(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  items: RawOutlineNode[],
  level = 0,
  prefix = 'out',
): Promise<PdfSectionItem[]> {
  const result: PdfSectionItem[] = [];
  for (let i = 0; i < items.length; i++) {
    if (pdfDoc.loadingTask?.destroyed) return result;
    const item = items[i];
    const title = cleanLineText(item.title || `Section ${i + 1}`);
    const page = await resolveOutlineDestPage(pdfDoc, item.dest);
    const children =
      item.items && item.items.length > 0
        ? await convertOutlineItems(pdfDoc, item.items, level + 1, `${prefix}-${i}`)
        : undefined;
    result.push({
      id: `${prefix}-${i}-p${page}`,
      title,
      page,
      level,
      source: 'outline',
      children: children && children.length > 0 ? children : undefined,
    });
  }
  return result;
}

/**
 * Extracts SumatraPDF-style nested bookmarks if embedded in the PDF,
 * or automatically detects headings / chapter dividers across pages,
 * falling back to clean automatic page-range sections for image-only PDFs.
 * Also extracts per-page plain text to power Ask Gemini context.
 */
export async function extractPdfSectionsAndText(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
): Promise<{
  sections: PdfSectionItem[];
  pageTexts: Record<number, string>;
}> {
  const numPages = pdfDoc.numPages;
  const pageTexts: Record<number, string> = {};
  const allCandidates: TextLineCandidate[] = [];
  const allFontSizes: number[] = [];

  // 1. Check embedded PDF bookmarks/outline first (SumatraPDF native TOC)
  let outlineSections: PdfSectionItem[] = [];
  try {
    const rawOutline = (await pdfDoc.getOutline()) as RawOutlineNode[] | null;
    if (rawOutline && rawOutline.length > 0 && !pdfDoc.loadingTask?.destroyed) {
      outlineSections = await convertOutlineItems(pdfDoc, rawOutline);
    }
  } catch {
    // continue to auto-heading scan
  }

  // 2. Scan pages for plain text + font-size/heading candidates (capped at 150 pages for speed)
  const scanLimit = Math.min(numPages, 150);
  for (let p = 1; p <= scanLimit; p++) {
    if (pdfDoc.loadingTask?.destroyed) break;
    try {
      const page = await pdfDoc.getPage(p);
      if (pdfDoc.loadingTask?.destroyed) break;
      const content = await page.getTextContent();
      const lineMap = new Map<number, { parts: string[]; maxFont: number; y: number }>();

      for (const rawItem of content.items) {
        if (!('str' in rawItem)) continue;
        const str = rawItem.str;
        if (!str || !str.trim()) continue;
        const tx = rawItem.transform;
        const fontSize = Math.max(
          rawItem.height || 0,
          Math.hypot(tx[0] || 0, tx[1] || 0),
          Math.hypot(tx[2] || 0, tx[3] || 0),
        );
        const yBucket = Math.round((tx[5] || 0) / 4) * 4;
        const existing = lineMap.get(yBucket);
        if (existing) {
          existing.parts.push(str);
          if (fontSize > existing.maxFont) existing.maxFont = fontSize;
        } else {
          lineMap.set(yBucket, { parts: [str], maxFont: fontSize, y: tx[5] || 0 });
        }
        if (fontSize > 4 && fontSize < 72) {
          allFontSizes.push(fontSize);
        }
      }

      // Sort lines top-to-bottom (higher PDF Y comes first)
      const sortedLines = Array.from(lineMap.values()).sort((a, b) => b.y - a.y);
      const joinedLines: string[] = [];
      for (const line of sortedLines) {
        const text = cleanLineText(line.parts.join(' '));
        if (!text) continue;
        joinedLines.push(text);
        if (!isLikelyNoiseHeading(text)) {
          allCandidates.push({
            text,
            fontSize: line.maxFont,
            y: line.y,
            page: p,
          });
        }
      }
      pageTexts[p] = joinedLines.join('\n');
    } catch {
      // skip unreadable page
    }
  }

  if (outlineSections.length > 0) {
    return { sections: outlineSections, pageTexts };
  }

  // 3. Auto-detect sections from typography & heading patterns
  const sortedFonts = [...allFontSizes].sort((a, b) => a - b);
  const bodyFontSize =
    sortedFonts.length > 0 ? sortedFonts[Math.floor(sortedFonts.length * 0.5)] : 11;

  // Exclude repeated running headers/footers that appear on 3+ pages
  const freq = new Map<string, number>();
  for (const c of allCandidates) {
    const key = c.text.toLowerCase();
    freq.set(key, (freq.get(key) ?? 0) + 1);
  }

  const autoSections: PdfSectionItem[] = [];
  const seenKeys = new Set<string>();
  const perPageCounts = new Map<number, number>();

  for (const c of allCandidates) {
    const normalized = c.text.toLowerCase();
    if ((freq.get(normalized) ?? 0) >= 3) continue;

    const currentPageCount = perPageCounts.get(c.page) ?? 0;
    if (currentPageCount >= 2) continue;

    const isLargeFont = c.fontSize >= bodyFontSize * 1.24 && c.text.length <= 82;
    const isPatternMatch = HEADING_PATTERNS.some((re) => re.test(c.text));

    if (!isLargeFont && !isPatternMatch) continue;

    const dedupeKey = `${c.page}:${normalized}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    perPageCounts.set(c.page, currentPageCount + 1);

    const isSubheading =
      /^\d+\.\d+/.test(c.text) || (!isPatternMatch && c.fontSize < bodyFontSize * 1.45);

    autoSections.push({
      id: `auto-p${c.page}-${autoSections.length}`,
      title: c.text,
      page: c.page,
      level: isSubheading && autoSections.length > 0 ? 1 : 0,
      source: 'auto-heading',
    });
  }

  if (autoSections.length >= 2 || (autoSections.length === 1 && numPages <= 2)) {
    return { sections: autoSections, pageTexts };
  }

  // 4. Fallback automatic page-range section divider (ensures even scanned/blank PDFs get sections)
  const chunkSize = numPages <= 4 ? 1 : numPages <= 16 ? 2 : numPages <= 40 ? 4 : 5;
  const fallback: PdfSectionItem[] = [];
  let idx = 1;
  for (let start = 1; start <= numPages; start += chunkSize) {
    const end = Math.min(numPages, start + chunkSize - 1);
    const label =
      start === end ? `Section ${idx} · Page ${start}` : `Section ${idx} · Pages ${start}–${end}`;
    fallback.push({
      id: `chunk-${idx}-p${start}`,
      title: label,
      page: start,
      level: 0,
      source: 'auto-chunk',
    });
    idx++;
  }

  return { sections: fallback, pageTexts };
}

export function flattenSections(sections: PdfSectionItem[]): PdfSectionItem[] {
  const flat: PdfSectionItem[] = [];
  const walk = (nodes: PdfSectionItem[]) => {
    for (const node of nodes) {
      flat.push(node);
      if (node.children && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(sections);
  return flat;
}

export function findActiveSectionForPage(
  flatSections: PdfSectionItem[],
  pageNumber: number,
): PdfSectionItem | null {
  let active: PdfSectionItem | null = null;
  for (const sec of flatSections) {
    if (sec.page <= pageNumber) {
      active = sec;
    }
  }
  return active;
}
