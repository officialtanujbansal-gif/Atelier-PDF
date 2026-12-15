import type { LibraryDocument, StudioNote } from '../types';

const DB_NAME = 'atelier_pdf_studio_v1';
const DB_VERSION = 1;

const STORE_DOCS = 'documents';
const STORE_BLOBS = 'pdfBlobs';
const STORE_COLLECTIONS = 'collections';
const STORE_NOTES = 'notes';

export const DEFAULT_COLLECTIONS = ['All Documents', 'Favorites', 'Research', 'Reading List'];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_COLLECTIONS)) {
        db.createObjectStore(STORE_COLLECTIONS, { keyPath: 'name' });
      }
      if (!db.objectStoreNames.contains(STORE_NOTES)) {
        db.createObjectStore(STORE_NOTES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllCollections(): Promise<string[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_COLLECTIONS, 'readonly');
  const rows = (await txPromise(tx.objectStore(STORE_COLLECTIONS).getAll())) as Array<{
    name: string;
    createdAt: number;
  }>;
  const custom = rows
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((r) => r.name)
    .filter((n) => !DEFAULT_COLLECTIONS.includes(n));
  return [...DEFAULT_COLLECTIONS, ...custom];
}

export async function addCollection(name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed || DEFAULT_COLLECTIONS.includes(trimmed)) return;
  const db = await openDb();
  const tx = db.transaction(STORE_COLLECTIONS, 'readwrite');
  await txPromise(tx.objectStore(STORE_COLLECTIONS).put({ name: trimmed, createdAt: Date.now() }));
}

export async function deleteCollection(name: string): Promise<void> {
  if (DEFAULT_COLLECTIONS.includes(name)) return;
  const db = await openDb();
  const tx = db.transaction(STORE_COLLECTIONS, 'readwrite');
  await txPromise(tx.objectStore(STORE_COLLECTIONS).delete(name));
}

export async function getAllDocuments(): Promise<LibraryDocument[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_DOCS, 'readonly');
  const docs = (await txPromise(tx.objectStore(STORE_DOCS).getAll())) as LibraryDocument[];
  return docs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveDocument(doc: LibraryDocument, pdfData?: ArrayBuffer): Promise<void> {
  const db = await openDb();
  const stores = pdfData ? [STORE_DOCS, STORE_BLOBS] : [STORE_DOCS];
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore(STORE_DOCS).put(doc);
  if (pdfData) {
    tx.objectStore(STORE_BLOBS).put({ id: doc.id, data: pdfData.slice(0) });
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getDocumentBlob(id: string): Promise<ArrayBuffer | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_BLOBS, 'readonly');
  const row = (await txPromise(tx.objectStore(STORE_BLOBS).get(id))) as
    | { id: string; data: ArrayBuffer }
    | undefined;
  return row ? row.data.slice(0) : null;
}

export async function deleteDocument(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_DOCS, STORE_BLOBS], 'readwrite');
  tx.objectStore(STORE_DOCS).delete(id);
  tx.objectStore(STORE_BLOBS).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllNotes(): Promise<StudioNote[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_NOTES, 'readonly');
  const notes = (await txPromise(tx.objectStore(STORE_NOTES).getAll())) as StudioNote[];
  return notes.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export async function saveNote(note: StudioNote): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_NOTES, 'readwrite');
  await txPromise(tx.objectStore(STORE_NOTES).put(note));
}

export async function deleteNote(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_NOTES, 'readwrite');
  await txPromise(tx.objectStore(STORE_NOTES).delete(id));
}

/**
 * Requests durable local browser storage on the end user's PC so IndexedDB
 * data is not silently evicted. Never sends or merges data anywhere off-device.
 */
export async function requestPersistentLocalStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported or restricted contexts
  }
  return false;
}

/**
 * Clears all locally stored PDFs, annotations, collections, and notes on this PC only.
 */
export async function clearAllLocalData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [STORE_DOCS, STORE_BLOBS, STORE_COLLECTIONS, STORE_NOTES],
    'readwrite',
  );
  tx.objectStore(STORE_DOCS).clear();
  tx.objectStore(STORE_BLOBS).clear();
  tx.objectStore(STORE_COLLECTIONS).clear();
  tx.objectStore(STORE_NOTES).clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
