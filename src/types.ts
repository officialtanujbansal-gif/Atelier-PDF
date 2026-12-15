export type ToolMode =
  | 'select'
  | 'hand'
  | 'highlight'
  | 'underline'
  | 'pen'
  | 'eraser'
  | 'text'
  | 'scale'
  | 'laser';

export type ScrollMode = 'scroll' | 'single';

export type FitMode = 'custom' | 'fit-width' | 'fit-page' | 'actual';

export type PenStyle = 'ink' | 'marker';

export type HighlightStyle = 'pen' | 'box';

export type UnderlineStyle = 'straight' | 'wavy';

export type ReadingFilter = 'original' | 'warm' | 'invert' | 'contrast';

export type ScaleUnit = 'mm' | 'cm' | 'in' | 'pt';

export type PaperStyle = 'clean' | 'ruled' | 'dotted' | 'grid';

export type CloudProvider = 'google';

export interface HighlightAnnotation {
  id: string;
  type: 'highlight';
  x: number;
  y: number;
  width: number;
  height: number;
  points?: Array<[number, number]>;
  strokeWidth?: number;
  color: string;
  opacity: number;
}

export interface UnderlineAnnotation {
  id: string;
  type: 'underline';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  thickness: number;
  style: UnderlineStyle;
}

export interface PenAnnotation {
  id: string;
  type: 'pen';
  points: Array<[number, number]>;
  color: string;
  width: number;
  opacity?: number;
}

export interface TextAnnotation {
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

export interface MeasureAnnotation {
  id: string;
  type: 'scale';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  unit: ScaleUnit;
  ratio: number;
  color: string;
}

export type Annotation =
  | HighlightAnnotation
  | UnderlineAnnotation
  | PenAnnotation
  | TextAnnotation
  | MeasureAnnotation;

export interface PageBookmark {
  id: string;
  page: number;
  label: string;
  createdAt: number;
}

export interface LibraryDocument {
  id: string;
  name: string;
  collection: string;
  favorite: boolean;
  source: 'local' | CloudProvider;
  cloudFileId?: string;
  pageCount: number;
  lastPage: number;
  size: number;
  addedAt: number;
  updatedAt: number;
  annotations: Record<number, Annotation[]>;
  bookmarkedPages?: number[];
  bookmarks?: PageBookmark[];
}

export interface NoteChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface SketchStroke {
  id: string;
  tool: 'fineliner' | 'marker' | 'highlighter';
  color: string;
  width: number;
  points: Array<[number, number]>;
}

export interface StudioNote {
  id: string;
  docId: string | null;
  docName?: string;
  title: string;
  body: string;
  checklist: NoteChecklistItem[];
  paperStyle: PaperStyle;
  strokes: SketchStroke[];
  pinned: boolean;
  updatedAt: number;
}

export interface CloudFile {
  id: string;
  name: string;
  size: number;
  modifiedTime: string;
  provider: CloudProvider;
}

export interface PdfSectionItem {
  id: string;
  title: string;
  page: number;
  level: number;
  source: 'outline' | 'auto-heading' | 'auto-chunk';
  children?: PdfSectionItem[];
}

export interface GeminiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  isError?: boolean;
}
