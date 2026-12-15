import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Annotation, ScaleUnit } from '../types';

function hexToPdfRgb(hex: string) {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return rgb(0.15, 0.33, 0.85);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(r, g, b);
}

export function formatMeasurement(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  unit: ScaleUnit,
  ratio: number,
): string {
  const distPt = Math.hypot(x2 - x1, y2 - y1);
  const factors: Record<ScaleUnit, number> = {
    pt: 1,
    in: 1 / 72,
    cm: 2.54 / 72,
    mm: 25.4 / 72,
  };
  const value = distPt * factors[unit] * ratio;
  return `${value.toFixed(unit === 'mm' || unit === 'pt' ? 1 : 2)} ${unit}`;
}

/**
 * Embeds all pending canvas annotations (highlights, ink strokes, text, measurements)
 * directly into the PDF binary via pdf-lib.
 */
export async function exportAnnotatedPdf(
  originalBytes: ArrayBuffer,
  annotationsByPage: Record<number, Annotation[]>,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(originalBytes.slice(0));
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  for (const [pageKey, items] of Object.entries(annotationsByPage)) {
    const pageIndex = Number(pageKey) - 1;
    if (pageIndex < 0 || pageIndex >= pages.length || !items?.length) continue;

    const page = pages[pageIndex];
    const { height } = page.getSize();

    for (const item of items) {
      const color = hexToPdfRgb(item.color);

      if (item.type === 'highlight') {
        if (item.points && item.points.length >= 2) {
          const thickness = item.strokeWidth ?? 16;
          for (let i = 1; i < item.points.length; i++) {
            const [x1, y1] = item.points[i - 1];
            const [x2, y2] = item.points[i];
            page.drawLine({
              start: { x: x1, y: height - y1 },
              end: { x: x2, y: height - y2 },
              thickness,
              color,
              opacity: item.opacity ?? 0.36,
            });
          }
        } else {
          const rectX = item.width >= 0 ? item.x : item.x + item.width;
          const rectYTop = item.height >= 0 ? item.y : item.y + item.height;
          const rectW = Math.abs(item.width);
          const rectH = Math.abs(item.height);
          if (rectW < 1 || rectH < 1) continue;

          page.drawRectangle({
            x: rectX,
            y: height - (rectYTop + rectH),
            width: rectW,
            height: rectH,
            color,
            opacity: item.opacity ?? 0.36,
          });
        }
      } else if (item.type === 'underline') {
        const sy1 = height - item.y1;
        const sy2 = height - item.y2;
        if (item.style === 'wavy') {
          const dx = item.x2 - item.x1;
          const dy = sy2 - sy1;
          const dist = Math.hypot(dx, dy);
          if (dist < 1) continue;
          const steps = Math.max(4, Math.floor(dist / 3));
          const ux = dx / dist;
          const uy = dy / dist;
          const nx = -uy;
          const ny = ux;
          const amp = Math.max(1.4, item.thickness * 0.75);
          let prevX = item.x1;
          let prevY = sy1;
          for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            const wave = Math.sin(t * dist * 0.75) * amp;
            const cx = item.x1 + dx * t + nx * wave;
            const cy = sy1 + dy * t + ny * wave;
            page.drawLine({
              start: { x: prevX, y: prevY },
              end: { x: cx, y: cy },
              thickness: item.thickness,
              color,
              opacity: 0.95,
            });
            prevX = cx;
            prevY = cy;
          }
        } else {
          page.drawLine({
            start: { x: item.x1, y: sy1 },
            end: { x: item.x2, y: sy2 },
            thickness: item.thickness,
            color,
            opacity: 0.95,
          });
        }
      } else if (item.type === 'pen') {
        if (item.points.length < 2) continue;
        for (let i = 1; i < item.points.length; i++) {
          const [x1, y1] = item.points[i - 1];
          const [x2, y2] = item.points[i];
          page.drawLine({
            start: { x: x1, y: height - y1 },
            end: { x: x2, y: height - y2 },
            thickness: item.width,
            color,
            opacity: item.opacity ?? 0.95,
          });
        }
      } else if (item.type === 'text') {
        if (!item.text.trim()) continue;
        const lines = item.text.split('\n');
        lines.forEach((line, idx) => {
          page.drawText(line, {
            x: item.x,
            y: height - item.y - item.fontSize - idx * (item.fontSize * 1.3),
            size: item.fontSize,
            font,
            color,
          });
        });
      } else if (item.type === 'scale') {
        const sy1 = height - item.y1;
        const sy2 = height - item.y2;
        page.drawLine({
          start: { x: item.x1, y: sy1 },
          end: { x: item.x2, y: sy2 },
          thickness: 1.5,
          color,
        });
        page.drawCircle({ x: item.x1, y: sy1, size: 3, color });
        page.drawCircle({ x: item.x2, y: sy2, size: 3, color });

        const label = formatMeasurement(
          item.x1,
          item.y1,
          item.x2,
          item.y2,
          item.unit,
          item.ratio,
        );
        const midX = (item.x1 + item.x2) / 2;
        const midY = (sy1 + sy2) / 2 + 8;
        const textWidth = boldFont.widthOfTextAtSize(label, 9);
        page.drawRectangle({
          x: midX - textWidth / 2 - 5,
          y: midY - 3,
          width: textWidth + 10,
          height: 14,
          color: rgb(0.08, 0.09, 0.12),
          opacity: 0.9,
        });
        page.drawText(label, {
          x: midX - textWidth / 2,
          y: midY + 1,
          size: 9,
          font: boldFont,
          color: rgb(1, 1, 1),
        });
      }
    }
  }

  return pdfDoc.save();
}

/**
 * Generates a clean blank multi-page studio PDF sheet on demand
 * so users can sketch, measure, or annotate without needing an external file first.
 */
export async function createStudioSheetPdf(
  title = 'Atelier Studio Sheet',
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const titleFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const bodyFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Page 1: Minimalist Architectural Studio Brief & Notes Sheet
  const page1 = pdfDoc.addPage([595.28, 841.89]); // A4 in points
  const { width, height } = page1.getSize();

  page1.drawText(title, {
    x: 54,
    y: height - 76,
    size: 22,
    font: titleFont,
    color: rgb(0.07, 0.08, 0.11),
  });

  page1.drawText('Blank A4 studio sheet — ready for highlight, ink, text, and scale measurements.', {
    x: 54,
    y: height - 98,
    size: 10.5,
    font: bodyFont,
    color: rgb(0.38, 0.41, 0.48),
  });

  page1.drawLine({
    start: { x: 54, y: height - 114 },
    end: { x: width - 54, y: height - 114 },
    thickness: 0.75,
    color: rgb(0.84, 0.86, 0.9),
  });

  // Subtle architectural reference grid on lower area for scale testing (10mm spacing = 28.3465pt)
  const step = 28.3465;
  const gridLeft = 54;
  const gridRight = width - 54;
  const gridBottom = 72;
  const gridTop = height - 144;

  for (let x = gridLeft; x <= gridRight + 0.5; x += step) {
    page1.drawLine({
      start: { x, y: gridBottom },
      end: { x, y: gridTop },
      thickness: 0.35,
      color: rgb(0.91, 0.92, 0.95),
    });
  }
  for (let y = gridBottom; y <= gridTop + 0.5; y += step) {
    page1.drawLine({
      start: { x: gridLeft, y },
      end: { x: gridRight, y },
      thickness: 0.35,
      color: rgb(0.91, 0.92, 0.95),
    });
  }

  page1.drawText('Grid spacing: 10.0 mm (1.00 cm) · Page 1 of 2', {
    x: 54,
    y: 42,
    size: 8.5,
    font: bodyFont,
    color: rgb(0.52, 0.55, 0.62),
  });

  // Page 2: Clean Blank Canvas Sheet
  const page2 = pdfDoc.addPage([595.28, 841.89]);
  page2.drawText(`${title} — Notes & Markup`, {
    x: 54,
    y: height - 64,
    size: 13,
    font: titleFont,
    color: rgb(0.2, 0.22, 0.28),
  });
  page2.drawLine({
    start: { x: 54, y: height - 76 },
    end: { x: width - 54, y: height - 76 },
    thickness: 0.6,
    color: rgb(0.86, 0.88, 0.92),
  });
  page2.drawText('Page 2 of 2', {
    x: 54,
    y: 42,
    size: 8.5,
    font: bodyFont,
    color: rgb(0.52, 0.55, 0.62),
  });

  return pdfDoc.save();
}
