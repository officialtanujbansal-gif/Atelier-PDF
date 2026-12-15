import React, { useRef, useState } from 'react';
import {
  FileUp,
  FilePlus2,
  ArrowRight,
  Highlighter,
  Underline,
  PenTool,
  Eraser,
} from 'lucide-react';
import { SketchThemeToggle } from './SketchThemeToggle';
import { isSupportedDocumentFile, SUPPORTED_FILE_ACCEPT } from '../lib/documentConverter';

interface SignedOutScreenProps {
  onEnterWorkspace: (initialFocus?: 'library' | 'notepad' | 'gemini') => void;
  onOpenLocalFile: (file: File) => void;
  onCreateBlankPdf: () => void;
  onSignIn: () => void;
  isSigningIn: boolean;
  userEmail: string | null;
  localDocCount: number;
  notice: string | null;
  isDark: boolean;
  onToggleTheme: () => void;
}

export const SignedOutScreen: React.FC<SignedOutScreenProps> = ({
  onEnterWorkspace,
  onOpenLocalFile,
  onCreateBlankPdf,
  onSignIn,
  isSigningIn,
  userEmail,
  localDocCount,
  notice,
  isDark,
  onToggleTheme,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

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
      onOpenLocalFile(file);
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex h-screen w-screen flex-col overflow-y-auto bg-[var(--bg-canvas)] text-[var(--ink)]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={SUPPORTED_FILE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onOpenLocalFile(f);
          e.target.value = '';
        }}
      />

      {/* Primary Accent Hairline */}
      <div className="grid h-1 w-full shrink-0 grid-cols-3">
        <div className="bg-[var(--primary-red)]" />
        <div className="bg-[var(--primary-blue)]" />
        <div className="bg-[var(--primary-yellow)]" />
      </div>

      {/* 3-Zone Minimalist Top Bar */}
      <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-8 border-b border-[var(--border-ink)] bg-[var(--bg-surface)] px-6 py-3.5 sm:px-10">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
          <svg
            width="22"
            height="16"
            viewBox="0 0 22 16"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect x="0" y="0" width="6" height="16" rx="1.5" fill="var(--primary-red)" />
            <rect x="8" y="0" width="6" height="16" rx="1.5" fill="var(--primary-blue)" />
            <rect x="16" y="0" width="6" height="16" rx="1.5" fill="var(--primary-yellow)" />
          </svg>
          <span className="font-display text-lg font-bold tracking-tight">Atelier PDF</span>
        </div>

        {/* Zone 2: Direct Workspace Links */}
        <nav className="hidden items-center gap-6 text-sm font-medium text-[var(--ink-muted)] md:flex">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="cursor-pointer whitespace-nowrap shrink-0 hover:text-[var(--ink)] hover:underline underline-offset-4"
          >
            Open File
          </button>
          <button
            type="button"
            onClick={onCreateBlankPdf}
            className="cursor-pointer whitespace-nowrap shrink-0 hover:text-[var(--ink)] hover:underline underline-offset-4"
          >
            Blank Sheet
          </button>
          <button
            type="button"
            onClick={() => onEnterWorkspace('notepad')}
            className="cursor-pointer whitespace-nowrap shrink-0 hover:text-[var(--ink)] hover:underline underline-offset-4"
          >
            Notepad
          </button>
          <button
            type="button"
            onClick={() => onEnterWorkspace('gemini')}
            className="cursor-pointer whitespace-nowrap shrink-0 hover:text-[var(--ink)] hover:underline underline-offset-4"
          >
            Ask Gemini
          </button>
        </nav>

        {/* Zone 3: Theme Toggle & Primary Action */}
        <div className="flex shrink-0 items-center gap-3">
          <SketchThemeToggle isDark={isDark} onToggle={onToggleTheme} />
          <button
            type="button"
            onClick={() => onEnterWorkspace('library')}
            className="sketch-btn btn-red inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-4 py-2 text-xs font-semibold"
          >
            Open Workspace
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Landing Content */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-10 sm:px-10 lg:py-14">
        <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Proposition & Direct Entry Actions */}
          <div className="flex flex-col justify-center lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--ink-muted)]">
              <span className="text-[var(--primary-red)]">PDF Reader &amp; Editor</span>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--primary-blue)]">Auto Sections</span>
              <span aria-hidden="true">·</span>
              <span>Studio Notepad</span>
              <span aria-hidden="true">·</span>
              <span>Ask Gemini</span>
            </div>

            <h1 className="mt-4 max-w-xl font-display text-[clamp(2.25rem,4vw,3.35rem)] font-bold leading-[1.07] tracking-tight text-balance text-[var(--ink)]">
              Read, mark up, and study PDFs with{' '}
              <span className="text-[var(--primary-red)]">quiet clarity.</span>
            </h1>

            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-[var(--ink-muted)]">
              Open PDF, Word (.docx), Markdown, Text, HTML, CSV, or Image files immediately on your PC—no sign-in required. Highlight, underline, draw, erase selectively, divide sections, and take notes beside every page.
            </p>

            {/* Primary Actions (No Sign-In Needed) */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="sketch-btn btn-red inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-5 py-2.5 text-sm font-semibold"
              >
                <FileUp className="h-4 w-4" />
                Open File
              </button>

              <button
                type="button"
                onClick={() => onEnterWorkspace('library')}
                className="sketch-btn btn-blue inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-5 py-2.5 text-sm font-semibold"
              >
                {localDocCount > 0
                  ? `Continue to Library (${localDocCount})`
                  : 'Continue without Sign-In'}
              </button>

              <button
                type="button"
                onClick={onCreateBlankPdf}
                className="sketch-btn btn-paper inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-3.5 py-2.5 text-sm font-semibold text-[var(--ink)]"
              >
                <FilePlus2 className="h-4 w-4 text-[var(--primary-blue)]" />
                Blank Sheet
              </button>
            </div>

            {/* Optional Google Drive Sign-In Block */}
            <div className="mt-8 border-t border-[var(--border-ink)] pt-6">
              {userEmail ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[var(--ink-muted)]">
                    Google Drive connected as{' '}
                    <span className="font-semibold text-[var(--ink)]">{userEmail}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEnterWorkspace('library')}
                    className="text-xs font-semibold text-[var(--primary-blue)] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    Go to workspace
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-start gap-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={onSignIn}
                      disabled={isSigningIn}
                      className="gsi-material-button"
                    >
                      <div className="gsi-material-button-content-wrapper">
                        <div className="gsi-material-button-icon">
                          <svg
                            version="1.1"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 48 48"
                            style={{ display: 'block' }}
                          >
                            <path
                              fill="#EA4335"
                              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                            />
                            <path
                              fill="#4285F4"
                              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                            />
                            <path
                              fill="#34A853"
                              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                            />
                            <path fill="none" d="M0 0h48v48H0z" />
                          </svg>
                        </div>
                        <span className="gsi-material-button-contents">
                          {isSigningIn ? 'Connecting to Google...' : 'Sign in with Google'}
                        </span>
                      </div>
                    </button>
                    <span className="text-xs font-medium text-[var(--ink-muted)]">
                      Optional · Import PDFs from Drive to your PC (never synced or merged)
                    </span>
                  </div>

                  {notice && (
                    <p
                      role="alert"
                      className="mt-1 rounded-lg bg-[var(--primary-red-soft)] px-3 py-2 text-xs font-semibold text-[var(--primary-red)]"
                    >
                      {notice}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Clean Interactive Document Preview & Drop Zone */}
          <div className="flex flex-col lg:col-span-6">
            <div
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              aria-label="Drop a PDF here or click to open a PDF from your device"
              className="flex h-full cursor-pointer flex-col justify-between rounded-2xl p-6 sm:p-7"
              style={{
                backgroundColor: isDragOver ? 'var(--primary-yellow-soft)' : 'var(--bg-surface)',
                border: isDragOver
                  ? '1px dashed var(--primary-blue)'
                  : '1px solid var(--border-ink)',
              }}
            >
              {/* Preview Top Bar */}
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-ink)] pb-3.5">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="truncate font-semibold text-[var(--ink)]">
                    Field_Study_Notes.pdf
                  </span>
                  <span aria-hidden="true" className="text-[var(--ink-muted)]">
                    ·
                  </span>
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-[var(--primary-blue)] tabular-nums">
                    Page 4 / 18
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--primary-yellow)] text-[var(--primary-yellow-ink)]">
                    <Highlighter className="h-3.5 w-3.5" />
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--primary-red)] text-[var(--primary-red-ink)]">
                    <Underline className="h-3.5 w-3.5" />
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--bg-surface-alt)] text-[var(--ink)]">
                    <PenTool className="h-3.5 w-3.5" />
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--bg-surface-alt)] text-[var(--ink)]">
                    <Eraser className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>

              {/* Clean Illustrated Annotated Page Sheet */}
              <div className="relative my-5 flex-1 overflow-hidden rounded-xl border border-[var(--border-ink)] bg-[var(--bg-canvas)] p-5 sm:p-6">
                {/* Folded Red Corner Bookmark */}
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 32 32"
                  fill="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 top-0"
                >
                  <polygon points="0,0 32,0 32,32" fill="var(--bg-surface-alt)" />
                  <polygon points="0,0 32,32 0,32" fill="var(--primary-red)" />
                </svg>

                <div className="flex items-center gap-2 font-mono text-[11px] font-semibold text-[var(--primary-blue)]">
                  <span>Section 02</span>
                  <span aria-hidden="true">·</span>
                  <span>Structural Composition</span>
                </div>

                <svg
                  viewBox="0 0 420 176"
                  className="mt-4 w-full"
                  fill="none"
                  aria-hidden="true"
                >
                  {/* Simulated document heading & body lines */}
                  <rect x="0" y="6" width="210" height="10" rx="3" fill="var(--ink)" fillOpacity="0.82" />
                  <rect x="0" y="30" width="388" height="7" rx="3" fill="var(--ink)" fillOpacity="0.18" />
                  <rect x="0" y="48" width="352" height="7" rx="3" fill="var(--ink)" fillOpacity="0.18" />
                  <rect x="0" y="66" width="305" height="7" rx="3" fill="var(--ink)" fillOpacity="0.18" />

                  {/* Yellow highlighter stroke across line 2 */}
                  <path
                    d="M 4 34 L 288 34"
                    stroke="var(--primary-yellow)"
                    strokeWidth="15"
                    strokeLinecap="round"
                    strokeOpacity="0.72"
                  />

                  {/* Red wavy underline under line 3 */}
                  <path
                    d="M 0 60 Q 8 56 16 60 T 32 60 T 48 60 T 64 60 T 80 60 T 96 60 T 112 60 T 128 60 T 144 60 T 160 60 T 176 60"
                    stroke="var(--primary-red)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />

                  {/* Second paragraph */}
                  <rect x="0" y="96" width="376" height="7" rx="3" fill="var(--ink)" fillOpacity="0.16" />
                  <rect x="0" y="114" width="330" height="7" rx="3" fill="var(--ink)" fillOpacity="0.16" />

                  {/* Blue scale measurement annotation */}
                  <line x1="0" y1="150" x2="216" y2="150" stroke="var(--primary-blue)" strokeWidth="2.2" />
                  <circle cx="0" cy="150" r="4" fill="var(--primary-blue)" />
                  <circle cx="216" cy="150" r="4" fill="var(--primary-blue)" />
                  <rect x="70" y="138" width="76" height="22" rx="5" fill="var(--primary-blue)" />
                  <text
                    x="108"
                    y="153"
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="10.5"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                  >
                    14.2 cm
                  </text>

                  {/* Subtle freeform pen check mark on right */}
                  <path
                    d="M 332 132 L 348 148 L 382 110"
                    stroke="var(--primary-red)"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              {/* Drop / Click Prompt Footer inside Preview */}
              <div className="flex items-center justify-between gap-4 text-xs">
                <span className="font-medium text-[var(--ink-muted)]">
                  {isDragOver
                    ? 'Release to open this file in Atelier'
                    : 'Drop a PDF, Word (.docx), Text, or Image file anywhere or click to browse'}
                </span>
                <span className="shrink-0 font-semibold text-[var(--primary-blue)] whitespace-nowrap">
                  Choose file →
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Concise Unboxed Editorial Capabilities Strip */}
        <section
          aria-label="Workspace capabilities"
          className="mt-12 grid grid-cols-1 gap-8 border-t border-[var(--border-ink)] pt-8 md:grid-cols-3"
        >
          <div>
            <h2 className="font-display text-sm font-bold text-[var(--ink)]">
              <span className="mr-1.5 font-mono text-[var(--primary-red)]">01.</span>
              Selective Markup &amp; Eraser
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              Highlight with pen or box, draw straight or wavy underlines, sketch freehand, measure to scale, and erase only the part you touch.
            </p>
          </div>

          <div>
            <h2 className="font-display text-sm font-bold text-[var(--ink)]">
              <span className="mr-1.5 font-mono text-[var(--primary-blue)]">02.</span>
              Auto Sections &amp; Bookmarks
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              Automatic Sumatra-style section dividers, continuous or single-page reading, fit-to-screen zoom, and named page bookmarks.
            </p>
          </div>

          <div>
            <h2 className="font-display text-sm font-bold text-[var(--ink)]">
              <span className="mr-1.5 font-mono text-[var(--primary-yellow-ink)] dark:text-[var(--primary-yellow)]">
                03.
              </span>
              Studio Notepad &amp; Ask Gemini
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              Capture checklists and freeform sketches on ruled, dotted, or grid paper, and ask Gemini questions grounded in your current page.
            </p>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="shrink-0 border-t border-[var(--border-ink)] bg-[var(--bg-surface)] px-6 py-3.5 sm:px-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs text-[var(--ink-muted)]">
          <span className="font-display font-semibold text-[var(--ink)]">Atelier PDF</span>
          <span>
            All PDFs, markups, and notes stay strictly on your PC only—never synced or merged across users or devices.
          </span>
        </div>
      </footer>
    </div>
  );
};
