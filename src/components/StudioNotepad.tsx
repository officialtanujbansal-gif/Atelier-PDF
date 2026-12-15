import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Pin,
  Trash2,
  ListChecks,
  Bookmark,
  Download,
  Undo2,
  Eraser,
  PenTool,
  Highlighter,
  Brush,
  ChevronLeft,
  Check,
  Search,
} from 'lucide-react';
import type { PaperStyle, SketchStroke, StudioNote } from '../types';
import { splitPolylineByCapsule } from '../lib/eraserGeometry';

interface StudioNotepadProps {
  notes: StudioNote[];
  activeNote: StudioNote | null;
  activeDocId: string | null;
  activeDocName: string;
  currentPage: number;
  isDark: boolean;
  onSelectNote: (noteId: string) => void;
  onCreateNote: (attachToCurrentDoc: boolean) => void;
  onUpdateNote: (updated: StudioNote) => void;
  onDeleteNote: (noteId: string) => void;
  onJumpToPage: (page: number) => void;
}

const INK_SWATCHES = ['#1D1D1F', '#E63946', '#2B59C3', '#FFC93C'];

export const StudioNotepad: React.FC<StudioNotepadProps> = ({
  notes,
  activeNote,
  activeDocId,
  activeDocName,
  currentPage,
  isDark,
  onSelectNote,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onJumpToPage,
}) => {
  const [view, setView] = useState<'editor' | 'list'>('editor');
  const [padTab, setPadTab] = useState<'note' | 'sketch'>('note');
  const [searchQuery, setSearchQuery] = useState('');
  const [newTaskText, setNewTaskText] = useState('');

  const [sketchTool, setSketchTool] = useState<'fineliner' | 'marker' | 'highlighter' | 'eraser'>('fineliner');
  const [inkColor, setInkColor] = useState('#1D1D1F');
  const [inkWidth, setInkWidth] = useState(2.2);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingStrokeRef = useRef<SketchStroke | null>(null);
  const isErasingSketchRef = useRef(false);
  const erasingStrokesRef = useRef<SketchStroke[] | null>(null);
  const erasingSketchChangedRef = useRef(false);
  const lastSketchErasePtRef = useRef<[number, number] | null>(null);
  const [liveStroke, setLiveStroke] = useState<SketchStroke | null>(null);
  const [erasingStrokes, setErasingStrokes] = useState<SketchStroke[] | null>(null);

  const pageRefs = activeNote
    ? Array.from(new Set(Array.from(activeNote.body.matchAll(/\[Page\s+(\d+)\]/gi)).map((m) => Number(m[1]))))
    : [];

  useEffect(() => {
    if (padTab !== 'sketch' || view !== 'editor' || !activeNote) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(320, Math.floor(rect.height));

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Cream paper (Light) / Chalkboard Charcoal (Dark)
    ctx.fillStyle = isDark ? '#1E2B26' : '#FFFDF7';
    ctx.fillRect(0, 0, w, h);

    const patternColor = isDark ? 'rgba(232, 240, 228, 0.14)' : 'rgba(29, 29, 31, 0.14)';
    if (activeNote.paperStyle === 'ruled') {
      ctx.strokeStyle = patternColor;
      ctx.lineWidth = 1;
      for (let y = 28; y < h; y += 28) {
        ctx.beginPath();
        ctx.moveTo(14, y);
        ctx.lineTo(w - 14, y);
        ctx.stroke();
      }
    } else if (activeNote.paperStyle === 'dotted') {
      ctx.fillStyle = isDark ? 'rgba(232, 240, 228, 0.24)' : 'rgba(29, 29, 31, 0.24)';
      for (let y = 20; y < h; y += 20) {
        for (let x = 20; x < w; x += 20) {
          ctx.beginPath();
          ctx.arc(x, y, 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (activeNote.paperStyle === 'grid') {
      ctx.strokeStyle = patternColor;
      ctx.lineWidth = 0.8;
      for (let y = 20; y < h; y += 20) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let x = 20; x < w; x += 20) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    }

    const baseStrokes = erasingStrokes ?? activeNote.strokes;
    const allStrokes = liveStroke ? [...baseStrokes, liveStroke] : baseStrokes;
    for (const stroke of allStrokes) {
      const pts = stroke.points;
      if (pts.length < 2) continue;

      let strokeColor = stroke.color;
      if (isDark && (strokeColor === '#1D1D1F' || strokeColor === '#1C1917' || strokeColor === '#111318')) {
        strokeColor = '#E8F0E4';
      }

      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = strokeColor;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth =
        stroke.tool === 'highlighter'
          ? stroke.width * 4.5
          : stroke.tool === 'marker'
            ? stroke.width * 2.1
            : stroke.width;
      ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.36 : 0.96;

      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2;
        const my = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0], last[1]);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [activeNote, liveStroke, erasingStrokes, padTab, view, isDark]);

  const eraseSketchSegment = (ax: number, ay: number, bx: number, by: number) => {
    if (!activeNote) return;
    const base = erasingStrokesRef.current ?? activeNote.strokes;
    const radius = 12;
    let changed = false;
    const next: SketchStroke[] = [];

    for (const s of base) {
      const res = splitPolylineByCapsule(s.points, ax, ay, bx, by, radius);
      if (!res.changed) {
        next.push(s);
      } else {
        changed = true;
        for (const pts of res.pieces) {
          next.push({
            ...s,
            id: crypto.randomUUID(),
            points: pts,
          });
        }
      }
    }

    if (changed) {
      erasingSketchChangedRef.current = true;
      erasingStrokesRef.current = next;
      setErasingStrokes(next);
    } else if (!erasingStrokesRef.current) {
      erasingStrokesRef.current = base;
    }
  };

  const handleSketchDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeNote || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    e.currentTarget.setPointerCapture(e.pointerId);

    if (sketchTool === 'eraser') {
      isErasingSketchRef.current = true;
      erasingSketchChangedRef.current = false;
      erasingStrokesRef.current = activeNote.strokes;
      lastSketchErasePtRef.current = [x, y];
      eraseSketchSegment(x, y, x, y);
      return;
    }

    const stroke: SketchStroke = {
      id: crypto.randomUUID(),
      tool: sketchTool,
      color: inkColor,
      width: inkWidth,
      points: [[x, y]],
    };
    drawingStrokeRef.current = stroke;
    setLiveStroke(stroke);
  };

  const handleSketchMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeNote) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (sketchTool === 'eraser' && isErasingSketchRef.current) {
      const prev = lastSketchErasePtRef.current ?? [x, y];
      eraseSketchSegment(prev[0], prev[1], x, y);
      lastSketchErasePtRef.current = [x, y];
      return;
    }

    if (!drawingStrokeRef.current) return;
    const updated: SketchStroke = {
      ...drawingStrokeRef.current,
      points: [...drawingStrokeRef.current.points, [x, y]],
    };
    drawingStrokeRef.current = updated;
    setLiveStroke(updated);
  };

  const handleSketchUp = () => {
    if (isErasingSketchRef.current) {
      isErasingSketchRef.current = false;
      const shouldCommit = erasingSketchChangedRef.current && erasingStrokesRef.current !== null;
      const nextStrokes = erasingStrokesRef.current;
      erasingSketchChangedRef.current = false;
      erasingStrokesRef.current = null;
      lastSketchErasePtRef.current = null;
      setErasingStrokes(null);
      if (activeNote && shouldCommit && nextStrokes) {
        onUpdateNote({
          ...activeNote,
          strokes: nextStrokes,
          updatedAt: Date.now(),
        });
      }
      return;
    }
    if (!activeNote || !drawingStrokeRef.current) return;
    const finished = drawingStrokeRef.current;
    drawingStrokeRef.current = null;
    setLiveStroke(null);
    if (finished.points.length >= 2) {
      onUpdateNote({
        ...activeNote,
        strokes: [...activeNote.strokes, finished],
        updatedAt: Date.now(),
      });
    }
  };

  const handleUndoStroke = () => {
    if (!activeNote || activeNote.strokes.length === 0) return;
    onUpdateNote({
      ...activeNote,
      strokes: activeNote.strokes.slice(0, -1),
      updatedAt: Date.now(),
    });
  };

  const handleClearSketch = () => {
    if (!activeNote) return;
    onUpdateNote({
      ...activeNote,
      strokes: [],
      updatedAt: Date.now(),
    });
  };

  const handleExportNote = () => {
    if (!activeNote) return;
    if (padTab === 'sketch' && canvasRef.current) {
      const url = canvasRef.current.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(activeNote.title || 'studio-sketch').replace(/\s+/g, '-').toLowerCase()}.png`;
      a.click();
      return;
    }

    const checklistMd = activeNote.checklist.length
      ? '\n\n## Checklist\n' +
        activeNote.checklist.map((c) => `- [${c.checked ? 'x' : ' '}] ${c.text}`).join('\n')
      : '';
    const md = `# ${activeNote.title || 'Untitled Note'}\n\n${activeNote.body}${checklistMd}\n`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeNote.title || 'studio-note').replace(/\s+/g, '-').toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddChecklistItem = () => {
    if (!activeNote || !newTaskText.trim()) return;
    onUpdateNote({
      ...activeNote,
      checklist: [
        ...activeNote.checklist,
        { id: crypto.randomUUID(), text: newTaskText.trim(), checked: false },
      ],
      updatedAt: Date.now(),
    });
    setNewTaskText('');
  };

  const handleInsertPageBookmark = () => {
    if (!activeNote) return;
    const tag = `[Page ${currentPage}] `;
    const sep = activeNote.body && !activeNote.body.endsWith('\n') ? '\n' : '';
    onUpdateNote({
      ...activeNote,
      body: `${activeNote.body}${sep}${tag}`,
      updatedAt: Date.now(),
    });
  };

  const paperClassMap: Record<PaperStyle, string> = {
    clean: '',
    ruled: 'paper-ruled',
    dotted: 'paper-dotted',
    grid: 'paper-grid',
  };

  const filteredNotes = notes.filter((n) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.body.toLowerCase().includes(q) ||
      (n.docName || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* Notepad Top Bar */}
      <div className="flex items-center justify-between border-b border-[var(--border-ink)] px-4 py-2.5">
        {view === 'list' ? (
          <div className="flex items-center gap-2">
            <h2 className="font-display text-sm font-bold text-[var(--ink)]">Studio Notes</h2>
            <span className="font-mono text-xs font-bold text-[var(--primary-blue)] tabular-nums">
              {notes.length}
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setView('list')}
            className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary-blue)] transition-opacity hover:opacity-80 whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            All Notes ({notes.length})
          </button>
        )}

        <div className="flex items-center gap-1.5">
          {view === 'editor' && activeNote && (
            <>
              <button
                type="button"
                data-sketch-active={activeNote.pinned ? 'true' : undefined}
                onClick={() =>
                  onUpdateNote({
                    ...activeNote,
                    pinned: !activeNote.pinned,
                    updatedAt: Date.now(),
                  })
                }
                title={activeNote.pinned ? 'Unpin note' : 'Pin note'}
                className={`sketch-btn-sm p-1.5 ${activeNote.pinned ? 'btn-red' : 'btn-paper'}`}
              >
                <Pin className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleExportNote}
                title={padTab === 'sketch' ? 'Export sketch as PNG' : 'Export note as Markdown'}
                className="sketch-btn-sm btn-paper p-1.5"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              onCreateNote(Boolean(activeDocId));
              setView('editor');
            }}
            title="New note"
            className="sketch-btn-sm btn-red inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>
      </div>

      {/* All Notes Index View */}
      {view === 'list' ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notes..."
                className="sketch-input w-full py-1.5 pl-8 pr-3 text-xs font-medium outline-none"
              />
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-4">
            {filteredNotes.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-xs font-bold text-[var(--ink-muted)]">No notes match your search.</p>
              </div>
            ) : (
              filteredNotes.map((n) => {
                const isSelected = activeNote?.id === n.id;
                return (
                  <div
                    key={n.id}
                    onClick={() => {
                      onSelectNote(n.id);
                      setView('editor');
                    }}
                    className={`group flex cursor-pointer items-start justify-between gap-2 rounded-xl px-3 py-2.5 ${
                      isSelected
                        ? 'bg-[var(--primary-yellow-soft)]'
                        : 'hover:bg-[var(--bg-surface-alt)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {n.pinned && <Pin className="h-3 w-3 shrink-0 text-[var(--primary-red)]" />}
                        <p className="truncate text-sm font-bold text-[var(--ink)]">
                          {n.title || 'Untitled Note'}
                        </p>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                        {n.body.trim() ||
                          (n.strokes.length ? `${n.strokes.length} sketch strokes` : 'Empty note')}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                        <span>
                          {new Date(n.updatedAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                        {n.docName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{n.docName}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNote(n.id);
                      }}
                      title="Delete note"
                      className="rounded p-1 text-[var(--ink-muted)] opacity-0 transition-opacity hover:text-[var(--primary-red)] group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : activeNote ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Segmented Mode Control (Note vs Sketch) + Paper Style */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-ink)] px-4 py-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-sketch-active={padTab === 'note' ? 'true' : undefined}
                onClick={() => setPadTab('note')}
                className={`sketch-btn-sm px-3 py-1 text-xs font-bold whitespace-nowrap shrink-0 ${
                  padTab === 'note' ? 'btn-blue' : 'btn-paper'
                }`}
              >
                Note
              </button>
              <button
                type="button"
                data-sketch-active={padTab === 'sketch' ? 'true' : undefined}
                onClick={() => setPadTab('sketch')}
                className={`sketch-btn-sm px-3 py-1 text-xs font-bold whitespace-nowrap shrink-0 ${
                  padTab === 'sketch' ? 'btn-yellow' : 'btn-paper'
                }`}
              >
                Sketch
              </button>
            </div>

            <select
              aria-label="Paper style"
              value={activeNote.paperStyle}
              onChange={(e) =>
                onUpdateNote({
                  ...activeNote,
                  paperStyle: e.target.value as PaperStyle,
                  updatedAt: Date.now(),
                })
              }
              className="sketch-input px-2 py-1 text-xs font-bold outline-none"
            >
              <option value="ruled">Ruled Paper</option>
              <option value="dotted">Dot Grid</option>
              <option value="grid">Square Grid</option>
              <option value="clean">Clean Sheet</option>
            </select>
          </div>

          {/* Note Title & Quiet Context Line */}
          <div className="px-4 pt-3 pb-2">
            <input
              type="text"
              value={activeNote.title}
              onChange={(e) =>
                onUpdateNote({ ...activeNote, title: e.target.value, updatedAt: Date.now() })
              }
              placeholder="Note title..."
              className="w-full bg-transparent font-display text-base font-bold text-[var(--ink)] placeholder-[var(--ink-muted)] outline-none"
            />
            <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>
                Updated{' '}
                {new Date(activeNote.updatedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
              {activeDocId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{activeNote.docName || activeDocName}</span>
                </>
              )}
            </div>
          </div>

          {padTab === 'note' ? (
            <div className="flex flex-1 flex-col overflow-hidden">
              {/* Quick Formatting Bar */}
              <div className="flex items-center gap-2 border-y border-[var(--border-ink)] bg-[var(--bg-canvas)] px-4 py-2">
                {activeDocId && (
                  <button
                    type="button"
                    onClick={handleInsertPageBookmark}
                    className="sketch-btn-sm btn-red inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    Link Page {currentPage}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onUpdateNote({
                      ...activeNote,
                      checklist: [
                        ...activeNote.checklist,
                        { id: crypto.randomUUID(), text: 'New checklist item', checked: false },
                      ],
                      updatedAt: Date.now(),
                    });
                  }}
                  className="sketch-btn-sm btn-paper inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  Add Task
                </button>
              </div>

              {/* Clickable Page Bookmarks Strip (Blue for Navigation Links) */}
              {pageRefs.length > 0 && activeDocId && (
                <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-ink)] px-4 py-2">
                  <span className="text-[11px] font-bold text-[var(--ink-muted)]">Jump to:</span>
                  {pageRefs.map((pg) => (
                    <button
                      key={pg}
                      type="button"
                      onClick={() => onJumpToPage(pg)}
                      className="sketch-btn-sm btn-blue px-2 py-0.5 font-mono text-[11px] font-bold"
                    >
                      p.{pg}
                    </button>
                  ))}
                </div>
              )}

              {/* Writing Surface */}
              <div className="flex-1 overflow-y-auto">
                <textarea
                  value={activeNote.body}
                  onChange={(e) =>
                    onUpdateNote({ ...activeNote, body: e.target.value, updatedAt: Date.now() })
                  }
                  placeholder="Write reading notes, quotes, key takeaways, or insert [Page N] bookmarks..."
                  className={`min-h-[260px] w-full resize-none bg-transparent px-4 py-3 text-sm leading-[28px] text-[var(--ink)] placeholder-[var(--ink-muted)] outline-none ${
                    paperClassMap[activeNote.paperStyle]
                  }`}
                />

                {/* Interactive Checklist Section */}
                <div className="border-t border-[var(--border-ink)] px-4 py-3">
                  <p className="mb-2 text-xs font-semibold text-[var(--ink-muted)]">Checklist</p>
                  <div className="space-y-2">
                    {activeNote.checklist.map((item) => (
                      <div key={item.id} className="group flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateNote({
                              ...activeNote,
                              checklist: activeNote.checklist.map((c) =>
                                c.id === item.id ? { ...c, checked: !c.checked } : c,
                              ),
                              updatedAt: Date.now(),
                            })
                          }
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[var(--border-ink)] ${
                            item.checked
                              ? 'bg-[var(--primary-yellow)] text-[var(--primary-yellow-ink)]'
                              : 'bg-[var(--bg-canvas)]'
                          }`}
                        >
                          {item.checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </button>
                        <input
                          type="text"
                          value={item.text}
                          onChange={(e) =>
                            onUpdateNote({
                              ...activeNote,
                              checklist: activeNote.checklist.map((c) =>
                                c.id === item.id ? { ...c, text: e.target.value } : c,
                              ),
                              updatedAt: Date.now(),
                            })
                          }
                          className={`flex-1 bg-transparent text-xs font-medium outline-none ${
                            item.checked
                              ? 'text-[var(--ink-muted)] line-through'
                              : 'text-[var(--ink)]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateNote({
                              ...activeNote,
                              checklist: activeNote.checklist.filter((c) => c.id !== item.id),
                              updatedAt: Date.now(),
                            })
                          }
                          className="text-[var(--ink-muted)] opacity-0 transition-opacity hover:text-[var(--primary-red)] group-hover:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <input
                      type="text"
                      value={newTaskText}
                      onChange={(e) => setNewTaskText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddChecklistItem();
                      }}
                      placeholder="Add a checklist item..."
                      className="sketch-input flex-1 px-2.5 py-1.5 text-xs font-medium outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddChecklistItem}
                      className="sketch-btn-sm btn-blue px-2.5 py-1.5 text-xs font-bold"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Sketch Canvas Mode */
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--border-ink)] bg-[var(--bg-canvas)] px-3 py-2">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'fineliner', icon: PenTool, label: 'Fineliner' },
                      { id: 'marker', icon: Brush, label: 'Marker' },
                      { id: 'highlighter', icon: Highlighter, label: 'Highlighter' },
                      { id: 'eraser', icon: Eraser, label: 'Eraser' },
                    ] as const
                  ).map(({ id, icon: Icon, label }) => (
                    <button
                      key={id}
                      type="button"
                      title={label}
                      onClick={() => setSketchTool(id)}
                      className={`sketch-btn-sm p-1.5 ${
                        sketchTool === id
                          ? id === 'highlighter'
                            ? 'btn-yellow'
                            : 'btn-blue'
                          : 'btn-paper'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  {INK_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Ink color ${hex}`}
                      onClick={() => {
                        setInkColor(hex);
                        if (sketchTool === 'eraser') setSketchTool('fineliner');
                      }}
                      className="h-5 w-5 rounded-full border border-[var(--border-ink)]"
                      style={{
                        backgroundColor: isDark && hex === '#1D1D1F' ? '#E8F0E4' : hex,
                        outline:
                          inkColor === hex && sketchTool !== 'eraser'
                            ? '2px solid var(--primary-yellow)'
                            : 'none',
                        outlineOffset: '2px',
                      }}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleUndoStroke}
                    title="Undo stroke"
                    className="sketch-btn-sm btn-paper p-1"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSketch}
                    className="sketch-btn-sm btn-red px-2 py-0.5 text-[11px] font-semibold"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 border-b border-[var(--border-ink)] px-4 py-1.5">
                <span className="text-[11px] font-bold text-[var(--ink-muted)]">Weight</span>
                <input
                  type="range"
                  min={1}
                  max={6}
                  step={0.5}
                  value={inkWidth}
                  onChange={(e) => setInkWidth(Number(e.target.value))}
                  className="h-1.5 flex-1 accent-[var(--primary-blue)]"
                />
                <span className="font-mono text-[11px] font-bold text-[var(--ink)] tabular-nums">
                  {inkWidth.toFixed(1)}px
                </span>
              </div>

              <div className="relative flex-1 overflow-hidden">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handleSketchDown}
                  onPointerMove={handleSketchMove}
                  onPointerUp={handleSketchUp}
                  onPointerCancel={handleSketchUp}
                  className="h-full w-full touch-none cursor-crosshair"
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <p className="text-sm font-bold text-[var(--ink-muted)]">No note selected</p>
          <button
            type="button"
            onClick={() => onCreateNote(Boolean(activeDocId))}
            className="sketch-btn btn-red mt-3 px-3.5 py-2 text-xs font-bold"
          >
            Create Note
          </button>
        </div>
      )}
    </div>
  );
};
