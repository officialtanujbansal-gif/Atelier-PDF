import React, { useState } from 'react';
import {
  FolderPlus,
  Search,
  Star,
  Trash2,
  Upload,
  FilePlus2,
  RefreshCw,
  FileText,
  AlertCircle,
  ChevronRight,
  ChevronDown,
  ListTree,
  Eye,
  EyeOff,
  Bookmark,
  Plus,
  Pencil,
  Check,
} from 'lucide-react';
import type { CloudFile, LibraryDocument, PageBookmark, PdfSectionItem } from '../types';
import { PencilLoader } from './PencilLoader';

export type LeftSidebarTab = 'library' | 'sections' | 'bookmarks' | 'drive';

interface LibrarySidebarProps {
  activeTab: LeftSidebarTab;
  onTabChange: (tab: LeftSidebarTab) => void;
  documents: LibraryDocument[];
  collections: string[];
  selectedCollection: string;
  activeDocId: string | null;
  activeDocName: string;
  currentPage: number;
  sections: PdfSectionItem[];
  sectionsLoading: boolean;
  activeSectionId: string | null;
  showInlineDividers: boolean;
  onToggleInlineDividers: () => void;
  bookmarks: PageBookmark[];
  onAddOrUpdateBookmark: (page: number, label: string) => void;
  onRemoveBookmark: (page: number) => void;
  onJumpToPage: (page: number) => void;
  googleDriveFiles: CloudFile[];
  googleDriveLoading: boolean;
  googleDriveError: string | null;
  isGoogleConnected: boolean;
  onSelectCollection: (col: string) => void;
  onCreateCollection: (name: string) => void;
  onOpenDocument: (docId: string) => void;
  onToggleFavorite: (docId: string) => void;
  onMoveDocumentCollection: (docId: string, collection: string) => void;
  onRequestDeleteDocument: (doc: LibraryDocument) => void;
  onUploadFileClick: () => void;
  onCreateBlankPdf: () => void;
  onRequestClearLocalData: () => void;
  onRefreshGoogleDrive: (query?: string) => void;
  onOpenCloudPdf: (file: CloudFile) => Promise<void>;
  onReconnectGoogle: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function highlightMatch(text: string, query: string) {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded-xs bg-[var(--primary-yellow)] px-0.5 text-[var(--primary-yellow-ink)]">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

function filterSectionTree(nodes: PdfSectionItem[], query: string): PdfSectionItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const out: PdfSectionItem[] = [];
  for (const node of nodes) {
    const filteredChildren = node.children ? filterSectionTree(node.children, q) : [];
    if (node.title.toLowerCase().includes(q) || filteredChildren.length > 0) {
      out.push({
        ...node,
        children: filteredChildren.length > 0 ? filteredChildren : undefined,
      });
    }
  }
  return out;
}

interface SectionTreeNodeProps {
  node: PdfSectionItem;
  activeSectionId: string | null;
  searchQuery: string;
  collapsedIds: Set<string>;
  onToggleCollapse: (id: string) => void;
  onJumpToPage: (page: number) => void;
}

const SectionTreeNode: React.FC<SectionTreeNodeProps> = ({
  node,
  activeSectionId,
  searchQuery,
  collapsedIds,
  onToggleCollapse,
  onJumpToPage,
}) => {
  const hasChildren = Boolean(node.children && node.children.length > 0);
  const isCollapsed = collapsedIds.has(node.id);
  const isActive = activeSectionId === node.id;

  return (
    <div>
      <div
        onClick={() => onJumpToPage(node.page)}
        style={{ paddingLeft: `${8 + Math.min(node.level, 3) * 14}px` }}
        className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg py-1.5 pr-2.5 text-xs ${
          isActive
            ? 'bg-[var(--primary-yellow)] font-bold text-[var(--primary-yellow-ink)]'
            : 'font-medium text-[var(--ink)] hover:bg-[var(--bg-surface-alt)]'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse(node.id);
              }}
              aria-label={isCollapsed ? 'Expand section' : 'Collapse section'}
              className="rounded p-0.5 opacity-80 hover:opacity-100"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          ) : (
            <span className="inline-block w-4 shrink-0" />
          )}
          <span className="truncate">{highlightMatch(node.title, searchQuery)}</span>
        </div>

        <span
          className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
            isActive ? 'text-[var(--primary-yellow-ink)]' : 'text-[var(--primary-blue)]'
          }`}
        >
          p.{node.page}
        </span>
      </div>

      {hasChildren && !isCollapsed && (
        <div className="mt-1 space-y-0.5">
          {node.children!.map((child) => (
            <SectionTreeNode
              key={child.id}
              node={child}
              activeSectionId={activeSectionId}
              searchQuery={searchQuery}
              collapsedIds={collapsedIds}
              onToggleCollapse={onToggleCollapse}
              onJumpToPage={onJumpToPage}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const LibrarySidebar: React.FC<LibrarySidebarProps> = ({
  activeTab,
  onTabChange,
  documents,
  collections,
  selectedCollection,
  activeDocId,
  activeDocName,
  currentPage,
  sections,
  sectionsLoading,
  activeSectionId,
  showInlineDividers,
  onToggleInlineDividers,
  bookmarks,
  onAddOrUpdateBookmark,
  onRemoveBookmark,
  onJumpToPage,
  googleDriveFiles,
  googleDriveLoading,
  googleDriveError,
  isGoogleConnected,
  onSelectCollection,
  onCreateCollection,
  onOpenDocument,
  onToggleFavorite,
  onMoveDocumentCollection,
  onRequestDeleteDocument,
  onUploadFileClick,
  onCreateBlankPdf,
  onRequestClearLocalData,
  onRefreshGoogleDrive,
  onOpenCloudPdf,
  onReconnectGoogle,
}) => {
  const [libraryQuery, setLibraryQuery] = useState('');
  const [sectionQuery, setSectionQuery] = useState('');
  const [bookmarkLabelInput, setBookmarkLabelInput] = useState('');
  const [editingBookmarkPage, setEditingBookmarkPage] = useState<number | null>(null);
  const [editingBookmarkLabel, setEditingBookmarkLabel] = useState('');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const [driveSearch, setDriveSearch] = useState('');
  const [openingCloudId, setOpeningCloudId] = useState<string | null>(null);

  const handleCreateFolderSubmit = () => {
    if (!newFolderName.trim()) return;
    onCreateCollection(newFolderName.trim());
    setNewFolderName('');
    setAddingFolder(false);
  };

  const handleToggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredDocs = documents.filter((doc) => {
    const matchesCol =
      selectedCollection === 'All Documents'
        ? true
        : selectedCollection === 'Favorites'
          ? doc.favorite
          : doc.collection === selectedCollection;
    const q = libraryQuery.trim().toLowerCase();
    const matchesQuery = !q || doc.name.toLowerCase().includes(q);
    return matchesCol && matchesQuery;
  });

  const filteredSections = filterSectionTree(sections, sectionQuery);

  const filteredDriveFiles = googleDriveFiles.filter((f) =>
    !driveSearch.trim() ? true : f.name.toLowerCase().includes(driveSearch.trim().toLowerCase()),
  );

  const sectionSourceLabel =
    sections[0]?.source === 'outline'
      ? 'PDF Bookmarks'
      : sections[0]?.source === 'auto-heading'
        ? 'Auto-Detected Sections'
        : 'Auto Page Dividers';

  return (
    <aside className="flex h-full w-[280px] shrink-0 flex-col border-r border-[var(--border-ink)] bg-[var(--bg-surface)]">
      {/* Navigation Tabs */}
      <div className="border-b border-[var(--border-ink)] p-2.5">
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: 'library', label: 'Library' },
              { id: 'sections', label: 'Sections' },
              { id: 'bookmarks', label: bookmarks.length > 0 ? `Marks (${bookmarks.length})` : 'Marks' },
              { id: 'drive', label: 'Drive' },
            ] as const
          ).map(({ id, label }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className={`sketch-btn-sm py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                  active ? (id === 'bookmarks' ? 'btn-red' : 'btn-blue') : 'btn-paper'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'library' ? (
        <div className="flex flex-1 flex-col overflow-hidden p-3">
          {/* Primary Action Row: Solid Red Open File & Solid Yellow New Sheet */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onUploadFileClick}
              title="Open PDF, Word (.docx), Markdown, Text, HTML, CSV, or Image"
              className="sketch-btn btn-red inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              Open File
            </button>
            <button
              type="button"
              onClick={onCreateBlankPdf}
              className="sketch-btn btn-yellow inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              New Sheet
            </button>
          </div>

          {/* Search Input */}
          <div className="relative mt-3.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={libraryQuery}
              onChange={(e) => setLibraryQuery(e.target.value)}
              placeholder="Search library..."
              className="sketch-input w-full py-1.5 pl-8 pr-3 text-xs font-medium outline-none"
            />
          </div>

          {/* Collection Picker & New Folder */}
          <div className="mt-3 flex items-center gap-2">
            <select
              aria-label="Library collection"
              value={selectedCollection}
              onChange={(e) => onSelectCollection(e.target.value)}
              className="sketch-input flex-1 px-2.5 py-1.5 text-xs font-bold outline-none"
            >
              {collections.map((col) => (
                <option key={col} value={col}>
                  {col}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAddingFolder((prev) => !prev)}
              title="Create collection folder"
              className="sketch-btn-sm btn-blue p-1.5"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {addingFolder && (
            <div className="mt-2.5 flex items-center gap-1.5">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateFolderSubmit();
                  if (e.key === 'Escape') setAddingFolder(false);
                }}
                placeholder="Folder name..."
                autoFocus
                className="sketch-input flex-1 px-2 py-1 text-xs font-medium outline-none"
              />
              <button
                type="button"
                onClick={handleCreateFolderSubmit}
                className="sketch-btn-sm btn-red px-2.5 py-1 text-xs font-bold"
              >
                Add
              </button>
            </div>
          )}

          {/* Documents List (Active thumbnail highlighted in Yellow) */}
          <div className="mt-3.5 flex-1 space-y-2 overflow-y-auto pr-0.5">
            {filteredDocs.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-xs font-bold text-[var(--ink-muted)]">
                  No documents in {selectedCollection}
                </p>
                <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                  Open a PDF, Word (.docx), Text, Markdown, or Image from your PC.
                </p>
              </div>
            ) : (
              filteredDocs.map((doc) => {
                const isActive = doc.id === activeDocId;
                return (
                  <div
                    key={doc.id}
                    onClick={() => onOpenDocument(doc.id)}
                    className={`group cursor-pointer rounded-xl px-2.5 py-2 ${
                      isActive
                        ? 'bg-[var(--primary-yellow-soft)]'
                        : 'hover:bg-[var(--bg-surface-alt)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-[var(--ink)]">
                          {highlightMatch(doc.name, libraryQuery)}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                          <span className="font-bold text-[var(--primary-blue)]">{doc.pageCount}p</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(doc.size)}</span>
                          {doc.source === 'google' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Drive</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(doc.id);
                          }}
                          title={doc.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
                          className={`rounded p-1 transition-colors ${
                            doc.favorite
                              ? 'text-[var(--primary-red)]'
                              : 'text-[var(--ink-muted)] opacity-0 hover:text-[var(--primary-red)] group-hover:opacity-100'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${doc.favorite ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRequestDeleteDocument(doc);
                          }}
                          title="Remove from Library"
                          className="rounded p-1 text-[var(--ink-muted)] opacity-0 transition-opacity hover:text-[var(--primary-red)] group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isActive && (
                      <div
                        className="mt-2 flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-[10px] font-bold text-[var(--ink-muted)]">Folder:</span>
                        <select
                          aria-label="Move to collection"
                          value={doc.collection}
                          onChange={(e) => onMoveDocumentCollection(doc.id, e.target.value)}
                          className="sketch-input flex-1 px-1.5 py-0.5 text-[11px] font-semibold outline-none"
                        >
                          {collections
                            .filter((c) => c !== 'Favorites')
                            .map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-ink)] pt-2.5 text-[11px] text-[var(--ink-muted)]">
            <span>Stored on this PC only</span>
            {documents.length > 0 && (
              <button
                type="button"
                onClick={onRequestClearLocalData}
                className="cursor-pointer font-semibold text-[var(--primary-red)] hover:underline underline-offset-2 whitespace-nowrap shrink-0"
              >
                Clear PC data
              </button>
            )}
          </div>
        </div>
      ) : activeTab === 'sections' ? (
        /* SumatraPDF-Style Auto Section Divider Tree */
        <div className="flex flex-1 flex-col overflow-hidden p-3">
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="flex items-center gap-1.5">
                <ListTree className="h-3.5 w-3.5 shrink-0 text-[var(--primary-blue)]" />
                <span className="truncate font-display text-xs font-bold text-[var(--ink)]">
                  Auto Sections
                </span>
              </div>
              {activeDocId && (
                <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                  {sections.length > 0 ? sectionSourceLabel : activeDocName}
                </p>
              )}
            </div>

            <button
              type="button"
              data-sketch-active={showInlineDividers ? 'true' : undefined}
              onClick={onToggleInlineDividers}
              title={
                showInlineDividers
                  ? 'Hide inline PDF section dividers'
                  : 'Show inline PDF section dividers'
              }
              className={`sketch-btn-sm inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold whitespace-nowrap shrink-0 ${
                showInlineDividers ? 'btn-blue' : 'btn-paper'
              }`}
            >
              {showInlineDividers ? (
                <Eye className="h-3 w-3" />
              ) : (
                <EyeOff className="h-3 w-3" />
              )}
              Dividers
            </button>
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={sectionQuery}
              onChange={(e) => setSectionQuery(e.target.value)}
              placeholder="Filter sections..."
              className="sketch-input w-full py-1.5 pl-8 pr-3 text-xs font-medium outline-none"
            />
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto pr-0.5">
            {!activeDocId ? (
              <div className="py-10 text-center">
                <p className="text-xs font-bold text-[var(--ink-muted)]">No PDF open yet</p>
                <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                  Open any PDF to automatically divide it into Sumatra-style sections.
                </p>
              </div>
            ) : sectionsLoading ? (
              <div className="py-4">
                <PencilLoader label="Scanning sections..." />
              </div>
            ) : filteredSections.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-xs font-bold text-[var(--ink-muted)]">No matching sections</p>
              </div>
            ) : (
              filteredSections.map((sec) => (
                <SectionTreeNode
                  key={sec.id}
                  node={sec}
                  activeSectionId={activeSectionId}
                  searchQuery={sectionQuery}
                  collapsedIds={collapsedIds}
                  onToggleCollapse={handleToggleCollapse}
                  onJumpToPage={onJumpToPage}
                />
              ))
            )}
          </div>
        </div>
      ) : activeTab === 'bookmarks' ? (
        /* Bookmarks Manager Tab */
        <div className="flex flex-1 flex-col overflow-hidden p-3">
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Bookmark className="h-3.5 w-3.5 shrink-0 text-[var(--primary-red)]" />
                <span className="font-display text-xs font-bold text-[var(--ink)]">
                  Page Bookmarks
                </span>
              </div>
              {activeDocId && (
                <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                  {activeDocName}
                </p>
              )}
            </div>
            <span className="font-mono text-[11px] font-semibold text-[var(--primary-red)] tabular-nums">
              {bookmarks.length}
            </span>
          </div>

          {activeDocId && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const label = bookmarkLabelInput.trim() || `Page ${currentPage}`;
                onAddOrUpdateBookmark(currentPage, label);
                setBookmarkLabelInput('');
              }}
              className="mb-3 flex items-center gap-1.5"
            >
              <input
                type="text"
                value={bookmarkLabelInput}
                onChange={(e) => setBookmarkLabelInput(e.target.value)}
                placeholder={`Label for Page ${currentPage}...`}
                className="sketch-input flex-1 px-2.5 py-1.5 text-xs font-medium outline-none"
              />
              <button
                type="submit"
                title={`Bookmark Page ${currentPage}`}
                className="sketch-btn-sm btn-red inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>
          )}

          <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
            {!activeDocId ? (
              <div className="py-10 text-center">
                <p className="text-xs font-bold text-[var(--ink-muted)]">No PDF open yet</p>
                <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                  Open a document to bookmark key pages and jump back anytime.
                </p>
              </div>
            ) : bookmarks.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-xs font-bold text-[var(--ink-muted)]">No bookmarks yet</p>
                <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                  Press B, click the Bookmark tool, or add a labeled bookmark above for Page {currentPage}.
                </p>
              </div>
            ) : (
              bookmarks.map((bm) => {
                const isCurrent = bm.page === currentPage;
                const isEditing = editingBookmarkPage === bm.page;
                return (
                  <div
                    key={bm.id}
                    onClick={() => {
                      if (!isEditing) onJumpToPage(bm.page);
                    }}
                    className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 ${
                      isCurrent
                        ? 'bg-[var(--primary-red-soft)]'
                        : 'hover:bg-[var(--bg-surface-alt)]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Bookmark className="h-3.5 w-3.5 shrink-0 fill-current text-[var(--primary-red)]" />
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingBookmarkLabel}
                          onChange={(e) => setEditingBookmarkLabel(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              onAddOrUpdateBookmark(
                                bm.page,
                                editingBookmarkLabel.trim() || `Page ${bm.page}`,
                              );
                              setEditingBookmarkPage(null);
                            } else if (e.key === 'Escape') {
                              setEditingBookmarkPage(null);
                            }
                          }}
                          autoFocus
                          className="sketch-input flex-1 px-2 py-0.5 text-xs font-medium outline-none"
                        />
                      ) : (
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[var(--ink)]">
                            {bm.label}
                          </p>
                          <span className="font-mono text-[11px] font-semibold text-[var(--primary-blue)] tabular-nums">
                            Page {bm.page}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {isEditing ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddOrUpdateBookmark(
                              bm.page,
                              editingBookmarkLabel.trim() || `Page ${bm.page}`,
                            );
                            setEditingBookmarkPage(null);
                          }}
                          title="Save label"
                          className="rounded p-1 text-[var(--primary-blue)] hover:bg-[var(--bg-surface)]"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingBookmarkPage(bm.page);
                            setEditingBookmarkLabel(bm.label);
                          }}
                          title="Rename bookmark"
                          className="rounded p-1 text-[var(--ink-muted)] opacity-0 hover:text-[var(--ink)] group-hover:opacity-100"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveBookmark(bm.page);
                        }}
                        title="Remove bookmark"
                        className="rounded p-1 text-[var(--ink-muted)] opacity-0 hover:text-[var(--primary-red)] group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* Google Drive Tab */
        <div className="flex flex-1 flex-col overflow-hidden p-3">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={driveSearch}
              onChange={(e) => setDriveSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onRefreshGoogleDrive(driveSearch);
                }
              }}
              placeholder="Search Google Drive PDFs..."
              className="sketch-input w-full py-1.5 pl-8 pr-3 text-xs font-medium outline-none"
            />
          </div>

          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--ink-muted)]">Your Drive PDFs</span>
            <button
              type="button"
              onClick={() => onRefreshGoogleDrive(driveSearch)}
              title="Refresh Google Drive"
              className="sketch-btn-sm btn-blue p-1"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {googleDriveError && (
            <div className="mb-3 rounded-xl bg-[var(--primary-red-soft)] p-3 text-xs text-[var(--primary-red)]">
              <div className="flex items-start gap-2 font-semibold">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <p>{googleDriveError}</p>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={onReconnectGoogle}
                  className="sketch-btn-sm btn-red px-2.5 py-1 text-[11px] font-bold"
                >
                  Reconnect Google
                </button>
                <button
                  type="button"
                  onClick={() => onRefreshGoogleDrive(driveSearch)}
                  className="sketch-btn-sm btn-paper px-2.5 py-1 text-[11px] font-bold"
                >
                  Retry
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
            {!isGoogleConnected && !googleDriveLoading && filteredDriveFiles.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-xs font-bold text-[var(--ink)]">Optional Drive Import</p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  Your library and notes stay strictly on this PC and are never synced or merged. Connect Google Drive only to import a PDF onto your PC.
                </p>
                <button
                  type="button"
                  onClick={onReconnectGoogle}
                  className="sketch-btn-sm btn-blue mt-3.5 px-3 py-1.5 text-xs font-semibold"
                >
                  Connect Google Drive
                </button>
              </div>
            ) : googleDriveLoading ? (
              <div className="py-4">
                <PencilLoader label="Loading Drive PDFs..." />
              </div>
            ) : filteredDriveFiles.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-xs font-bold text-[var(--ink-muted)]">
                  No PDFs found in Google Drive
                </p>
                <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                  Any PDF you open from Drive is saved as an isolated copy on your PC only.
                </p>
              </div>
            ) : (
              filteredDriveFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  disabled={openingCloudId === file.id}
                  onClick={async () => {
                    setOpeningCloudId(file.id);
                    try {
                      await onOpenCloudPdf(file);
                    } finally {
                      setOpeningCloudId(null);
                    }
                  }}
                  className="sketch-btn-sm btn-paper flex w-full items-center gap-2.5 px-2.5 py-2 text-left disabled:opacity-50"
                >
                  <FileText className="h-4 w-4 shrink-0 text-[var(--primary-blue)]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-[var(--ink)]">
                      {highlightMatch(file.name, driveSearch)}
                    </p>
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                      <span>
                        {openingCloudId === file.id ? 'Downloading...' : formatBytes(file.size)}
                      </span>
                      {file.modifiedTime && openingCloudId !== file.id && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {new Date(file.modifiedTime).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
