import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  MousePointer2,
  Hand,
  Highlighter,
  PenTool,
  Type,
  Ruler,
  Sparkles,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  PanelRight,
  Star,
  Bookmark,
  Download,
  LogIn,
  LogOut,
  Trash2,
  Maximize2,
  Minimize2,
  ScrollText,
  File,
  MoveHorizontal,
  Scan,
  ListTree,
  MessageSquareText,
  Crosshair,
  Underline,
  Eraser,
} from 'lucide-react';
import type {
  Annotation,
  CloudFile,
  FitMode,
  HighlightStyle,
  LibraryDocument,
  PageBookmark,
  PdfSectionItem,
  PenStyle,
  ReadingFilter,
  ScaleUnit,
  ScrollMode,
  StudioNote,
  ToolMode,
  UnderlineStyle,
} from './types';
import {
  DriveAuthError,
  downloadGoogleDrivePdf,
  googleSignIn,
  initAuth,
  listGoogleDrivePdfs,
  logout,
} from './lib/googleAuth';
import {
  addCollection,
  clearAllLocalData,
  DEFAULT_COLLECTIONS,
  deleteDocument,
  deleteNote,
  getAllCollections,
  getAllDocuments,
  getAllNotes,
  getDocumentBlob,
  requestPersistentLocalStorage,
  saveDocument,
  saveNote,
} from './lib/storage';
import { createStudioSheetPdf, exportAnnotatedPdf } from './lib/pdfExport';
import { findActiveSectionForPage, flattenSections } from './lib/pdfSections';
import {
  convertBufferToPdfBytes,
  convertFileToPdfBytes,
  isSupportedDocumentFile,
  SUPPORTED_FILE_ACCEPT,
} from './lib/documentConverter';
import { PDFCanvas } from './components/PDFCanvas';
import { LibrarySidebar, type LeftSidebarTab } from './components/LibrarySidebar';
import { StudioNotepad } from './components/StudioNotepad';
import { AskGeminiPanel } from './components/AskGeminiPanel';
import { SignedOutScreen } from './components/SignedOutScreen';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SketchThemeToggle } from './components/SketchThemeToggle';
import { subscribeToNativeFiles } from './lib/nativeFileOpen';

// Three solid primary colors + Ink
const TOOL_COLORS = [
  { hex: '#FFC93C', label: 'Solid Yellow' },
  { hex: '#E63946', label: 'Solid Red' },
  { hex: '#2B59C3', label: 'Solid Blue' },
  { hex: '#1D1D1F', label: 'Charcoal Ink' },
];

const LASER_COLORS = [
  { hex: '#E63946', label: 'Red Laser' },
  { hex: '#2B59C3', label: 'Blue Laser' },
  { hex: '#FFC93C', label: 'Yellow Laser' },
];

export default function App() {
  // Dual theme state: respects prefers-color-scheme, persists explicit choice in localStorage
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('atelier_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // ignore storage errors
    }
    return typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSchemeChange = (e: MediaQueryListEvent) => {
      try {
        if (!localStorage.getItem('atelier_theme')) {
          setIsDark(e.matches);
        }
      } catch {
        setIsDark(e.matches);
      }
    };
    mq.addEventListener('change', onSchemeChange);
    return () => mq.removeEventListener('change', onSchemeChange);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('atelier_theme', next ? 'dark' : 'light');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // Landing & Optional Google Auth state
  const [showLanding, setShowLanding] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Google Drive files
  const [googleDriveFiles, setGoogleDriveFiles] = useState<CloudFile[]>([]);
  const [googleDriveLoading, setGoogleDriveLoading] = useState(false);
  const [googleDriveError, setGoogleDriveError] = useState<string | null>(null);

  // Library & Active Document state
  const [collections, setCollections] = useState<string[]>([
    'All Documents',
    'Favorites',
    'Research',
    'Reading List',
  ]);
  const [selectedCollection, setSelectedCollection] = useState('All Documents');
  const [documents, setDocuments] = useState<LibraryDocument[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activePdfBytes, setActivePdfBytes] = useState<ArrayBuffer | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pageCount, setPageCount] = useState(1);
  const [pageDirection, setPageDirection] = useState<'next' | 'prev'>('next');
  const [readingProgress, setReadingProgress] = useState(0);
  const [scrollRequest, setScrollRequest] = useState<{ page: number; seq: number } | null>(null);

  // SumatraPDF-style Auto Sections & Extracted Page Text
  const [sections, setSections] = useState<PdfSectionItem[]>([]);
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const [pageTexts, setPageTexts] = useState<Record<number, string>>({});
  const [showInlineDividers, setShowInlineDividers] = useState(true);

  const flatSections = useMemo(() => flattenSections(sections), [sections]);
  const activeSection = useMemo(
    () => findActiveSectionForPage(flatSections, pageNumber),
    [flatSections, pageNumber],
  );

  // Reading layout & fit-to-screen state
  const [scrollMode, setScrollMode] = useState<ScrollMode>('scroll');
  const [fitMode, setFitMode] = useState<FitMode>('fit-width');
  const [zoom, setZoom] = useState(1.15);
  const [readingFilter, setReadingFilter] = useState<ReadingFilter>('original');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Editor tools state
  const [tool, setTool] = useState<ToolMode>('select');
  const [penStyle, setPenStyle] = useState<PenStyle>('ink');
  const [highlightStyle, setHighlightStyle] = useState<HighlightStyle>('pen');
  const [highlightWidth, setHighlightWidth] = useState(16);
  const [underlineStyle, setUnderlineStyle] = useState<UnderlineStyle>('straight');
  const [underlineThickness, setUnderlineThickness] = useState(2);
  const [eraserSize, setEraserSize] = useState(16);
  const [activeColor, setActiveColor] = useState('#FFC93C');
  const [strokeWidth, setStrokeWidth] = useState(2.2);
  const [fontSize, setFontSize] = useState(14);
  const [scaleUnit, setScaleUnit] = useState<ScaleUnit>('cm');
  const [scaleRatio, setScaleRatio] = useState(1);
  const [laserColor, setLaserColor] = useState('#E63946');
  const [undoHistory, setUndoHistory] = useState<Record<number, Annotation[][]>>({});
  const [redoHistory, setRedoHistory] = useState<Record<number, Annotation[][]>>({});

  // Left & Right Drawer states
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [leftTab, setLeftTab] = useState<LeftSidebarTab>('library');
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [rightTab, setRightTab] = useState<'notepad' | 'gemini'>('notepad');

  // Notepad state
  const [notes, setNotes] = useState<StudioNote[]>([]);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);

  // Export & Confirmation Dialogs
  const [toast, setToast] = useState<string | null>(null);
  const [confirmClearLocalOpen, setConfirmClearLocalOpen] = useState(false);
  const [docPendingDelete, setDocPendingDelete] = useState<LibraryDocument | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;
  const activeNote = notes.find((n) => n.id === activeNoteId) ?? notes[0] ?? null;

  useEffect(() => {
    setPageInput(String(pageNumber));
  }, [pageNumber]);

  useEffect(() => {
    setReadingProgress(0);
  }, [activeDocId]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const loadDriveFiles = useCallback(
    async (tokenOverride?: string, query = '') => {
      const token = tokenOverride ?? googleToken;
      if (!token) return;
      setGoogleDriveLoading(true);
      setGoogleDriveError(null);
      try {
        const files = await listGoogleDrivePdfs(token, query);
        setGoogleDriveFiles(files);
      } catch (err) {
        if (err instanceof DriveAuthError && err.status === 401) {
          setGoogleToken(null);
          setGoogleDriveError(err.message);
        } else {
          setGoogleDriveError(
            err instanceof Error ? err.message : 'Unable to load files from Google Drive.',
          );
        }
      } finally {
        setGoogleDriveLoading(false);
      }
    },
    [googleToken],
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setGoogleToken(accessToken);
      },
      () => {
        setUser(null);
        setGoogleToken(null);
      },
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (googleToken) {
      loadDriveFiles(googleToken);
    }
  }, [googleToken, loadDriveFiles]);

  useEffect(() => {
    let cancelled = false;
    requestPersistentLocalStorage();
    (async () => {
      const [cols, docs, allNotes] = await Promise.all([
        getAllCollections(),
        getAllDocuments(),
        getAllNotes(),
      ]);
      if (cancelled) return;
      setCollections(cols);
      setDocuments(docs);

      if (allNotes.length === 0) {
        const starter: StudioNote = {
          id: crypto.randomUUID(),
          docId: null,
          title: 'Quick Studio Notes',
          body: '',
          checklist: [],
          paperStyle: 'ruled',
          strokes: [],
          pinned: false,
          updatedAt: Date.now(),
        };
        await saveNote(starter);
        if (!cancelled) {
          setNotes([starter]);
          setActiveNoteId(starter.id);
        }
      } else {
        setNotes(allNotes);
        setActiveNoteId(allNotes[0].id);
      }

      if (docs.length > 0) {
        const first = docs[0];
        const blob = await getDocumentBlob(first.id);
        if (!cancelled && blob) {
          setActiveDocId(first.id);
          setActivePdfBytes(blob);
          setPageNumber(first.lastPage || 1);
          setPageCount(first.pageCount || 1);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setGoogleToken(res.accessToken);
        setShowLanding(false);
        setGoogleDriveError(null);
        showToast('Connected Google Drive');
      }
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      setAuthNotice('Sign-in was cancelled or blocked. You can still use Atelier PDF without signing in.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setGoogleToken(null);
    setGoogleDriveFiles([]);
    showToast('Signed out of Google · Local workspace remains available');
  };

  const handleEnterWorkspace = (initialFocus?: 'library' | 'notepad' | 'gemini') => {
    if (initialFocus === 'notepad') {
      setRightTab('notepad');
      setShowRightPanel(true);
    } else if (initialFocus === 'gemini') {
      setRightTab('gemini');
      setShowRightPanel(true);
    } else if (initialFocus === 'library') {
      setLeftTab('library');
      setShowLeftPanel(true);
    }
    setShowLanding(false);
  };

  const syncNoteForDocument = useCallback(
    async (docId: string, docName: string) => {
      const existing = notes.find((n) => n.docId === docId);
      if (existing) {
        setActiveNoteId(existing.id);
        return;
      }
      const created: StudioNote = {
        id: crypto.randomUUID(),
        docId,
        docName,
        title: docName.replace(/\.pdf$/i, ''),
        body: '',
        checklist: [],
        paperStyle: 'ruled',
        strokes: [],
        pinned: false,
        updatedAt: Date.now(),
      };
      await saveNote(created);
      setNotes((prev) => [created, ...prev]);
      setActiveNoteId(created.id);
    },
    [notes],
  );

  const handleOpenLibraryDoc = async (docId: string) => {
    const doc = documents.find((d) => d.id === docId);
    if (!doc) return;
    const blob = await getDocumentBlob(docId);
    if (!blob) {
      showToast('Could not read cached PDF bytes.');
      return;
    }
    setActiveDocId(doc.id);
    setActivePdfBytes(blob);
    setPageNumber(doc.lastPage || 1);
    setPageCount(doc.pageCount || 1);
    setUndoHistory({});
    setRedoHistory({});
    await syncNoteForDocument(doc.id, doc.name);
  };

  const importPdfBytes = async (
    name: string,
    bytes: ArrayBuffer,
    source: LibraryDocument['source'],
    cloudFileId?: string,
    convertedFrom?: string,
  ) => {
    const targetCol = selectedCollection === 'Favorites' ? 'All Documents' : selectedCollection;
    const cleanName = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.pdf`;
    const newDoc: LibraryDocument = {
      id: crypto.randomUUID(),
      name: cleanName,
      collection: targetCol,
      favorite: false,
      source,
      cloudFileId,
      pageCount: 1,
      lastPage: 1,
      size: bytes.byteLength,
      addedAt: Date.now(),
      updatedAt: Date.now(),
      annotations: {},
      bookmarkedPages: [],
    };
    await saveDocument(newDoc, bytes);
    setDocuments((prev) => [newDoc, ...prev]);
    setActiveDocId(newDoc.id);
    setActivePdfBytes(bytes.slice(0));
    setPageNumber(1);
    setPageCount(1);
    setUndoHistory({});
    setRedoHistory({});
    await syncNoteForDocument(newDoc.id, newDoc.name);
    showToast(
      convertedFrom
        ? `Opened ${newDoc.name} (converted from ${convertedFrom} on your PC)`
        : `Opened ${newDoc.name}`,
    );
  };

  const handleLocalFilePicked = async (file: File) => {
    if (!isSupportedDocumentFile(file)) {
      showToast('Unsupported file type. Try PDF, Word (.docx), Text, Markdown, HTML, CSV, RTF, or Image.');
      return;
    }
    setShowLanding(false);
    try {
      const { bytes, displayName, convertedFrom } = await convertFileToPdfBytes(file);
      await importPdfBytes(displayName, bytes, 'local', undefined, convertedFrom);
    } catch (err) {
      console.error('File open/conversion error:', err);
      showToast(
        err instanceof Error ? `Could not open ${file.name}: ${err.message}` : `Could not open ${file.name}.`,
      );
    }
  };

  // Files opened from the OS ("Open with", double-click, Share) in the Windows/Android apps.
  const handleLocalFilePickedRef = useRef(handleLocalFilePicked);
  handleLocalFilePickedRef.current = handleLocalFilePicked;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  useEffect(
    () =>
      subscribeToNativeFiles(
        (file) => {
          void handleLocalFilePickedRef.current(file);
        },
        (message) => showToastRef.current(message),
      ),
    [],
  );

  const handleCreateBlankPdf = async () => {
    setShowLanding(false);
    const pdfUint8 = await createStudioSheetPdf(`Studio Sheet ${documents.length + 1}`);
    const buffer = pdfUint8.buffer.slice(
      pdfUint8.byteOffset,
      pdfUint8.byteOffset + pdfUint8.byteLength,
    ) as ArrayBuffer;
    await importPdfBytes(`Studio Sheet ${documents.length + 1}.pdf`, buffer, 'local');
  };

  const handleOpenCloudPdf = async (file: CloudFile) => {
    try {
      if (!googleToken) {
        setGoogleDriveError('Please sign in to Google Drive again to download this file.');
        return;
      }
      const rawBuffer = await downloadGoogleDrivePdf(googleToken, file.id);
      const { bytes, displayName, convertedFrom } = await convertBufferToPdfBytes(
        file.name,
        rawBuffer,
      );
      await importPdfBytes(displayName, bytes, 'google', file.id, convertedFrom);
    } catch (err) {
      if (err instanceof DriveAuthError && err.status === 401) {
        setGoogleToken(null);
        setGoogleDriveError(err.message);
      } else {
        showToast(err instanceof Error ? err.message : 'Failed to open Google Drive file.');
      }
    }
  };

  const updateActiveDoc = useCallback(
    (updater: (doc: LibraryDocument) => LibraryDocument) => {
      if (!activeDocId) return;
      setDocuments((prev) =>
        prev.map((d) => {
          if (d.id !== activeDocId) return d;
          const next = updater(d);
          saveDocument(next).catch(console.error);
          return next;
        }),
      );
    },
    [activeDocId],
  );

  const docBookmarks = useMemo<PageBookmark[]>(() => {
    if (!activeDoc) return [];
    const byPage = new Map<number, PageBookmark>();
    for (const bm of activeDoc.bookmarks || []) {
      byPage.set(bm.page, bm);
    }
    for (const pg of activeDoc.bookmarkedPages || []) {
      if (!byPage.has(pg)) {
        byPage.set(pg, {
          id: `legacy-${pg}`,
          page: pg,
          label: `Page ${pg}`,
          createdAt: activeDoc.updatedAt || Date.now(),
        });
      }
    }
    return Array.from(byPage.values()).sort((a, b) => a.page - b.page);
  }, [activeDoc]);

  const bookmarksByPage = useMemo<Record<number, PageBookmark>>(() => {
    const map: Record<number, PageBookmark> = {};
    for (const bm of docBookmarks) {
      map[bm.page] = bm;
    }
    return map;
  }, [docBookmarks]);

  const handleAddOrUpdateBookmark = useCallback(
    (targetPage: number, label: string) => {
      if (!activeDocId) return;
      const cleanLabel = label.trim() || `Page ${targetPage}`;
      updateActiveDoc((d) => {
        const existingMap = new Map<number, PageBookmark>();
        for (const bm of d.bookmarks || []) existingMap.set(bm.page, bm);
        for (const pg of d.bookmarkedPages || []) {
          if (!existingMap.has(pg)) {
            existingMap.set(pg, {
              id: `legacy-${pg}`,
              page: pg,
              label: `Page ${pg}`,
              createdAt: d.updatedAt || Date.now(),
            });
          }
        }
        const prev = existingMap.get(targetPage);
        existingMap.set(targetPage, {
          id: prev?.id || crypto.randomUUID(),
          page: targetPage,
          label: cleanLabel,
          createdAt: prev?.createdAt || Date.now(),
        });
        const nextBookmarks = Array.from(existingMap.values()).sort((a, b) => a.page - b.page);
        return {
          ...d,
          bookmarks: nextBookmarks,
          bookmarkedPages: nextBookmarks.map((b) => b.page),
          updatedAt: Date.now(),
        };
      });
      showToast(`Saved bookmark "${cleanLabel}" (Page ${targetPage})`);
    },
    [activeDocId, updateActiveDoc, showToast],
  );

  const handleRemoveBookmark = useCallback(
    (targetPage: number) => {
      if (!activeDocId) return;
      updateActiveDoc((d) => {
        const nextBookmarks = (d.bookmarks || []).filter((b) => b.page !== targetPage);
        const nextPages = (d.bookmarkedPages || []).filter((p) => p !== targetPage);
        return {
          ...d,
          bookmarks: nextBookmarks,
          bookmarkedPages: nextPages,
          updatedAt: Date.now(),
        };
      });
      showToast(`Removed bookmark on page ${targetPage}`);
    },
    [activeDocId, updateActiveDoc, showToast],
  );

  const handleToggleBookmarkPage = useCallback(
    (targetPage: number) => {
      if (!activeDocId) return;
      const isRemoving = Boolean(bookmarksByPage[targetPage]);
      if (isRemoving) {
        handleRemoveBookmark(targetPage);
      } else {
        const secForPage = findActiveSectionForPage(flatSections, targetPage);
        const defaultLabel =
          secForPage && secForPage.page === targetPage
            ? secForPage.title
            : `Page ${targetPage}`;
        handleAddOrUpdateBookmark(targetPage, defaultLabel);
      }
    },
    [
      activeDocId,
      bookmarksByPage,
      flatSections,
      handleAddOrUpdateBookmark,
      handleRemoveBookmark,
    ],
  );

  const handlePageCountResolved = useCallback(
    (count: number) => {
      setPageCount(count);
      updateActiveDoc((d) => (d.pageCount === count ? d : { ...d, pageCount: count }));
    },
    [updateActiveDoc],
  );

  const handleSectionsExtracted = useCallback(
    (payload: { sections: PdfSectionItem[]; pageTexts: Record<number, string> }) => {
      setSections(payload.sections);
      setPageTexts(payload.pageTexts);
    },
    [],
  );

  const handleVisiblePageChange = useCallback(
    (visiblePage: number) => {
      setPageNumber(visiblePage);
      updateActiveDoc((d) => (d.lastPage === visiblePage ? d : { ...d, lastPage: visiblePage }));
    },
    [updateActiveDoc],
  );

  const goToPage = useCallback(
    (target: number) => {
      const clamped = Math.max(1, Math.min(pageCount, target));
      setPageDirection((prevDir) => {
        if (clamped > pageNumber) return 'next';
        if (clamped < pageNumber) return 'prev';
        return prevDir;
      });
      setPageNumber(clamped);
      setScrollRequest((prev) => ({ page: clamped, seq: (prev?.seq ?? 0) + 1 }));
      updateActiveDoc((d) => ({ ...d, lastPage: clamped }));
    },
    [pageCount, pageNumber, updateActiveDoc],
  );

  const handleManualZoomChange = useCallback((nextZoom: number) => {
    setFitMode('custom');
    setZoom(Math.max(0.25, Math.min(4.0, Number(nextZoom.toFixed(2)))));
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      const filling = showLeftPanel || showRightPanel;
      setShowLeftPanel(!filling);
      setShowRightPanel(!filling);
      setIsFullscreen(filling);
    }
  };

  // Toggle Left Sidebar buttons (Library vs Sections)
  const handleToggleLeftMode = (target: LeftSidebarTab) => {
    if (showLeftPanel && leftTab === target) {
      setShowLeftPanel(false);
    } else {
      setLeftTab(target);
      setShowLeftPanel(true);
    }
  };

  // Toggle Right Sidebar buttons (Notepad vs Ask Gemini)
  const handleToggleRightMode = (target: 'notepad' | 'gemini') => {
    if (showRightPanel && rightTab === target) {
      setShowRightPanel(false);
    } else {
      setRightTab(target);
      setShowRightPanel(true);
    }
  };

  const handleAskGeminiAboutSection = useCallback(
    (sec: PdfSectionItem) => {
      goToPage(sec.page);
      setRightTab('gemini');
      setShowRightPanel(true);
      showToast(`Ask Gemini ready for "${sec.title}" (Page ${sec.page})`);
    },
    [goToPage, showToast],
  );

  const pushPageUndoSnapshot = useCallback((targetPage: number, previous: Annotation[]) => {
    setUndoHistory((prev) => {
      const existing = prev[targetPage] || [];
      return {
        ...prev,
        [targetPage]: [...existing.slice(-39), previous],
      };
    });
    setRedoHistory((prev) => ({ ...prev, [targetPage]: [] }));
  }, []);

  const handleAddAnnotation = useCallback(
    (targetPage: number, annot: Annotation) => {
      setPageNumber(targetPage);
      const current = activeDoc?.annotations[targetPage] || [];
      pushPageUndoSnapshot(targetPage, current);
      updateActiveDoc((d) => ({
        ...d,
        updatedAt: Date.now(),
        annotations: {
          ...d.annotations,
          [targetPage]: [...(d.annotations[targetPage] || []), annot],
        },
      }));
    },
    [activeDoc, pushPageUndoSnapshot, updateActiveDoc],
  );

  const handleDeleteAnnotation = useCallback(
    (targetPage: number, id: string) => {
      const current = activeDoc?.annotations[targetPage] || [];
      pushPageUndoSnapshot(targetPage, current);
      updateActiveDoc((d) => ({
        ...d,
        updatedAt: Date.now(),
        annotations: {
          ...d.annotations,
          [targetPage]: (d.annotations[targetPage] || []).filter((a) => a.id !== id),
        },
      }));
    },
    [activeDoc, pushPageUndoSnapshot, updateActiveDoc],
  );

  const handleReplacePageAnnotations = useCallback(
    (targetPage: number, nextAnnotations: Annotation[]) => {
      setPageNumber(targetPage);
      const current = activeDoc?.annotations[targetPage] || [];
      pushPageUndoSnapshot(targetPage, current);
      updateActiveDoc((d) => ({
        ...d,
        updatedAt: Date.now(),
        annotations: {
          ...d.annotations,
          [targetPage]: nextAnnotations,
        },
      }));
    },
    [activeDoc, pushPageUndoSnapshot, updateActiveDoc],
  );

  const handleUndo = useCallback(() => {
    if (!activeDoc) return;
    const current = activeDoc.annotations[pageNumber] || [];
    const stack = undoHistory[pageNumber] || [];

    if (stack.length > 0) {
      const previous = stack[stack.length - 1];
      setUndoHistory((prev) => ({
        ...prev,
        [pageNumber]: stack.slice(0, -1),
      }));
      setRedoHistory((prev) => ({
        ...prev,
        [pageNumber]: [...(prev[pageNumber] || []).slice(-39), current],
      }));
      updateActiveDoc((d) => ({
        ...d,
        updatedAt: Date.now(),
        annotations: {
          ...d.annotations,
          [pageNumber]: previous,
        },
      }));
      return;
    }

    if (current.length === 0) return;
    setRedoHistory((prev) => ({
      ...prev,
      [pageNumber]: [...(prev[pageNumber] || []).slice(-39), current],
    }));
    updateActiveDoc((d) => ({
      ...d,
      updatedAt: Date.now(),
      annotations: {
        ...d.annotations,
        [pageNumber]: current.slice(0, -1),
      },
    }));
  }, [activeDoc, pageNumber, undoHistory, updateActiveDoc]);

  const handleRedo = useCallback(() => {
    if (!activeDoc) return;
    const stack = redoHistory[pageNumber] || [];
    if (stack.length === 0) return;
    const current = activeDoc.annotations[pageNumber] || [];
    const restored = stack[stack.length - 1];
    setRedoHistory((prev) => ({
      ...prev,
      [pageNumber]: stack.slice(0, -1),
    }));
    setUndoHistory((prev) => ({
      ...prev,
      [pageNumber]: [...(prev[pageNumber] || []).slice(-39), current],
    }));
    updateActiveDoc((d) => ({
      ...d,
      updatedAt: Date.now(),
      annotations: {
        ...d.annotations,
        [pageNumber]: restored,
      },
    }));
  }, [activeDoc, pageNumber, redoHistory, updateActiveDoc]);

  const handleClearPageAnnotations = () => {
    if (!activeDoc) return;
    const current = activeDoc.annotations[pageNumber] || [];
    if (current.length === 0) return;
    pushPageUndoSnapshot(pageNumber, current);
    updateActiveDoc((d) => ({
      ...d,
      updatedAt: Date.now(),
      annotations: {
        ...d.annotations,
        [pageNumber]: [],
      },
    }));
    showToast(`Cleared annotations on page ${pageNumber}`);
  };

  const handleDownloadAnnotatedPdf = async () => {
    if (!activeDoc || !activePdfBytes) return;
    try {
      const exported = await exportAnnotatedPdf(activePdfBytes, activeDoc.annotations);
      const base = activeDoc.name.replace(/\.[^.]+$/i, '');
      const fileName = `${base}-annotated.pdf`;
      const blob = new Blob([new Uint8Array(exported)], { type: 'application/pdf' });

      // Prefer native PC Save dialog when available outside sandboxed iframes, with clean download fallback
      const picker = (
        window as unknown as {
          showSaveFilePicker?: (opts: {
            suggestedName: string;
            types: Array<{ description: string; accept: Record<string, string[]> }>;
          }) => Promise<{
            createWritable: () => Promise<{
              write: (data: Blob) => Promise<void>;
              close: () => Promise<void>;
            }>;
          }>;
        }
      ).showSaveFilePicker;

      if (picker) {
        try {
          const handle = await picker({
            suggestedName: fileName,
            types: [{ description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          showToast(`Saved ${fileName} to your PC`);
          return;
        } catch (pickerErr) {
          if (pickerErr instanceof DOMException && pickerErr.name === 'AbortError') {
            return;
          }
          // Fall back to standard browser download (e.g. inside iframe contexts)
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Saved ${fileName} to your PC`);
    } catch (err) {
      console.error('PDF export error:', err);
      showToast('Failed to save PDF to PC.');
    }
  };

  const handleConfirmClearLocalData = async () => {
    await clearAllLocalData();
    const freshNote: StudioNote = {
      id: crypto.randomUUID(),
      docId: null,
      title: 'Quick Studio Notes',
      body: '',
      checklist: [],
      paperStyle: 'ruled',
      strokes: [],
      pinned: false,
      updatedAt: Date.now(),
    };
    await saveNote(freshNote);
    setCollections([...DEFAULT_COLLECTIONS]);
    setSelectedCollection('All Documents');
    setDocuments([]);
    setActiveDocId(null);
    setActivePdfBytes(null);
    setPageNumber(1);
    setPageCount(1);
    setSections([]);
    setPageTexts({});
    setUndoHistory({});
    setRedoHistory({});
    setReadingProgress(0);
    setNotes([freshNote]);
    setActiveNoteId(freshNote.id);
    setConfirmClearLocalOpen(false);
    showToast('Cleared all local data stored on this PC');
  };

  const handleCreateCollection = async (name: string) => {
    await addCollection(name);
    const updated = await getAllCollections();
    setCollections(updated);
    setSelectedCollection(name);
  };

  const handleToggleFavorite = (docId: string) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const next = { ...d, favorite: !d.favorite };
        saveDocument(next).catch(console.error);
        return next;
      }),
    );
  };

  const handleMoveDocumentCollection = (docId: string, collection: string) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const next = { ...d, collection };
        saveDocument(next).catch(console.error);
        return next;
      }),
    );
  };

  const handleConfirmDeleteDocument = async () => {
    if (!docPendingDelete) return;
    const id = docPendingDelete.id;
    await deleteDocument(id);
    setDocuments((prev) => prev.filter((d) => d.id !== id));
    if (activeDocId === id) {
      setActiveDocId(null);
      setActivePdfBytes(null);
      setReadingProgress(0);
    }
    setDocPendingDelete(null);
    showToast('Removed document from local library');
  };

  const handleCreateNote = async (attachToDoc: boolean) => {
    const note: StudioNote = {
      id: crypto.randomUUID(),
      docId: attachToDoc ? activeDocId : null,
      docName: attachToDoc && activeDoc ? activeDoc.name : undefined,
      title:
        attachToDoc && activeDoc
          ? `${activeDoc.name.replace(/\.pdf$/i, '')} Notes`
          : 'Untitled Note',
      body: '',
      checklist: [],
      paperStyle: 'ruled',
      strokes: [],
      pinned: false,
      updatedAt: Date.now(),
    };
    await saveNote(note);
    setNotes((prev) => [note, ...prev]);
    setActiveNoteId(note.id);
  };

  const handleUpdateNote = (updated: StudioNote) => {
    setNotes((prev) =>
      prev
        .map((n) => (n.id === updated.id ? updated : n))
        .sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt)),
    );
    saveNote(updated).catch(console.error);
  };

  const handleDeleteNote = async (noteId: string) => {
    await deleteNote(noteId);
    setNotes((prev) => {
      const remaining = prev.filter((n) => n.id !== noteId);
      if (activeNoteId === noteId) {
        setActiveNoteId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
  };

  const handleSendGeminiToNotepad = (answerText: string) => {
    const header = activeDoc ? `[Page ${pageNumber}] Gemini Note:\n` : 'Gemini Note:\n';
    if (activeNote) {
      const sep = activeNote.body.trim() ? '\n\n' : '';
      handleUpdateNote({
        ...activeNote,
        body: `${activeNote.body}${sep}${header}${answerText}`,
        updatedAt: Date.now(),
      });
      showToast('Added Gemini response to active note');
    } else {
      const fresh: StudioNote = {
        id: crypto.randomUUID(),
        docId: activeDocId,
        docName: activeDoc?.name,
        title: activeDoc ? `${activeDoc.name.replace(/\.pdf$/i, '')} Notes` : 'Gemini Notes',
        body: `${header}${answerText}`,
        checklist: [],
        paperStyle: 'ruled',
        strokes: [],
        pinned: false,
        updatedAt: Date.now(),
      };
      saveNote(fresh).catch(console.error);
      setNotes((prev) => [fresh, ...prev]);
      setActiveNoteId(fresh.id);
      showToast('Created note from Gemini response');
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    if (showLanding) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleDownloadAnnotatedPdf();
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'v') setTool('select');
      else if (key === 'g') setTool('hand');
      else if (key === 'h') {
        setTool('highlight');
        setActiveColor('#FFC93C');
      } else if (key === 'u') {
        setTool('underline');
        setActiveColor('#E63946');
      } else if (key === 'p') {
        setTool('pen');
        setActiveColor('#E63946');
      } else if (key === 'e') {
        setTool('eraser');
      } else if (key === 't') {
        setTool('text');
        setActiveColor('#1D1D1F');
      } else if (key === 'm') setTool('scale');
      else if (key === 'l') setTool('laser');
      else if (key === 'b' && activePdfBytes) handleToggleBookmarkPage(pageNumber);
      else if (e.key === 'ArrowLeft' && activePdfBytes) goToPage(pageNumber - 1);
      else if (e.key === 'ArrowRight' && activePdfBytes) goToPage(pageNumber + 1);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showLanding, activePdfBytes, pageNumber, goToPage, handleUndo, handleRedo, handleToggleBookmarkPage]);

  if (showLanding) {
    return (
      <SignedOutScreen
        onEnterWorkspace={handleEnterWorkspace}
        onOpenLocalFile={handleLocalFilePicked}
        onCreateBlankPdf={handleCreateBlankPdf}
        onSignIn={handleGoogleLogin}
        isSigningIn={isLoggingIn}
        userEmail={user?.email ?? null}
        localDocCount={documents.length}
        notice={authNotice}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
      />
    );
  }

  const currentPageAnnotations = activeDoc?.annotations[pageNumber] || [];
  const totalAnnotations = activeDoc
    ? Object.values(activeDoc.annotations).reduce((sum, arr) => sum + arr.length, 0)
    : 0;
  const bookmarkedPages = docBookmarks.map((b) => b.page);
  const isCurrentPageBookmarked = Boolean(bookmarksByPage[pageNumber]);
  const clampedProgress = Math.max(0, Math.min(1, readingProgress));
  const progressPercent = Math.round(clampedProgress * 100);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink)]">
      <input
        ref={fileInputRef}
        type="file"
        accept={SUPPORTED_FILE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleLocalFilePicked(f);
          e.target.value = '';
        }}
      />

      {/* Thin Primary Accent Strip */}
      <div className="grid h-1 w-full shrink-0 grid-cols-3">
        <div className="bg-[var(--primary-red)]" />
        <div className="bg-[var(--primary-blue)]" />
        <div className="bg-[var(--primary-yellow)]" />
      </div>

      {/* Top Header */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-6 border-b border-[var(--border-ink)] bg-[var(--bg-surface)] px-5">
        <button
          type="button"
          onClick={() => setShowLanding(true)}
          title="Back to start page"
          className="flex shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-lg px-1 py-1 hover:opacity-85"
        >
          <svg width="22" height="16" viewBox="0 0 22 16" fill="none" aria-hidden="true">
            <rect x="0" y="0" width="6" height="16" rx="1.5" fill="var(--primary-red)" />
            <rect x="8" y="0" width="6" height="16" rx="1.5" fill="var(--primary-blue)" />
            <rect x="16" y="0" width="6" height="16" rx="1.5" fill="var(--primary-yellow)" />
          </svg>
          <span className="font-display text-base font-bold tracking-tight text-[var(--ink)]">
            Atelier PDF
          </span>
        </button>

        <div className="flex min-w-0 items-center gap-2 text-xs text-[var(--ink-muted)]">
          {activeDoc ? (
            <>
              <span className="max-w-[240px] truncate font-semibold text-[var(--ink)]">
                {activeDoc.name}
              </span>
              {activeSection && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="max-w-[200px] truncate font-semibold text-[var(--primary-blue)]">
                    {activeSection.title}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="shrink-0 whitespace-nowrap rounded-md bg-[var(--primary-blue-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--primary-blue)] tabular-nums">
                Page {pageNumber} / {pageCount}
              </span>
              {totalAnnotations > 0 && (
                <span className="hidden shrink-0 whitespace-nowrap rounded-md bg-[var(--primary-yellow-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--ink)] tabular-nums md:inline">
                  {totalAnnotations} {totalAnnotations === 1 ? 'markup' : 'markups'}
                </span>
              )}
            </>
          ) : (
            <span className="whitespace-nowrap font-medium">No document open</span>
          )}
        </div>

        <div className="relative flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            disabled={!activeDoc}
            onClick={handleDownloadAnnotatedPdf}
            title="Save annotated PDF directly to your PC (Ctrl+S)"
            className="sketch-btn btn-red inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs font-bold disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            Save to PC
          </button>

          {user ? (
            <button
              type="button"
              onClick={handleLogout}
              title={`Sign out (${user.email || 'Google'})`}
              className="sketch-btn-sm btn-paper inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 text-xs font-bold"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isLoggingIn}
              title="Optional: Connect Google Drive to import PDFs onto your PC"
              className="sketch-btn-sm btn-paper inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 text-xs font-bold disabled:opacity-45"
            >
              <LogIn className="h-3.5 w-3.5 text-[var(--primary-blue)]" />
              <span className="hidden sm:inline">
                {isLoggingIn ? 'Connecting...' : 'Sign in'}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* Studio Workspace Control Bar */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-ink)] bg-[var(--bg-canvas)] px-4">
        {/* Left: Blue Library, Yellow Sections, Favorite & Red Bookmark Dog-Ear */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => handleToggleLeftMode('library')}
            data-sketch-active={showLeftPanel && leftTab === 'library' ? 'true' : undefined}
            className={`sketch-btn-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold ${
              showLeftPanel && leftTab === 'library' ? 'btn-blue' : 'btn-paper'
            }`}
          >
            <PanelLeft className="h-3.5 w-3.5" />
            Library
          </button>

          <button
            type="button"
            onClick={() => handleToggleLeftMode('sections')}
            title="Sumatra-style Auto Section Divider"
            data-sketch-active={showLeftPanel && leftTab === 'sections' ? 'true' : undefined}
            className={`sketch-btn-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold ${
              showLeftPanel && leftTab === 'sections' ? 'btn-yellow' : 'btn-paper'
            }`}
          >
            <ListTree className="h-3.5 w-3.5" />
            Sections
          </button>

          {activeDoc && (
            <>
              <button
                type="button"
                onClick={() => handleToggleFavorite(activeDoc.id)}
                title={activeDoc.favorite ? 'Remove from Favorites' : 'Favorite document'}
                data-sketch-active={activeDoc.favorite ? 'true' : undefined}
                className={`sketch-btn-sm p-1.5 ${activeDoc.favorite ? 'btn-yellow' : 'btn-paper'}`}
              >
                <Star className={`h-3.5 w-3.5 ${activeDoc.favorite ? 'fill-current' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => handleToggleBookmarkPage(pageNumber)}
                title={
                  isCurrentPageBookmarked
                    ? `Remove dog-ear bookmark on page ${pageNumber}`
                    : `Bookmark page ${pageNumber} (dog-ear corner)`
                }
                data-sketch-active={isCurrentPageBookmarked ? 'true' : undefined}
                className={`sketch-btn-sm inline-flex shrink-0 items-center gap-1 px-2 py-1.5 text-xs font-bold ${
                  isCurrentPageBookmarked ? 'btn-red' : 'btn-paper'
                }`}
              >
                <Bookmark
                  className={`h-3.5 w-3.5 ${isCurrentPageBookmarked ? 'fill-current' : ''}`}
                />
                <span className="hidden xl:inline">
                  {isCurrentPageBookmarked ? 'Bookmarked' : 'Bookmark'}
                </span>
              </button>
            </>
          )}
        </div>

        {/* Center: Blue Page Navigation, Scroll/Single Mode, Zoom & Fit-to-Screen, Reading Filter */}
        <div className="flex items-center gap-2 overflow-x-auto py-1">
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!activePdfBytes || pageNumber <= 1}
              onClick={() => goToPage(pageNumber - 1)}
              title="Previous page (Left Arrow)"
              className="sketch-btn-sm btn-paper p-1 disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4 text-[var(--primary-blue)]" />
            </button>
            <div className="flex items-center gap-1 font-mono text-xs font-bold text-[var(--ink)] tabular-nums">
              <input
                type="text"
                aria-label="Current page"
                disabled={!activePdfBytes}
                value={activePdfBytes ? pageInput : '0'}
                onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const parsed = parseInt(pageInput, 10);
                    if (!Number.isNaN(parsed)) goToPage(parsed);
                  }
                }}
                onBlur={() => {
                  const parsed = parseInt(pageInput, 10);
                  if (!Number.isNaN(parsed)) goToPage(parsed);
                  else setPageInput(String(pageNumber));
                }}
                className="sketch-input w-10 py-0.5 text-center text-xs font-bold text-[var(--primary-blue)] disabled:opacity-45"
              />
              <span className="text-[var(--ink-muted)]">/ {activePdfBytes ? pageCount : 0}</span>
            </div>
            <button
              type="button"
              disabled={!activePdfBytes || pageNumber >= pageCount}
              onClick={() => goToPage(pageNumber + 1)}
              title="Next page (Right Arrow)"
              className="sketch-btn-sm btn-paper p-1 disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4 text-[var(--primary-blue)]" />
            </button>
          </div>

          <div className="h-4 w-px shrink-0 bg-[var(--border-ink)]" />

          {/* Continuous Scroll vs Single Page Mode Switch */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-[var(--bg-surface-alt)] p-0.5">
            <button
              type="button"
              onClick={() => setScrollMode('scroll')}
              title="Continuous vertical page scroll"
              className={`sketch-btn-sm inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1 text-[11px] font-semibold ${
                scrollMode === 'scroll' ? 'btn-blue' : 'btn-paper'
              }`}
            >
              <ScrollText className="h-3 w-3" />
              Scroll
            </button>
            <button
              type="button"
              onClick={() => setScrollMode('single')}
              title="Single page view"
              className={`sketch-btn-sm inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1 text-[11px] font-semibold ${
                scrollMode === 'single' ? 'btn-blue' : 'btn-paper'
              }`}
            >
              <File className="h-3 w-3" />
              Single
            </button>
          </div>

          <div className="h-4 w-px shrink-0 bg-[var(--border-ink)]" />

          {/* Zoom & Fill-to-Screen Controls */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!activePdfBytes || zoom <= 0.25}
              onClick={() => handleManualZoomChange(zoom - (zoom > 2 ? 0.25 : 0.15))}
              title="Zoom out (Ctrl + Scroll)"
              className="sketch-btn-sm btn-paper p-1 disabled:opacity-35"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!activePdfBytes}
              onClick={() => setFitMode('actual')}
              title="Actual Size (100%)"
              data-sketch-active={fitMode === 'actual' ? 'true' : undefined}
              className={`sketch-btn-sm min-w-[48px] px-1.5 py-1 font-mono text-xs font-bold tabular-nums disabled:opacity-35 ${
                fitMode === 'actual' ? 'btn-yellow' : 'btn-paper'
              }`}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              disabled={!activePdfBytes || zoom >= 4.0}
              onClick={() => handleManualZoomChange(zoom + (zoom >= 2 ? 0.25 : 0.15))}
              title="Zoom in (Ctrl + Scroll)"
              className="sketch-btn-sm btn-paper p-1 disabled:opacity-35"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!activePdfBytes}
              onClick={() => setFitMode('fit-width')}
              title="Fill screen width"
              data-sketch-active={fitMode === 'fit-width' ? 'true' : undefined}
              className={`sketch-btn-sm ml-0.5 inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1 text-[11px] font-bold disabled:opacity-35 ${
                fitMode === 'fit-width' ? 'btn-blue' : 'btn-paper'
              }`}
            >
              <MoveHorizontal className="h-3 w-3" />
              Fit Width
            </button>

            <button
              type="button"
              disabled={!activePdfBytes}
              onClick={() => setFitMode('fit-page')}
              title="Fit entire page to screen"
              data-sketch-active={fitMode === 'fit-page' ? 'true' : undefined}
              className={`sketch-btn-sm inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1 text-[11px] font-bold disabled:opacity-35 ${
                fitMode === 'fit-page' ? 'btn-blue' : 'btn-paper'
              }`}
            >
              <Scan className="h-3 w-3" />
              Fit Page
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Fill Full Screen'}
              className="sketch-btn-sm btn-paper p-1.5"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          <div className="h-4 w-px shrink-0 bg-[var(--border-ink)]" />

          {/* Paper Filter */}
          <select
            aria-label="Reading paper filter"
            value={readingFilter}
            onChange={(e) => setReadingFilter(e.target.value as ReadingFilter)}
            className="sketch-input shrink-0 px-2 py-1 text-xs font-bold"
          >
            <option value="original">Paper: Original</option>
            <option value="warm">Paper: Warm Tint</option>
            <option value="invert">Paper: Night Invert</option>
            <option value="contrast">Paper: High Contrast</option>
          </select>
        </div>

        {/* Right: Hand-Drawn Doodle Theme Toggle, Yellow Ask Gemini, Blue Notepad */}
        <div className="flex shrink-0 items-center gap-2">
          <SketchThemeToggle isDark={isDark} onToggle={handleToggleTheme} />

          <button
            type="button"
            onClick={() => handleToggleRightMode('gemini')}
            data-sketch-active={showRightPanel && rightTab === 'gemini' ? 'true' : undefined}
            className={`sketch-btn-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold ${
              showRightPanel && rightTab === 'gemini' ? 'btn-yellow' : 'btn-paper'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Ask Gemini
          </button>

          <button
            type="button"
            onClick={() => handleToggleRightMode('notepad')}
            data-sketch-active={showRightPanel && rightTab === 'notepad' ? 'true' : undefined}
            className={`sketch-btn-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold ${
              showRightPanel && rightTab === 'notepad' ? 'btn-blue' : 'btn-paper'
            }`}
          >
            <PanelRight className="h-3.5 w-3.5" />
            Notepad
          </button>
        </div>
      </div>

      {/* Main 3-Pane Studio Workspace */}
      <div className="flex flex-1 overflow-hidden">
        {showLeftPanel && (
          <LibrarySidebar
            activeTab={leftTab}
            onTabChange={setLeftTab}
            documents={documents}
            collections={collections}
            selectedCollection={selectedCollection}
            activeDocId={activeDocId}
            activeDocName={activeDoc?.name || ''}
            currentPage={pageNumber}
            sections={sections}
            sectionsLoading={sectionsLoading}
            activeSectionId={activeSection?.id ?? null}
            showInlineDividers={showInlineDividers}
            onToggleInlineDividers={() => setShowInlineDividers((v) => !v)}
            bookmarks={docBookmarks}
            onAddOrUpdateBookmark={handleAddOrUpdateBookmark}
            onRemoveBookmark={handleRemoveBookmark}
            onJumpToPage={goToPage}
            googleDriveFiles={googleDriveFiles}
            googleDriveLoading={googleDriveLoading}
            googleDriveError={googleDriveError}
            isGoogleConnected={Boolean(googleToken)}
            onSelectCollection={setSelectedCollection}
            onCreateCollection={handleCreateCollection}
            onOpenDocument={handleOpenLibraryDoc}
            onToggleFavorite={handleToggleFavorite}
            onMoveDocumentCollection={handleMoveDocumentCollection}
            onRequestDeleteDocument={setDocPendingDelete}
            onUploadFileClick={() => fileInputRef.current?.click()}
            onCreateBlankPdf={handleCreateBlankPdf}
            onRequestClearLocalData={() => setConfirmClearLocalOpen(true)}
            onRefreshGoogleDrive={(q) => loadDriveFiles(undefined, q)}
            onOpenCloudPdf={handleOpenCloudPdf}
            onReconnectGoogle={handleGoogleLogin}
          />
        )}

        <main className="flex flex-1 overflow-hidden">
          {/* Vertical Minimalist Tool Rail */}
          <div className="flex w-[60px] shrink-0 flex-col items-center justify-between border-r border-[var(--border-ink)] bg-[var(--bg-surface)] py-3">
            <div className="flex flex-col items-center gap-1.5">
              {(
                [
                  { id: 'select', icon: MousePointer2, label: 'Cursor / Select (V)', accent: 'blue' },
                  { id: 'hand', icon: Hand, label: 'Hand Pan (G or hold Space)', accent: 'blue' },
                  { id: 'highlight', icon: Highlighter, label: 'Highlighter Pen (H)', accent: 'yellow' },
                  { id: 'underline', icon: Underline, label: 'Underline (U)', accent: 'red' },
                  { id: 'pen', icon: PenTool, label: 'Freeform Pen (P)', accent: 'red' },
                  { id: 'eraser', icon: Eraser, label: 'Eraser (E)', accent: 'red' },
                  { id: 'text', icon: Type, label: 'Text (T)', accent: 'blue' },
                  { id: 'scale', icon: Ruler, label: 'Scale Ruler (M)', accent: 'yellow' },
                  { id: 'laser', icon: Crosshair, label: 'Laser Pointer (L)', accent: 'red' },
                ] as const
              ).map(({ id, icon: Icon, label, accent }) => {
                const active = tool === id;
                const activeClass =
                  accent === 'yellow'
                    ? 'btn-yellow'
                    : accent === 'blue'
                      ? 'btn-blue'
                      : 'btn-red';

                return (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => {
                      setTool(id);
                      if (id === 'highlight') setActiveColor('#FFC93C');
                      else if (id === 'underline') setActiveColor('#E63946');
                      else if (id === 'pen') setActiveColor('#E63946');
                      else if (id === 'text') setActiveColor('#1D1D1F');
                    }}
                    className={`sketch-btn-sm flex h-9 w-9 flex-col items-center justify-center ${
                      active ? activeClass : 'btn-paper'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}

              {/* Quick Bookmark Tool Action */}
              <button
                type="button"
                disabled={!activePdfBytes}
                title={
                  isCurrentPageBookmarked
                    ? `Remove bookmark on page ${pageNumber} (B)`
                    : `Bookmark page ${pageNumber} (B)`
                }
                aria-label="Toggle page bookmark"
                onClick={() => handleToggleBookmarkPage(pageNumber)}
                className={`sketch-btn-sm flex h-9 w-9 flex-col items-center justify-center disabled:opacity-35 ${
                  isCurrentPageBookmarked ? 'btn-red' : 'btn-paper'
                }`}
              >
                <Bookmark
                  className={`h-4 w-4 ${isCurrentPageBookmarked ? 'fill-current' : ''}`}
                />
              </button>

              <div className="my-1.5 h-px w-7 bg-[var(--border-ink)]" />

              {/* Contextual Ink / Highlight / Laser Primary Color Swatches */}
              {tool === 'laser' ? (
                <div className="flex flex-col items-center gap-2">
                  {LASER_COLORS.map((c) => {
                    const selected = laserColor === c.hex;
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        title={c.label}
                        aria-label={c.label}
                        onClick={() => setLaserColor(c.hex)}
                        className={`h-5 w-5 rounded-full border border-[var(--border-ink)] ${
                          selected
                            ? 'ring-2 ring-[var(--focus-ring)] ring-offset-2 ring-offset-[var(--bg-surface)]'
                            : ''
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  {TOOL_COLORS.map((c) => {
                    const selected = activeColor === c.hex;
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        title={c.label}
                        aria-label={c.label}
                        onClick={() => setActiveColor(c.hex)}
                        className={`h-5 w-5 rounded-full border border-[var(--border-ink)] ${
                          selected
                            ? 'ring-2 ring-[var(--focus-ring)] ring-offset-2 ring-offset-[var(--bg-surface)]'
                            : ''
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Undo / Redo / Red Clear Page */}
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                disabled={(undoHistory[pageNumber] || []).length === 0 && currentPageAnnotations.length === 0}
                onClick={handleUndo}
                title="Undo on current page (Ctrl+Z)"
                aria-label="Undo on current page"
                className="sketch-btn-sm btn-paper flex h-9 w-9 items-center justify-center disabled:opacity-35"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={(redoHistory[pageNumber] || []).length === 0}
                onClick={handleRedo}
                title="Redo on current page (Ctrl+Shift+Z)"
                aria-label="Redo on current page"
                className="sketch-btn-sm btn-paper flex h-9 w-9 items-center justify-center disabled:opacity-35"
              >
                <Redo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={currentPageAnnotations.length === 0}
                onClick={handleClearPageAnnotations}
                title="Clear markups on current page"
                aria-label="Clear markups on current page"
                className="sketch-btn-sm btn-red flex h-9 w-9 items-center justify-center disabled:opacity-35"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Center Viewport Column */}
          <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* Contextual Tool Parameter Bar */}
            {activePdfBytes &&
              (tool === 'hand' ||
                tool === 'highlight' ||
                tool === 'underline' ||
                tool === 'pen' ||
                tool === 'eraser' ||
                tool === 'text' ||
                tool === 'scale' ||
                tool === 'laser') && (
                <div className="flex min-h-[40px] shrink-0 flex-wrap items-center justify-center gap-4 border-b border-[var(--border-ink)] bg-[var(--bg-surface)] px-4 py-1 text-xs">
                  {tool === 'hand' && (
                    <span className="font-semibold text-[var(--ink-muted)]">
                      Drag to pan freely in any direction · Tip: hold Spacebar from any tool to pan temporarily.
                    </span>
                  )}

                  {tool === 'highlight' && (
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setHighlightStyle('pen')}
                          data-sketch-active={highlightStyle === 'pen' ? 'true' : undefined}
                          className={`sketch-btn-sm px-2.5 py-0.5 text-[11px] font-bold ${
                            highlightStyle === 'pen' ? 'btn-yellow' : 'btn-paper'
                          }`}
                        >
                          Highlighter Pen
                        </button>
                        <button
                          type="button"
                          onClick={() => setHighlightStyle('box')}
                          data-sketch-active={highlightStyle === 'box' ? 'true' : undefined}
                          className={`sketch-btn-sm px-2.5 py-0.5 text-[11px] font-bold ${
                            highlightStyle === 'box' ? 'btn-yellow' : 'btn-paper'
                          }`}
                        >
                          Box Area
                        </button>
                      </div>

                      {highlightStyle === 'pen' && (
                        <>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[var(--ink-muted)]">Tip size</span>
                            <input
                              type="range"
                              min={8}
                              max={36}
                              step={2}
                              value={highlightWidth}
                              onChange={(e) => setHighlightWidth(Number(e.target.value))}
                              className="h-1.5 w-24 accent-[var(--primary-yellow)]"
                            />
                            <span className="font-mono text-[11px] font-bold tabular-nums">
                              {highlightWidth}pt
                            </span>
                          </div>
                          <span aria-hidden="true" className="text-[var(--ink-muted)]">
                            ·
                          </span>
                          <span className="font-medium text-[var(--ink-muted)]">
                            Hold Shift for straight marker swipe
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  {tool === 'underline' && (
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setUnderlineStyle('straight')}
                          className={`sketch-btn-sm px-2.5 py-0.5 text-[11px] font-semibold ${
                            underlineStyle === 'straight' ? 'btn-red' : 'btn-paper'
                          }`}
                        >
                          Straight
                        </button>
                        <button
                          type="button"
                          onClick={() => setUnderlineStyle('wavy')}
                          className={`sketch-btn-sm px-2.5 py-0.5 text-[11px] font-semibold ${
                            underlineStyle === 'wavy' ? 'btn-red' : 'btn-paper'
                          }`}
                        >
                          Wavy
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--ink-muted)]">Thickness</span>
                        <input
                          type="range"
                          min={1.5}
                          max={5}
                          step={0.5}
                          value={underlineThickness}
                          onChange={(e) => setUnderlineThickness(Number(e.target.value))}
                          className="h-1.5 w-24 accent-[var(--primary-red)]"
                        />
                        <span className="font-mono text-[11px] font-bold tabular-nums">
                          {underlineThickness.toFixed(1)}pt
                        </span>
                      </div>

                      <span aria-hidden="true" className="text-[var(--ink-muted)]">
                        ·
                      </span>
                      <span className="font-medium text-[var(--ink-muted)]">
                        Drag horizontally · Hold Shift for angled line
                      </span>
                    </div>
                  )}

                  {tool === 'eraser' && (
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--ink-muted)]">Eraser size</span>
                        <input
                          type="range"
                          min={8}
                          max={36}
                          step={2}
                          value={eraserSize}
                          onChange={(e) => setEraserSize(Number(e.target.value))}
                          className="h-1.5 w-24 accent-[var(--primary-red)]"
                        />
                        <span className="font-mono text-[11px] font-bold tabular-nums">
                          {eraserSize}pt
                        </span>
                      </div>
                      <span aria-hidden="true" className="text-[var(--ink-muted)]">
                        ·
                      </span>
                      <span className="font-medium text-[var(--ink-muted)]">
                        Drag across any markup to erase only the touched part
                      </span>
                      <button
                        type="button"
                        disabled={currentPageAnnotations.length === 0}
                        onClick={handleClearPageAnnotations}
                        className="sketch-btn-sm btn-red px-2.5 py-0.5 text-[11px] font-semibold disabled:opacity-40"
                      >
                        Clear Page
                      </button>
                    </div>
                  )}

                  {tool === 'pen' && (
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPenStyle('ink')}
                          data-sketch-active={penStyle === 'ink' ? 'true' : undefined}
                          className={`sketch-btn-sm px-2.5 py-0.5 text-[11px] font-bold ${
                            penStyle === 'ink' ? 'btn-red' : 'btn-paper'
                          }`}
                        >
                          Freeform Ink
                        </button>
                        <button
                          type="button"
                          onClick={() => setPenStyle('marker')}
                          data-sketch-active={penStyle === 'marker' ? 'true' : undefined}
                          className={`sketch-btn-sm px-2.5 py-0.5 text-[11px] font-bold ${
                            penStyle === 'marker' ? 'btn-red' : 'btn-paper'
                          }`}
                        >
                          Soft Marker
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--ink-muted)]">Width</span>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          step={0.5}
                          value={strokeWidth}
                          onChange={(e) => setStrokeWidth(Number(e.target.value))}
                          className="h-1.5 w-24 accent-[var(--primary-red)]"
                        />
                        <span className="font-mono text-[11px] font-bold tabular-nums">
                          {strokeWidth.toFixed(1)}pt
                        </span>
                      </div>
                    </div>
                  )}

                  {tool === 'text' && (
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-[var(--ink-muted)]">Font size</span>
                      <input
                        type="range"
                        min={10}
                        max={32}
                        step={1}
                        value={fontSize}
                        onChange={(e) => setFontSize(Number(e.target.value))}
                        className="h-1.5 w-24 accent-[var(--primary-blue)]"
                      />
                      <span className="font-mono text-[11px] font-bold tabular-nums">
                        {fontSize}pt
                      </span>
                      <span aria-hidden="true" className="text-[var(--ink-muted)]">
                        ·
                      </span>
                      <span className="font-medium text-[var(--ink-muted)]">
                        Click anywhere on any page to type
                      </span>
                    </div>
                  )}

                  {tool === 'scale' && (
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 font-semibold text-[var(--ink-muted)]">
                        Unit
                        <select
                          value={scaleUnit}
                          onChange={(e) => setScaleUnit(e.target.value as ScaleUnit)}
                          className="sketch-input px-2 py-0.5 font-mono text-xs font-bold"
                        >
                          <option value="mm">mm</option>
                          <option value="cm">cm</option>
                          <option value="in">in</option>
                          <option value="pt">pt</option>
                        </select>
                      </label>

                      <label className="flex items-center gap-1.5 font-semibold text-[var(--ink-muted)]">
                        Scale 1:
                        <input
                          type="number"
                          min={0.01}
                          max={1000}
                          step={1}
                          value={scaleRatio}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isNaN(v) && v > 0) setScaleRatio(v);
                          }}
                          className="sketch-input w-16 px-2 py-0.5 font-mono text-xs font-bold tabular-nums"
                        />
                      </label>

                      <div className="flex items-center gap-1.5">
                        {[1, 10, 50, 100].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setScaleRatio(preset)}
                            data-sketch-active={scaleRatio === preset ? 'true' : undefined}
                            className={`sketch-btn-sm px-2 py-0.5 font-mono text-[11px] font-bold ${
                              scaleRatio === preset ? 'btn-yellow' : 'btn-paper'
                            }`}
                          >
                            1:{preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {tool === 'laser' && (
                    <span className="font-semibold text-[var(--ink-muted)]">
                      Move pointer over any page to highlight live during presentations — leaves no permanent marks.
                    </span>
                  )}
                </div>
              )}

            {/* Clean Flat Blue Reading Progress Bar */}
            {activePdfBytes && (
              <div
                role="progressbar"
                aria-label="Reading progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
                className="flex h-6 shrink-0 items-center gap-3 border-b border-[var(--border-ink)] bg-[var(--bg-surface)] px-4"
              >
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-surface-alt)]">
                  <div
                    className="h-full rounded-full bg-[var(--primary-blue)]"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <span className="w-8 shrink-0 text-right font-mono text-[11px] font-semibold text-[var(--primary-blue)] tabular-nums">
                  {progressPercent}%
                </span>
              </div>
            )}

            <PDFCanvas
              pdfBytes={activePdfBytes}
              docId={activeDocId}
              docName={activeDoc?.name || ''}
              pageNumber={pageNumber}
              pageDirection={pageDirection}
              scrollRequest={scrollRequest}
              scrollMode={scrollMode}
              fitMode={fitMode}
              zoom={zoom}
              tool={tool}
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
              annotationsByPage={activeDoc?.annotations || {}}
              bookmarkedPages={bookmarkedPages}
              bookmarksByPage={bookmarksByPage}
              flatSections={flatSections}
              showInlineDividers={showInlineDividers}
              onToggleBookmarkPage={handleToggleBookmarkPage}
              onReadingProgressChange={setReadingProgress}
              onPageCountResolved={handlePageCountResolved}
              onSectionsExtracted={handleSectionsExtracted}
              onSectionsLoadingChange={setSectionsLoading}
              onAskGeminiAboutSection={handleAskGeminiAboutSection}
              onVisiblePageChange={handleVisiblePageChange}
              onComputedZoom={setZoom}
              onManualZoomChange={handleManualZoomChange}
              onAddAnnotation={handleAddAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              onReplacePageAnnotations={handleReplacePageAnnotations}
              onDropFile={handleLocalFilePicked}
              onOpenFileClick={() => fileInputRef.current?.click()}
              onCreateBlankPdf={handleCreateBlankPdf}
            />

            {toast && (
              <div
                role="status"
                className="sketch-card pointer-events-none absolute bottom-5 left-1/2 z-30 -translate-x-1/2 bg-[var(--primary-yellow)] px-4 py-2 text-xs font-extrabold text-[var(--primary-yellow-ink)]"
              >
                {toast}
              </div>
            )}
          </div>
        </main>

        {/* Right Studio Panel */}
        {showRightPanel && (
          <aside className="flex h-full w-[348px] shrink-0 flex-col border-l border-[var(--border-ink)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-ink)] bg-[var(--bg-canvas)] p-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRightTab('notepad')}
                  data-sketch-active={rightTab === 'notepad' ? 'true' : undefined}
                  className={`sketch-btn-sm inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap py-1.5 text-xs font-bold ${
                    rightTab === 'notepad' ? 'btn-blue' : 'btn-paper'
                  }`}
                >
                  <MessageSquareText className="h-3.5 w-3.5" />
                  Notepad
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('gemini')}
                  data-sketch-active={rightTab === 'gemini' ? 'true' : undefined}
                  className={`sketch-btn-sm inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap py-1.5 text-xs font-bold ${
                    rightTab === 'gemini' ? 'btn-yellow' : 'btn-paper'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Ask Gemini
                </button>
              </div>
            </div>

            {rightTab === 'notepad' ? (
              <StudioNotepad
                notes={notes}
                activeNote={activeNote}
                activeDocId={activeDocId}
                activeDocName={activeDoc?.name || ''}
                currentPage={pageNumber}
                isDark={isDark}
                onSelectNote={setActiveNoteId}
                onCreateNote={handleCreateNote}
                onUpdateNote={handleUpdateNote}
                onDeleteNote={handleDeleteNote}
                onJumpToPage={goToPage}
              />
            ) : (
              <AskGeminiPanel
                docName={activeDoc?.name || ''}
                currentPage={pageNumber}
                totalPages={pageCount}
                activeSection={activeSection}
                flatSections={flatSections}
                pageTexts={pageTexts}
                hasDocument={Boolean(activeDoc && activePdfBytes)}
                onJumpToPage={goToPage}
                onSendToNotepad={handleSendGeminiToNotepad}
              />
            )}
          </aside>
        )}
      </div>

      {/* Confirmation Dialog before clearing all local PC data */}
      <ConfirmDialog
        open={confirmClearLocalOpen}
        title="Clear all local data on this PC?"
        description="This permanently removes all PDFs, markups, bookmarks, and notes stored in this browser on your PC. Nothing is stored on a server, so cleared data cannot be recovered."
        confirmLabel="Clear PC Data"
        destructive
        onConfirm={handleConfirmClearLocalData}
        onCancel={() => setConfirmClearLocalOpen(false)}
      />

      {/* Confirmation Dialog before deleting a document from local library */}
      <ConfirmDialog
        open={Boolean(docPendingDelete)}
        title="Remove document from this PC?"
        description={`Remove "${docPendingDelete?.name || ''}" and its annotations from this PC's local library? Original files on your disk or Drive are not affected.`}
        confirmLabel="Remove"
        destructive
        onConfirm={handleConfirmDeleteDocument}
        onCancel={() => setDocPendingDelete(null)}
      />
    </div>
  );
}
