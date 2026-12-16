import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { FileUp, FilePlus2, Trash2, Crosshair, ListTree, Sparkles } from 'lucide-react';
import type {
  Annotation,
  FitMode,
  HighlightAnnotation,
  HighlightStyle,
  MeasureAnnotation,
  PageBookmark,
  PdfSectionItem,
  PenAnnotation,
  PenStyle,
  ReadingFilter,
  ScaleUnit,
  ScrollMode,
  ToolMode,
  UnderlineAnnotation,
  UnderlineStyle,
} from '../types';
import { formatMeasurement } from '../lib/pdfExport';
import { extractPdfSectionsAndText } from '../lib/pdfSections';
import { eraseAnnotationsAlongSegment } from '../lib/eraserGeometry';
import { isSupportedDocumentFile } from '../lib/documentConverter';
import { PencilLoader } from './PencilLoader';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

interface PDFCanvasProps {
  pdfBytes: ArrayBuffer | null;
  docId: string | null;
  docName: string;
  pageNumber: number;
  pageDirection?: 'next' | 'prev';
  scrollRequest: { page: number; seq: number } | null;
  scrollMode: ScrollMode;
  fitMode: FitMode;
  zoom: number;
  tool: ToolMode;
  penStyle: PenStyle;
  highlightStyle: HighlightStyle;
  highlightWidth: number;
  underlineStyle: UnderlineStyle;
  underlineThickness: number;
  eraserSize: number;
  activeColor: string;
  strokeWidth: number;
  fontSize: number;
  readingFilter: ReadingFilter;
  scaleUnit: ScaleUnit;
  scaleRatio: number;
  laserColor: string;
  annotationsByPage: Record<number, Annotation[]>;
  bookmarkedPages: number[];
  bookmarksByPage?: Record<number, PageBookmark>;
  flatSections: PdfSectionItem[];
  showInlineDividers: boolean;
  onToggleBookmarkPage: (pageNum: number) => void;
  onReadingProgressChange?: (ratio: number) => void;
  onPageCountResolved: (count: number) => void;
  onSectionsExtracted: (payload: {
    sections: PdfSectionItem[];
    pageTexts: Record<number, string>;
  }) => void;
  onSectionsLoadingChange: (loading: boolean) => void;
  onAskGeminiAboutSection: (section: PdfSectionItem) => void;
  onVisiblePageChange: (pageNum: number) => void;
  onComputedZoom: (nextZoom: number) => void;
  onManualZoomChange: (nextZoom: number) => void;
  onAddAnnotation: (pageNum: number, annot: Annotation) => void;
  onDeleteAnnotation: (pageNum: number, id: string) => void;
  onReplacePageAnnotations: (pageNum: number, nextAnnotations: Annotation[]) => void;
  onDropFile: (file: File) => void;
  onOpenFileClick: () => void;
  onCreateBlankPdf: () => void;
}

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

interface PendingText {
  x: number;
  y: number;
  value: string;
}

function buildSmoothSvgPath(points: Array<[number, number]>, zoom: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x * zoom} ${y * zoom} L ${x * zoom + 0.1} ${y * zoom + 0.1}`;
  }
  let d = `M ${points[0][0] * zoom} ${points[0][1] * zoom}`;
  for (let i = 1; i < points.length - 1; i++) {
    const cx = points[i][0] * zoom;
    const cy = points[i][1] * zoom;
    const mx = ((points[i][0] + points[i + 1][0]) / 2) * zoom;
    const my = ((points[i][1] + points[i + 1][1]) / 2) * zoom;
    d += ` Q ${cx} ${cy} ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0] * zoom} ${last[1] * zoom}`;
  return d;
}

function buildWavySvgPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  zoom: number,
  thickness: number,
): string {
  const sx1 = x1 * zoom;
  const sy1 = y1 * zoom;
  const sx2 = x2 * zoom;
  const sy2 = y2 * zoom;
  const dx = sx2 - sx1;
  const dy = sy2 - sy1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return `M ${sx1} ${sy1} L ${sx2} ${sy2}`;

  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const wavelength = Math.max(6, 7 * zoom);
  const amp = Math.max(1.5, thickness * zoom * 0.8);
  const steps = Math.max(4, Math.round(dist / (wavelength / 2)));

  let d = `M ${sx1} ${sy1}`;
  for (let i = 0; i < steps; i++) {
    const tMid = (i + 0.5) / steps;
    const tEnd = (i + 1) / steps;
    const sign = i % 2 === 0 ? 1 : -1;
    const cx = sx1 + dx * tMid + nx * amp * sign;
    const cy = sy1 + dy * tMid + ny * amp * sign;
    const ex = sx1 + dx * tEnd;
    const ey = sy1 + dy * tEnd;
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  }
  return d;
}

const FILTER_CSS: Record<ReadingFilter, string> = {
  original: 'none',
  warm: 'sepia(0.18) saturate(0.95) brightness(0.99)',
  invert: 'invert(0.92) hue-rotate(180deg) contrast(0.95)',
  contrast: 'contrast(1.22) grayscale(0.2)',
};

const SECTION_BADGE_CLASSES = ['btn-red', 'btn-blue', 'btn-yellow'];

interface PDFPageItemProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNum: number;
  totalPages: number;
  showPageBadge: boolean;
  singlePageMode?: boolean;
  isBookmarked: boolean;
  bookmarkLabel?: string;
  pageSlideClass?: string;
  sectionDivider?: { section: PdfSectionItem; index: number };
  onToggleBookmarkPage: (pageNum: number) => void;
  onAskGeminiAboutSection: (section: PdfSectionItem) => void;
  zoom: number;
  effectiveTool: ToolMode;
  penStyle: PenStyle;
  highlightStyle: HighlightStyle;
  highlightWidth: number;
  underlineStyle: UnderlineStyle;
  underlineThickness: number;
  eraserSize: number;
  activeColor: string;
  strokeWidth: number;
  fontSize: number;
  readingFilter: ReadingFilter;
  scaleUnit: ScaleUnit;
  scaleRatio: number;
  laserColor: string;
  annotations: Annotation[];
  scrollRoot: HTMLDivElement | null;
  onAddAnnotation: (pageNum: number, annot: Annotation) => void;
  onDeleteAnnotation: (pageNum: number, id: string) => void;
  onReplacePageAnnotations: (pageNum: number, nextAnnotations: Annotation[]) => void;
  onFirstPageDimensions?: (size: { width: number; height: number }) => void;
  registerPageRef: (pageNum: number, el: HTMLDivElement | null) => void;
}

const PDFPageItem: React.FC<PDFPageItemProps> = ({
  pdfDoc,
  pageNum,
  totalPages,
  showPageBadge,
  singlePageMode = false,
  isBookmarked,
  bookmarkLabel,
  sectionDivider,
  onToggleBookmarkPage,
  onAskGeminiAboutSection,
  zoom,
  effectiveTool,
  penStyle,
  highlightStyle,
  highlightWidth,
  underlineStyle,
  underlineThickness,
  eraserSize,
  activeColor,
  strokeWidth,
  fontSize,
  readingFilter,
  scaleUnit,
  scaleRatio,
  laserColor,
  annotations,
  scrollRoot,
  onAddAnnotation,
  onDeleteAnnotation,
  onReplacePageAnnotations,
  onFirstPageDimensions,
  registerPageRef,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const laserCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [baseSize, setBaseSize] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });
  const [isNearViewport, setIsNearViewport] = useState(pageNum <= 2);

  const [draftAnnot, setDraftAnnot] = useState<Annotation | null>(null);
  const [erasingDraft, setErasingDraft] = useState<Annotation[] | null>(null);
  const [selectedAnnotId, setSelectedAnnotId] = useState<string | null>(null);
  const [pendingText, setPendingText] = useState<PendingText | null>(null);
  const [eraserPos, setEraserPos] = useState<{ x: number; y: number } | null>(null);

  const isDrawingRef = useRef(false);
  const isErasingRef = useRef(false);
  const erasingDraftRef = useRef<Annotation[] | null>(null);
  const erasingChangedRef = useRef(false);
  const lastErasePtRef = useRef<[number, number] | null>(null);
  const laserPointsRef = useRef<LaserPoint[]>([]);
  const laserRafRef = useRef<number | null>(null);

  const displayWidth = Math.floor(baseSize.width * zoom);
  const displayHeight = Math.floor(baseSize.height * zoom);

  const setCombinedRef = useCallback(
    (el: HTMLDivElement | null) => {
      wrapperRef.current = el;
      registerPageRef(pageNum, el);
    },
    [pageNum, registerPageRef],
  );

  useEffect(() => {
    setSelectedAnnotId(null);
    setPendingText(null);
    setDraftAnnot(null);
    setErasingDraft(null);
    erasingDraftRef.current = null;
    erasingChangedRef.current = false;
    lastErasePtRef.current = null;
    isErasingRef.current = false;
  }, [effectiveTool]);

  useEffect(() => {
    if (pendingText && textInputRef.current) {
      textInputRef.current.focus();
    }
  }, [pendingText]);

  useEffect(() => {
    if (!selectedAnnotId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        onDeleteAnnotation(pageNum, selectedAnnotId);
        setSelectedAnnotId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedAnnotId, pageNum, onDeleteAnnotation]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsNearViewport(true);
          }
        }
      },
      { root: scrollRoot, rootMargin: '700px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot]);

  useEffect(() => {
    if (pdfDoc.loadingTask?.destroyed) return;
    let cancelled = false;
    pdfDoc
      .getPage(pageNum)
      .then((page) => {
        if (cancelled || pdfDoc.loadingTask?.destroyed) return;
        const vp = page.getViewport({ scale: 1 });
        const size = { width: vp.width, height: vp.height };
        setBaseSize(size);
        if (pageNum === 1) {
          onFirstPageDimensions?.(size);
        }
      })
      .catch(() => {
        // ignore if doc destroyed or cancelled
      });
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNum, onFirstPageDimensions]);

  useEffect(() => {
    if (!isNearViewport || pdfDoc.loadingTask?.destroyed) return;
    let cancelled = false;

    const renderPage = async () => {
      const canvas = pdfCanvasRef.current;
      if (!canvas || pdfDoc.loadingTask?.destroyed) return;

      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }

      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled || pdfDoc.loadingTask?.destroyed) return;

        const baseVp = page.getViewport({ scale: 1 });
        setBaseSize({ width: baseVp.width, height: baseVp.height });
        if (pageNum === 1) {
          onFirstPageDimensions?.({ width: baseVp.width, height: baseVp.height });
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const rawRenderScale = zoom * dpr;
        const maxCanvasDim = 4096;
        const maxCanvasPixels = 16_000_000;
        const rawW = Math.max(1, baseVp.width * rawRenderScale);
        const rawH = Math.max(1, baseVp.height * rawRenderScale);
        const dimClamp = Math.min(
          1,
          maxCanvasDim / Math.max(rawW, rawH),
          Math.sqrt(maxCanvasPixels / (rawW * rawH)),
        );
        const scaledVp = page.getViewport({ scale: rawRenderScale * dimClamp });

        canvas.width = Math.max(1, Math.floor(scaledVp.width));
        canvas.height = Math.max(1, Math.floor(scaledVp.height));
        canvas.style.width = `${Math.floor(baseVp.width * zoom)}px`;
        canvas.style.height = `${Math.floor(baseVp.height * zoom)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx || cancelled || pdfDoc.loadingTask?.destroyed) return;

        const task = page.render({
          canvasContext: ctx,
          viewport: scaledVp,
          canvas,
        });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err: unknown) {
        if (
          cancelled ||
          pdfDoc.loadingTask?.destroyed ||
          (err &&
            typeof err === 'object' &&
            'name' in err &&
            err.name === 'RenderingCancelledException')
        ) {
          return;
        }
        if (
          err instanceof Error &&
          (err.message.includes('sendWithPromise') ||
            err.message.includes('Transport destroyed') ||
            err.message.includes('Worker was destroyed'))
        ) {
          return;
        }
        console.error(`Page ${pageNum} render error:`, err);
      }
    };

    renderPage();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNum, zoom, isNearViewport, onFirstPageDimensions]);

  useEffect(() => {
    const canvas = laserCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(displayWidth * dpr);
    canvas.height = Math.floor(displayHeight * dpr);
  }, [displayWidth, displayHeight]);

  const renderLaserFrame = useCallback(() => {
    const canvas = laserCanvasRef.current;
    if (!canvas) {
      laserRafRef.current = null;
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      laserRafRef.current = null;
      return;
    }

    const now = performance.now();
    const maxLife = 760;
    laserPointsRef.current = laserPointsRef.current.filter((p) => now - p.t < maxLife);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const pts = laserPointsRef.current;
    if (pts.length > 0) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const life = Math.max(0, 1 - (now - b.t) / maxLife);

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = laserColor;
        ctx.globalAlpha = life * 0.48;
        ctx.lineWidth = 10 * life + 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = '#FFFFFF';
        ctx.globalAlpha = life * 0.92;
        ctx.lineWidth = 3 * life + 0.8;
        ctx.stroke();
      }

      const head = pts[pts.length - 1];
      const headLife = Math.max(0, 1 - (now - head.t) / maxLife);
      ctx.beginPath();
      ctx.arc(head.x, head.y, 11 * headLife + 2, 0, Math.PI * 2);
      ctx.fillStyle = laserColor;
      ctx.globalAlpha = headLife * 0.35;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(head.x, head.y, 4 * headLife + 1, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = headLife;
      ctx.fill();
      ctx.restore();

      laserRafRef.current = requestAnimationFrame(renderLaserFrame);
    } else {
      laserRafRef.current = null;
    }
  }, [laserColor]);

  useEffect(() => {
    return () => {
      if (laserRafRef.current !== null) {
        cancelAnimationFrame(laserRafRef.current);
      }
    };
  }, []);

  const getPdfCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    return { px: sx / zoom, py: sy / zoom, sx, sy };
  };

  const commitPendingText = () => {
    if (!pendingText) return;
    const trimmed = pendingText.value.trim();
    if (trimmed) {
      onAddAnnotation(pageNum, {
        id: crypto.randomUUID(),
        type: 'text',
        x: pendingText.x,
        y: pendingText.y,
        text: trimmed,
        color: activeColor,
        fontSize,
      });
    }
    setPendingText(null);
  };

  const applyPartialErase = (ax: number, ay: number, bx: number, by: number) => {
    const base = erasingDraftRef.current ?? annotations;
    const radius = Math.max(4, eraserSize / 2);
    const res = eraseAnnotationsAlongSegment(base, ax, ay, bx, by, radius);
    if (res.changed) {
      erasingChangedRef.current = true;
      erasingDraftRef.current = res.next;
      setErasingDraft(res.next);
    } else if (!erasingDraftRef.current) {
      erasingDraftRef.current = base;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (effectiveTool === 'hand' || e.button !== 0) return;

    if (pendingText) {
      commitPendingText();
      return;
    }

    const { px, py, sx, sy } = getPdfCoords(e);

    if (effectiveTool === 'select') {
      setSelectedAnnotId(null);
      return;
    }

    if (effectiveTool === 'eraser') {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      isErasingRef.current = true;
      erasingChangedRef.current = false;
      erasingDraftRef.current = annotations;
      lastErasePtRef.current = [px, py];
      setEraserPos({ x: sx, y: sy });
      applyPartialErase(px, py, px, py);
      return;
    }

    if (effectiveTool === 'laser') {
      laserPointsRef.current.push({ x: sx, y: sy, t: performance.now() });
      if (laserRafRef.current === null) {
        laserRafRef.current = requestAnimationFrame(renderLaserFrame);
      }
      return;
    }

    if (effectiveTool === 'text') {
      e.stopPropagation();
      setPendingText({ x: px, y: py, value: '' });
      return;
    }

    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;

    if (effectiveTool === 'highlight') {
      if (highlightStyle === 'pen') {
        const next: HighlightAnnotation = {
          id: crypto.randomUUID(),
          type: 'highlight',
          x: px,
          y: py,
          width: 0,
          height: 0,
          points: [[px, py]],
          strokeWidth: highlightWidth,
          color: activeColor,
          opacity: 0.44,
        };
        setDraftAnnot(next);
      } else {
        const next: HighlightAnnotation = {
          id: crypto.randomUUID(),
          type: 'highlight',
          x: px,
          y: py,
          width: 0,
          height: 0,
          color: activeColor,
          opacity: 0.42,
        };
        setDraftAnnot(next);
      }
    } else if (effectiveTool === 'underline') {
      const next: UnderlineAnnotation = {
        id: crypto.randomUUID(),
        type: 'underline',
        x1: px,
        y1: py,
        x2: px,
        y2: py,
        color: activeColor,
        thickness: underlineThickness,
        style: underlineStyle,
      };
      setDraftAnnot(next);
    } else if (effectiveTool === 'pen') {
      const next: PenAnnotation = {
        id: crypto.randomUUID(),
        type: 'pen',
        points: [[px, py]],
        color: activeColor,
        width: penStyle === 'marker' ? Math.max(strokeWidth * 2.2, 6) : strokeWidth,
        opacity: penStyle === 'marker' ? 0.42 : 0.96,
      };
      setDraftAnnot(next);
    } else if (effectiveTool === 'scale') {
      const next: MeasureAnnotation = {
        id: crypto.randomUUID(),
        type: 'scale',
        x1: px,
        y1: py,
        x2: px,
        y2: py,
        unit: scaleUnit,
        ratio: scaleRatio,
        color: '#2B59C3',
      };
      setDraftAnnot(next);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (effectiveTool === 'hand') return;
    const { px, py, sx, sy } = getPdfCoords(e);

    if (effectiveTool === 'eraser') {
      setEraserPos({ x: sx, y: sy });
      if (isErasingRef.current) {
        const prev = lastErasePtRef.current ?? [px, py];
        applyPartialErase(prev[0], prev[1], px, py);
        lastErasePtRef.current = [px, py];
      }
      return;
    }

    if (effectiveTool === 'laser') {
      laserPointsRef.current.push({ x: sx, y: sy, t: performance.now() });
      if (laserRafRef.current === null) {
        laserRafRef.current = requestAnimationFrame(renderLaserFrame);
      }
      return;
    }

    if (!isDrawingRef.current || !draftAnnot) return;

    if (draftAnnot.type === 'highlight') {
      if (draftAnnot.points) {
        const startPt = draftAnnot.points[0];
        const nextPt: [number, number] = e.shiftKey ? [px, startPt[1]] : [px, py];
        const last = draftAnnot.points[draftAnnot.points.length - 1];
        if (!last || Math.hypot(nextPt[0] - last[0], nextPt[1] - last[1]) > 1.2) {
          setDraftAnnot({
            ...draftAnnot,
            points: e.shiftKey ? [startPt, nextPt] : [...draftAnnot.points, nextPt],
          });
        }
      } else {
        setDraftAnnot({
          ...draftAnnot,
          width: px - draftAnnot.x,
          height: py - draftAnnot.y,
        });
      }
    } else if (draftAnnot.type === 'underline') {
      setDraftAnnot({
        ...draftAnnot,
        x2: px,
        y2: e.shiftKey ? py : draftAnnot.y1,
      });
    } else if (draftAnnot.type === 'pen') {
      const last = draftAnnot.points[draftAnnot.points.length - 1];
      if (!last || Math.hypot(px - last[0], py - last[1]) > 1.0) {
        setDraftAnnot({
          ...draftAnnot,
          points: [...draftAnnot.points, [px, py]],
        });
      }
    } else if (draftAnnot.type === 'scale') {
      let tx = px;
      let ty = py;
      if (e.shiftKey) {
        const dx = px - draftAnnot.x1;
        const dy = py - draftAnnot.y1;
        const angle = Math.atan2(dy, dx);
        const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        tx = draftAnnot.x1 + Math.cos(snapped) * len;
        ty = draftAnnot.y1 + Math.sin(snapped) * len;
      }
      setDraftAnnot({
        ...draftAnnot,
        x2: tx,
        y2: ty,
      });
    }
  };

  const handlePointerUp = () => {
    if (isErasingRef.current) {
      isErasingRef.current = false;
      const shouldCommit = erasingChangedRef.current && erasingDraftRef.current !== null;
      const nextList = erasingDraftRef.current;
      erasingChangedRef.current = false;
      erasingDraftRef.current = null;
      lastErasePtRef.current = null;
      setErasingDraft(null);
      if (shouldCommit && nextList) {
        onReplacePageAnnotations(pageNum, nextList);
      }
      return;
    }
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (!draftAnnot) return;

    let valid = false;
    if (draftAnnot.type === 'highlight') {
      valid = draftAnnot.points
        ? draftAnnot.points.length > 1
        : Math.abs(draftAnnot.width) > 4 && Math.abs(draftAnnot.height) > 4;
    } else if (draftAnnot.type === 'underline') {
      valid = Math.hypot(draftAnnot.x2 - draftAnnot.x1, draftAnnot.y2 - draftAnnot.y1) > 4;
    } else if (draftAnnot.type === 'pen') {
      valid = draftAnnot.points.length > 1;
    } else if (draftAnnot.type === 'scale') {
      valid = Math.hypot(draftAnnot.x2 - draftAnnot.x1, draftAnnot.y2 - draftAnnot.y1) > 4;
    }

    if (valid) {
      onAddAnnotation(pageNum, draftAnnot);
    }
    setDraftAnnot(null);
  };

  const cursorClass: Record<ToolMode, string> = {
    select: 'cursor-default',
    hand: 'cursor-grab active:cursor-grabbing',
    highlight: 'cursor-crosshair',
    underline: 'cursor-crosshair',
    pen: 'cursor-crosshair',
    eraser: 'cursor-none',
    text: 'cursor-text',
    scale: 'cursor-crosshair',
    laser: 'cursor-none',
  };

  const allRenderableAnnotations = erasingDraft ?? (draftAnnot ? [...annotations, draftAnnot] : annotations);

  return (
    <div
      ref={setCombinedRef}
      data-page-number={pageNum}
      className={`mx-auto flex flex-col items-center ${singlePageMode ? 'my-auto' : ''}`}
    >
      {/* SumatraPDF-Style Auto Section Divider Bar */}
      {sectionDivider && (
        <div
          style={{ width: `${displayWidth}px` }}
          className="mb-3 box-border flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 overflow-hidden rounded-xl border border-[var(--border-ink)] bg-[var(--bg-surface)] px-3 py-2"
        >
          <div className="flex min-w-0 flex-1 basis-[140px] items-center gap-2 overflow-hidden">
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                SECTION_BADGE_CLASSES[sectionDivider.index % SECTION_BADGE_CLASSES.length]
              }`}
            >
              <ListTree className="h-3 w-3 shrink-0" />
              Sec {String(sectionDivider.index + 1).padStart(2, '0')}
            </span>
            <span
              title={sectionDivider.section.title}
              className="min-w-0 flex-1 truncate font-display text-xs font-bold leading-snug text-[var(--ink)]"
            >
              {sectionDivider.section.title}
            </span>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-[var(--primary-blue)] tabular-nums">
              Page {pageNum}
            </span>
            <button
              type="button"
              onClick={() => onAskGeminiAboutSection(sectionDivider.section)}
              title="Ask Gemini about this section"
              className="sketch-btn-sm btn-yellow inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-0.5 text-[11px] font-semibold"
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              Ask Gemini
            </button>
          </div>
        </div>
      )}

      {/* Clean Flat PDF Page Sheet */}
      <div
        data-laser-active={effectiveTool === 'laser' ? 'true' : undefined}
        className={`group/page relative select-none bg-white ${cursorClass[effectiveTool]}`}
        style={{
          width: `${displayWidth}px`,
          height: `${displayHeight}px`,
          border: '1px solid var(--border-ink)',
          touchAction:
            effectiveTool === 'pen' ||
            effectiveTool === 'highlight' ||
            effectiveTool === 'underline' ||
            effectiveTool === 'eraser' ||
            effectiveTool === 'scale'
              ? 'none'
              : 'auto',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => setEraserPos(null)}
      >
        {/* Layer 1: High-DPI PDF.js Canvas */}
        <canvas
          ref={pdfCanvasRef}
          className="block bg-white"
          style={{
            filter: FILTER_CSS[readingFilter],
            width: `${displayWidth}px`,
            height: `${displayHeight}px`,
          }}
        />

        {/* Subtle Red Folded Corner Bookmark (click top-right corner to toggle) */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleBookmarkPage(pageNum);
          }}
          aria-label={
            isBookmarked
              ? `Remove bookmark from page ${pageNum}`
              : `Bookmark page ${pageNum}`
          }
          title={
            isBookmarked
              ? `${bookmarkLabel ? `Bookmark: ${bookmarkLabel}` : 'Bookmarked page'} (click to remove)`
              : 'Click corner to bookmark page'
          }
          className={`absolute right-0 top-0 z-20 h-10 w-10 ${
            isBookmarked ? 'opacity-100' : 'opacity-0 group-hover/page:opacity-85 focus-visible:opacity-100'
          }`}
        >
          {isBookmarked ? (
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none" className="block">
              <polygon points="0,0 40,0 40,40" fill="var(--bg-surface-alt)" />
              <polygon points="0,0 40,40 0,40" fill="var(--primary-red)" />
            </svg>
          ) : (
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none" className="block">
              <polygon points="10,0 40,0 40,30" fill="var(--primary-red-soft)" />
              <path d="M 18 8 L 32 22" stroke="var(--primary-red)" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          )}
        </button>

        {/* Layer 2: Interactive Vector Annotations Overlay */}
        <svg
          width={displayWidth}
          height={displayHeight}
          viewBox={`0 0 ${displayWidth} ${displayHeight}`}
          className="pointer-events-none absolute inset-0"
        >
          {allRenderableAnnotations.map((item) => {
            const isSelected = selectedAnnotId === item.id;

            if (item.type === 'highlight') {
              if (item.points && item.points.length >= 2) {
                const d = buildSmoothSvgPath(item.points, zoom);
                const sw = (item.strokeWidth ?? 16) * zoom;
                return (
                  <g
                    key={item.id}
                    className={effectiveTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''}
                    onClick={(e) => {
                      if (effectiveTool === 'select') {
                        e.stopPropagation();
                        setSelectedAnnotId(item.id);
                      }
                    }}
                  >
                    {isSelected && (
                      <path
                        d={d}
                        fill="none"
                        stroke="var(--primary-blue)"
                        strokeWidth={sw + 6}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeOpacity={0.35}
                      />
                    )}
                    <path
                      d={d}
                      fill="none"
                      stroke={item.color}
                      strokeOpacity={item.opacity}
                      strokeWidth={sw}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{
                        mixBlendMode: readingFilter === 'invert' ? 'screen' : 'multiply',
                      }}
                    />
                  </g>
                );
              }

              const x = (item.width >= 0 ? item.x : item.x + item.width) * zoom;
              const y = (item.height >= 0 ? item.y : item.y + item.height) * zoom;
              const w = Math.abs(item.width) * zoom;
              const h = Math.abs(item.height) * zoom;
              return (
                <g
                  key={item.id}
                  className={effectiveTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''}
                  onClick={(e) => {
                    if (effectiveTool === 'select') {
                      e.stopPropagation();
                      setSelectedAnnotId(item.id);
                    }
                  }}
                >
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx={2}
                    fill={item.color}
                    fillOpacity={item.opacity}
                    style={{
                      mixBlendMode: readingFilter === 'invert' ? 'screen' : 'multiply',
                    }}
                  />
                  {isSelected && (
                    <rect
                      x={x - 2}
                      y={y - 2}
                      width={w + 4}
                      height={h + 4}
                      fill="none"
                      stroke="var(--primary-blue)"
                      strokeWidth={2}
                      strokeDasharray="4 3"
                    />
                  )}
                </g>
              );
            }

            if (item.type === 'underline') {
              const sw = Math.max(1.2, item.thickness * zoom);
              const wavyD =
                item.style === 'wavy'
                  ? buildWavySvgPath(item.x1, item.y1, item.x2, item.y2, zoom, item.thickness)
                  : null;
              return (
                <g
                  key={item.id}
                  className={effectiveTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''}
                  onClick={(e) => {
                    if (effectiveTool === 'select') {
                      e.stopPropagation();
                      setSelectedAnnotId(item.id);
                    }
                  }}
                >
                  {isSelected && (
                    <line
                      x1={item.x1 * zoom}
                      y1={item.y1 * zoom}
                      x2={item.x2 * zoom}
                      y2={item.y2 * zoom}
                      stroke="var(--primary-blue)"
                      strokeWidth={sw + 7}
                      strokeLinecap="round"
                      strokeOpacity={0.3}
                    />
                  )}
                  {wavyD ? (
                    <path
                      d={wavyD}
                      fill="none"
                      stroke={item.color}
                      strokeWidth={sw}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : (
                    <line
                      x1={item.x1 * zoom}
                      y1={item.y1 * zoom}
                      x2={item.x2 * zoom}
                      y2={item.y2 * zoom}
                      stroke={item.color}
                      strokeWidth={sw}
                      strokeLinecap="round"
                    />
                  )}
                </g>
              );
            }

            if (item.type === 'pen') {
              const d = buildSmoothSvgPath(item.points, zoom);
              return (
                <g
                  key={item.id}
                  className={effectiveTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''}
                  onClick={(e) => {
                    if (effectiveTool === 'select') {
                      e.stopPropagation();
                      setSelectedAnnotId(item.id);
                    }
                  }}
                >
                  {isSelected && (
                    <path
                      d={d}
                      fill="none"
                      stroke="var(--primary-blue)"
                      strokeWidth={item.width * zoom + 5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeOpacity={0.32}
                    />
                  )}
                  <path
                    d={d}
                    fill="none"
                    stroke={item.color}
                    strokeOpacity={item.opacity ?? 0.96}
                    strokeWidth={item.width * zoom}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            }

            if (item.type === 'text') {
              const tx = item.x * zoom;
              const ty = item.y * zoom;
              const scaledFont = item.fontSize * zoom;
              const lines = item.text.split('\n');
              return (
                <g
                  key={item.id}
                  className={effectiveTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''}
                  onClick={(e) => {
                    if (effectiveTool === 'select') {
                      e.stopPropagation();
                      setSelectedAnnotId(item.id);
                    }
                  }}
                >
                  {isSelected && (
                    <rect
                      x={tx - 4}
                      y={ty - 4}
                      width={
                        Math.max(80, Math.max(...lines.map((l) => l.length)) * scaledFont * 0.62) + 8
                      }
                      height={lines.length * scaledFont * 1.35 + 8}
                      rx={4}
                      fill="rgba(43, 89, 195, 0.1)"
                      stroke="#2B59C3"
                      strokeWidth={1.6}
                      strokeDasharray="4 2"
                    />
                  )}
                  {lines.map((line, i) => (
                    <text
                      key={i}
                      x={tx}
                      y={ty + scaledFont + i * scaledFont * 1.3}
                      fill={item.color}
                      fontSize={scaledFont}
                      fontFamily="DM Sans, system-ui, sans-serif"
                      fontWeight={600}
                    >
                      {line}
                    </text>
                  ))}
                </g>
              );
            }

            if (item.type === 'scale') {
              const sx1 = item.x1 * zoom;
              const sy1 = item.y1 * zoom;
              const sx2 = item.x2 * zoom;
              const sy2 = item.y2 * zoom;
              const label = formatMeasurement(
                item.x1,
                item.y1,
                item.x2,
                item.y2,
                item.unit,
                item.ratio,
              );
              const angleDeg = Math.round(
                (Math.atan2(item.y2 - item.y1, item.x2 - item.x1) * 180) / Math.PI,
              );
              const midX = (sx1 + sx2) / 2;
              const midY = (sy1 + sy2) / 2 - 14;
              const tagW = Math.max(88, label.length * 7.8 + 46);

              return (
                <g
                  key={item.id}
                  className={effectiveTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''}
                  onClick={(e) => {
                    if (effectiveTool === 'select') {
                      e.stopPropagation();
                      setSelectedAnnotId(item.id);
                    }
                  }}
                >
                  <line
                    x1={sx1}
                    y1={sy1}
                    x2={sx2}
                    y2={sy2}
                    stroke={isSelected ? '#E63946' : item.color}
                    strokeWidth={2.4}
                  />
                  <circle cx={sx1} cy={sy1} r={4.5} fill={isSelected ? '#E63946' : item.color} />
                  <circle cx={sx2} cy={sy2} r={4.5} fill={isSelected ? '#E63946' : item.color} />
                  <rect
                    x={midX - tagW / 2}
                    y={midY - 12}
                    width={tagW}
                    height={24}
                    rx={5}
                    fill="#1D1D1F"
                    stroke="#FFC93C"
                    strokeWidth={1.8}
                  />
                  <text
                    x={midX}
                    y={midY + 3.5}
                    textAnchor="middle"
                    fill="#FFC93C"
                    fontSize={10.5}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={700}
                  >
                    {label} · {angleDeg}°
                  </text>
                </g>
              );
            }

            return null;
          })}
        </svg>

        {/* Layer 3: Inline Text Editor */}
        {pendingText && (
          <div
            className="absolute z-20"
            style={{
              left: `${pendingText.x * zoom}px`,
              top: `${pendingText.y * zoom}px`,
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <textarea
              ref={textInputRef}
              value={pendingText.value}
              onChange={(e) => setPendingText({ ...pendingText, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setPendingText(null);
                } else if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  commitPendingText();
                }
              }}
              onBlur={commitPendingText}
              placeholder="Type note… (Enter to place)"
              rows={1}
              className="sketch-input min-w-[180px] resize px-2 py-1 text-sm font-semibold outline-none"
              style={{
                color: activeColor,
                fontSize: `${fontSize * zoom}px`,
                lineHeight: 1.3,
              }}
            />
          </div>
        )}

        {/* Layer 4: Floating Delete Control for Selected Annotation */}
        {selectedAnnotId && effectiveTool === 'select' && (
          <div
            className="sketch-card absolute right-12 top-3 z-20 flex items-center gap-2 px-2.5 py-1.5"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-semibold text-[var(--ink-muted)]">Selected markup</span>
            <button
              type="button"
              onClick={() => {
                onDeleteAnnotation(pageNum, selectedAnnotId);
                setSelectedAnnotId(null);
              }}
              className="sketch-btn-sm btn-red inline-flex items-center gap-1 px-2 py-1 text-xs font-bold"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          </div>
        )}

        {/* Layer 5: Ephemeral Glowing Laser Pointer Canvas */}
        <canvas
          ref={laserCanvasRef}
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            width: `${displayWidth}px`,
            height: `${displayHeight}px`,
          }}
        />

        {/* Eraser Ring Indicator */}
        {effectiveTool === 'eraser' && eraserPos && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-20 rounded-full border-2 border-[var(--primary-red)] bg-[var(--primary-red)]/12"
            style={{
              width: `${Math.max(12, eraserSize * zoom)}px`,
              height: `${Math.max(12, eraserSize * zoom)}px`,
              left: `${eraserPos.x - Math.max(12, eraserSize * zoom) / 2}px`,
              top: `${eraserPos.y - Math.max(12, eraserSize * zoom) / 2}px`,
            }}
          />
        )}

        {/* Scale Tool Hint */}
        {effectiveTool === 'scale' && (
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-lg bg-[var(--primary-yellow)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--primary-yellow-ink)]">
            <Crosshair className="h-3 w-3" />
            Drag to measure · Hold Shift to snap 45° · 1:{scaleRatio} ({scaleUnit})
          </div>
        )}
      </div>

      {/* Page Indicator Caption in Continuous Scroll Mode */}
      {showPageBadge && totalPages > 1 && (
        <span className="mt-2.5 font-mono text-[11px] font-semibold text-[var(--primary-blue)] tabular-nums">
          Page {pageNum} / {totalPages}
          {isBookmarked ? ` · ${bookmarkLabel || 'Bookmarked'}` : ''}
        </span>
      )}
    </div>
  );
};

export const PDFCanvas: React.FC<PDFCanvasProps> = ({
  pdfBytes,
  docId,
  pageNumber,
  pageDirection = 'next',
  scrollRequest,
  scrollMode,
  fitMode,
  zoom,
  tool,
  penStyle,
  highlightStyle,
  highlightWidth,
  underlineStyle,
  underlineThickness,
  eraserSize,
  activeColor,
  strokeWidth,
  fontSize,
  readingFilter,
  scaleUnit,
  scaleRatio,
  laserColor,
  annotationsByPage,
  bookmarkedPages,
  bookmarksByPage,
  flatSections,
  showInlineDividers,
  onToggleBookmarkPage,
  onReadingProgressChange,
  onPageCountResolved,
  onSectionsExtracted,
  onSectionsLoadingChange,
  onAskGeminiAboutSection,
  onVisiblePageChange,
  onComputedZoom,
  onManualZoomChange,
  onAddAnnotation,
  onDeleteAnnotation,
  onReplacePageAnnotations,
  onDropFile,
  onOpenFileClick,
  onCreateBlankPdf,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefsMap = useRef<Map<number, HTMLDivElement>>(new Map());
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [firstPageSize, setFirstPageSize] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(
    null,
  );
  const prevZoomRef = useRef(zoom);
  const zoomAnchorRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const prevScrollBoxRef = useRef<{
    scrollLeft: number;
    scrollTop: number;
    scrollWidth: number;
    scrollHeight: number;
    clientWidth: number;
    clientHeight: number;
  }>({
    scrollLeft: 0,
    scrollTop: 0,
    scrollWidth: 0,
    scrollHeight: 0,
    clientWidth: 0,
    clientHeight: 0,
  });

  const effectiveTool: ToolMode = spacePressed ? 'hand' : tool;
  const bookmarkSet = useMemo(() => new Set(bookmarkedPages), [bookmarkedPages]);

  const registerPageRef = useCallback((pNum: number, el: HTMLDivElement | null) => {
    if (el) pageRefsMap.current.set(pNum, el);
    else pageRefsMap.current.delete(pNum);
  }, []);

  const sectionDividerByPage = useMemo(() => {
    const map = new Map<number, { section: PdfSectionItem; index: number }>();
    if (!showInlineDividers) return map;
    flatSections.forEach((sec, idx) => {
      if (!map.has(sec.page)) {
        map.set(sec.page, { section: sec, index: idx });
      }
    });
    return map;
  }, [flatSections, showInlineDividers]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement
        )
      ) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
        setIsPanning(false);
        panStartRef.current = null;
      }
    };
    const onBlur = () => {
      setSpacePressed(false);
      setIsPanning(false);
      panStartRef.current = null;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pdfBytes]);

  useEffect(() => {
    if (!pdfDoc || viewportSize.width <= 0 || viewportSize.height <= 0) return;
    if (fitMode === 'custom') return;

    let target = 1;
    if (fitMode === 'actual') {
      target = 1.0;
    } else if (fitMode === 'fit-width') {
      target = (viewportSize.width - 56) / firstPageSize.width;
    } else if (fitMode === 'fit-page') {
      const wScale = (viewportSize.width - 56) / firstPageSize.width;
      const hScale = (viewportSize.height - 56) / firstPageSize.height;
      target = Math.min(wScale, hScale);
    }

    const clamped = Math.max(0.25, Math.min(4.0, Number(target.toFixed(3))));
    if (Math.abs(clamped - zoom) > 0.01) {
      onComputedZoom(clamped);
    }
  }, [fitMode, viewportSize, firstPageSize, pdfDoc, zoom, onComputedZoom]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const captureScrollBox = () => {
      prevScrollBoxRef.current = {
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
        scrollWidth: el.scrollWidth,
        scrollHeight: el.scrollHeight,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
      };
    };
    captureScrollBox();
    el.addEventListener('scroll', captureScrollBox, { passive: true });
    return () => el.removeEventListener('scroll', captureScrollBox);
  }, [pdfDoc, scrollMode]);

  useLayoutEffect(() => {
    const oldZoom = prevZoomRef.current;
    prevZoomRef.current = zoom;
    const el = scrollContainerRef.current;
    const anchor = zoomAnchorRef.current;
    zoomAnchorRef.current = null;
    if (!el || !pdfDoc || fitMode !== 'custom' || Math.abs(zoom - oldZoom) < 0.001) {
      if (el) {
        prevScrollBoxRef.current = {
          scrollLeft: el.scrollLeft,
          scrollTop: el.scrollTop,
          scrollWidth: el.scrollWidth,
          scrollHeight: el.scrollHeight,
          clientWidth: el.clientWidth,
          clientHeight: el.clientHeight,
        };
      }
      return;
    }

    const prev = prevScrollBoxRef.current;
    if (prev.clientWidth <= 0 || prev.scrollWidth <= 0) return;

    const ratio = zoom / oldZoom;
    const rect = el.getBoundingClientRect();
    const anchorX = anchor
      ? Math.max(0, Math.min(el.clientWidth, anchor.clientX - rect.left))
      : el.clientWidth / 2;
    const anchorY = anchor
      ? Math.max(0, Math.min(el.clientHeight, anchor.clientY - rect.top))
      : el.clientHeight / 2;

    const pad = 28;
    if (prev.scrollWidth <= prev.clientWidth + 1) {
      const dxFromCenter = anchorX - prev.clientWidth / 2;
      el.scrollLeft = Math.max(0, el.scrollWidth / 2 + dxFromCenter * ratio - anchorX);
    } else {
      const contentX = prev.scrollLeft + anchorX - pad;
      el.scrollLeft = Math.max(0, contentX * ratio + pad - anchorX);
    }

    if (prev.scrollHeight <= prev.clientHeight + 1) {
      const dyFromCenter = anchorY - prev.clientHeight / 2;
      el.scrollTop = Math.max(0, el.scrollHeight / 2 + dyFromCenter * ratio - anchorY);
    } else {
      const contentY = prev.scrollTop + anchorY - pad;
      el.scrollTop = Math.max(0, contentY * ratio + pad - anchorY);
    }

    prevScrollBoxRef.current = {
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      scrollWidth: el.scrollWidth,
      scrollHeight: el.scrollHeight,
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
    };
  }, [zoom, pdfDoc, fitMode]);

  const onPageCountResolvedRef = useRef(onPageCountResolved);
  const onSectionsExtractedRef = useRef(onSectionsExtracted);
  const onSectionsLoadingRef = useRef(onSectionsLoadingChange);

  useEffect(() => {
    onPageCountResolvedRef.current = onPageCountResolved;
  }, [onPageCountResolved]);

  useEffect(() => {
    onSectionsExtractedRef.current = onSectionsExtracted;
  }, [onSectionsExtracted]);

  useEffect(() => {
    onSectionsLoadingRef.current = onSectionsLoadingChange;
  }, [onSectionsLoadingChange]);

  useEffect(() => {
    let cancelled = false;
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    setPdfDoc(null);
    setTotalPages(0);
    onSectionsExtractedRef.current({ sections: [], pageTexts: {} });

    const loadDoc = async () => {
      if (!pdfBytes) {
        setIsLoadingDoc(false);
        setLoadError(null);
        onSectionsLoadingRef.current(false);
        onReadingProgressChange?.(0);
        return;
      }

      setIsLoadingDoc(true);
      onSectionsLoadingRef.current(true);
      setLoadError(null);
      try {
        const loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(pdfBytes.slice(0)),
        });
        activeTask = loadingTask;
        loadingTaskRef.current = loadingTask;
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy().catch(() => {});
          return;
        }
        setPdfDoc(doc);
        setTotalPages(doc.numPages);
        onPageCountResolvedRef.current(doc.numPages);
        setIsLoadingDoc(false);

        extractPdfSectionsAndText(doc)
          .then((result) => {
            if (!cancelled && !doc.loadingTask?.destroyed) {
              onSectionsExtractedRef.current(result);
            }
          })
          .catch(() => {
            // non-fatal
          })
          .finally(() => {
            if (!cancelled) {
              onSectionsLoadingRef.current(false);
            }
          });
      } catch (err) {
        if (!cancelled) {
          console.error('PDF load error:', err);
          setLoadError('Unable to render this PDF file. Please verify it is a valid PDF document.');
          setIsLoadingDoc(false);
          onSectionsLoadingRef.current(false);
        }
      }
    };

    loadDoc();
    return () => {
      cancelled = true;
      setPdfDoc(null);
      setTotalPages(0);
      if (activeTask) {
        const taskToDestroy = activeTask;
        if (loadingTaskRef.current === taskToDestroy) {
          loadingTaskRef.current = null;
        }
        window.setTimeout(() => {
          taskToDestroy.destroy().catch(() => {});
        }, 0);
      }
    };
  }, [pdfBytes, docId]);

  // Report reading progress for single-page mode
  useEffect(() => {
    if (!pdfDoc || totalPages <= 0) {
      onReadingProgressChange?.(0);
      return;
    }
    if (scrollMode === 'single' || totalPages === 1) {
      onReadingProgressChange?.(pageNumber / totalPages);
    }
  }, [pdfDoc, scrollMode, pageNumber, totalPages, onReadingProgressChange]);

  // Track visible page AND real continuous scroll reading progress
  useEffect(() => {
    if (scrollMode !== 'scroll' || !pdfDoc || totalPages <= 1) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    let rafId: number | null = null;
    const updateScrollMetrics = () => {
      rafId = null;
      const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
      const ratio = Math.max(0, Math.min(1, container.scrollTop / maxScroll));
      onReadingProgressChange?.(ratio);

      const containerRect = container.getBoundingClientRect();
      const centerY = containerRect.top + containerRect.height * 0.42;

      let closestPage = pageNumber;
      let minDist = Infinity;

      pageRefsMap.current.forEach((el, pNum) => {
        const rect = el.getBoundingClientRect();
        const midY = (rect.top + rect.bottom) / 2;
        const dist = Math.abs(midY - centerY);
        if (dist < minDist) {
          minDist = dist;
          closestPage = pNum;
        }
      });

      if (closestPage !== pageNumber) {
        onVisiblePageChange(closestPage);
      }
    };

    const handleScroll = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(updateScrollMetrics);
      }
    };

    updateScrollMetrics();
    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [scrollMode, pdfDoc, totalPages, pageNumber, onVisiblePageChange, onReadingProgressChange]);

  useEffect(() => {
    if (!scrollRequest || scrollMode !== 'scroll') return;
    const el = pageRefsMap.current.get(scrollRequest.page);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
    }
  }, [scrollRequest, scrollMode]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
        const next = Math.max(0.25, Math.min(4.0, Number((zoom * factor).toFixed(2))));
        if (next !== zoom) {
          zoomAnchorRef.current = { clientX: e.clientX, clientY: e.clientY };
          prevScrollBoxRef.current = {
            scrollLeft: el.scrollLeft,
            scrollTop: el.scrollTop,
            scrollWidth: el.scrollWidth,
            scrollHeight: el.scrollHeight,
            clientWidth: el.clientWidth,
            clientHeight: el.clientHeight,
          };
          onManualZoomChange(next);
        }
      } else if (e.shiftKey && Math.abs(e.deltaY) > 0 && Math.abs(e.deltaX) === 0) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom, onManualZoomChange]);

  const handleContainerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (effectiveTool !== 'hand' || e.button !== 0) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    e.preventDefault();
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
    el.setPointerCapture(e.pointerId);
  };

  const handleContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    el.scrollLeft = panStartRef.current.scrollLeft - dx;
    el.scrollTop = panStartRef.current.scrollTop - dy;
  };

  const handleContainerPointerUp = () => {
    if (!isPanning) return;
    setIsPanning(false);
    panStartRef.current = null;
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && isSupportedDocumentFile(file)) {
      onDropFile(file);
    }
  };

  /* Clean Airy Drag-and-Drop Empty State */
  if (!pdfBytes) {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="flex flex-1 flex-col items-center justify-center bg-[var(--bg-canvas)] p-10"
      >
        <div
          className="w-full max-w-md rounded-2xl px-8 py-10 text-center"
          style={{
            backgroundColor: isDragOver ? 'var(--primary-yellow-soft)' : 'var(--bg-surface)',
            border: isDragOver
              ? '1px dashed var(--primary-blue)'
              : '1px solid var(--border-ink)',
          }}
        >
          <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary-yellow)] text-[var(--primary-yellow-ink)]">
            <FileUp className="h-5 w-5" />
          </div>
          <h2 className="font-display text-xl font-bold tracking-tight text-[var(--ink)]">
            {isDragOver ? 'Drop your document to open' : 'Open a document to begin reading'}
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[var(--ink-muted)]">
            Drag and drop a PDF, Word (.docx), Markdown, Text, RTF, HTML, CSV, or Image file here, choose one from your Library, or start a blank A4 sheet.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenFileClick}
              className="sketch-btn btn-red inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <FileUp className="h-4 w-4" />
              Open File
            </button>
            <button
              type="button"
              onClick={onCreateBlankPdf}
              className="sketch-btn btn-yellow inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-4 w-4" />
              New Studio Sheet
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pagesToRender =
    scrollMode === 'scroll'
      ? Array.from({ length: totalPages }, (_, i) => i + 1)
      : [Math.max(1, Math.min(pageNumber, totalPages || 1))];

  const singleSlideClass = '';

  return (
    <div
      ref={scrollContainerRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPointerDown={handleContainerPointerDown}
      onPointerMove={handleContainerPointerMove}
      onPointerUp={handleContainerPointerUp}
      className={`relative min-h-0 min-w-0 w-full flex-1 overflow-auto bg-[var(--bg-surface-alt)] ${
        effectiveTool === 'hand'
          ? isPanning
            ? 'cursor-grabbing select-none'
            : 'cursor-grab select-none'
          : ''
      }`}
    >
      <div className="flex min-h-full min-w-full w-fit flex-col gap-7 px-7 py-7">
        {pdfDoc &&
          pagesToRender.map((pNum) => (
            <PDFPageItem
              key={
                scrollMode === 'single'
                  ? `${docId || 'doc'}-single-${pNum}`
                  : `${docId || 'doc'}-p-${pNum}`
              }
              pdfDoc={pdfDoc}
              pageNum={pNum}
              totalPages={totalPages}
              showPageBadge={scrollMode === 'scroll'}
              singlePageMode={scrollMode === 'single'}
              isBookmarked={bookmarkSet.has(pNum)}
              bookmarkLabel={bookmarksByPage?.[pNum]?.label}
              pageSlideClass={singleSlideClass}
              sectionDivider={sectionDividerByPage.get(pNum)}
              onToggleBookmarkPage={onToggleBookmarkPage}
              onAskGeminiAboutSection={onAskGeminiAboutSection}
              zoom={zoom}
              effectiveTool={effectiveTool}
              penStyle={penStyle}
              highlightStyle={highlightStyle}
              highlightWidth={highlightWidth}
              underlineStyle={underlineStyle}
              underlineThickness={underlineThickness}
              eraserSize={eraserSize}
              activeColor={activeColor}
              strokeWidth={strokeWidth}
              fontSize={fontSize}
              readingFilter={readingFilter}
              scaleUnit={scaleUnit}
              scaleRatio={scaleRatio}
              laserColor={laserColor}
              annotations={annotationsByPage[pNum] || []}
              scrollRoot={scrollContainerRef.current}
              onAddAnnotation={onAddAnnotation}
              onDeleteAnnotation={onDeleteAnnotation}
              onReplacePageAnnotations={onReplacePageAnnotations}
              onFirstPageDimensions={pNum === 1 ? setFirstPageSize : undefined}
              registerPageRef={registerPageRef}
            />
          ))}
      </div>

      {isLoadingDoc && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--bg-surface-alt)]/90">
          <PencilLoader label="Sketching your PDF pages..." />
        </div>
      )}

      {loadError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[var(--bg-surface-alt)] p-6">
          <div className="sketch-card max-w-md p-6 text-center">
            <p className="text-sm font-bold text-[var(--primary-red)]">{loadError}</p>
          </div>
        </div>
      )}
    </div>
  );
};
