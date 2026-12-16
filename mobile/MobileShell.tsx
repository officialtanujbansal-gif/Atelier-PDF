import {App as CapApp} from '@capacitor/app';
import {Capacitor} from '@capacitor/core';
import {BookOpen, Library, NotebookPen, Sparkles} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';

/**
 * Phone/tablet shell wrapped around the unchanged desktop app.
 *
 * The desktop layout shows library, tools, PDF and notes side by side. On a small screen the
 * PDF gets squeezed out, so here the side panels become full-screen sheets that you switch
 * between with a bottom bar (Reader / Library / Notes / Ask). mobile.css does the layout;
 * this component only decides which sheet is showing and wires small Android niceties.
 * Everything is found structurally (aside / main / button text), so if the base layout
 * changes the worst case is that the plain desktop layout shows through.
 */

type Sheet = 'reader' | 'library' | 'notes' | 'ask';

const COMPACT_QUERY = '(max-width: 1000px)';
const LEFT_ASIDE = '#root aside:has(+ main)';
const RIGHT_ASIDE = '#root main ~ aside';
// Toolbar buttons of the desktop app that are replaced by the bottom bar.
const REPLACED_BUTTONS = new Set(['Library', 'Sections', 'Notepad', 'Ask Gemini']);

function waitFor<T>(find: () => T | null, onFound: (value: T) => void, tries = 25): void {
  const value = find();
  if (value) {
    onFound(value);
  } else if (tries > 0) {
    window.setTimeout(() => waitFor(find, onFound, tries - 1), 40);
  }
}

function clickReplacedButton(label: string): void {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>('#root button[data-m-hide]')).find(
    (b) => b.textContent?.trim() === label,
  );
  button?.click();
}

function clickTabInside(aside: Element, label: string): void {
  const tab = Array.from(aside.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) => b.textContent?.trim() === label,
  );
  tab?.click();
}

export default function MobileShell() {
  const [sheet, setSheet] = useState<Sheet>('reader');
  const [compact, setCompact] = useState(() => window.matchMedia(COMPACT_QUERY).matches);
  const [inWorkspace, setInWorkspace] = useState(false);
  const sheetRef = useRef<Sheet>('reader');
  sheetRef.current = sheet;

  useEffect(() => {
    const mq = window.matchMedia(COMPACT_QUERY);
    const onChange = () => setCompact(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const d = document.body.dataset;
    d.mobile = compact ? '1' : '';
    d.workspace = inWorkspace ? '1' : '';
    d.sheet = sheet;
  }, [compact, inWorkspace, sheet]);

  const showSheet = useCallback((next: Sheet) => {
    setSheet(next);
    if (next === 'library') {
      if (!document.querySelector(LEFT_ASIDE)) clickReplacedButton('Library');
    } else if (next === 'notes' || next === 'ask') {
      const tab = next === 'notes' ? 'Notepad' : 'Ask Gemini';
      if (!document.querySelector(RIGHT_ASIDE)) clickReplacedButton(tab);
      waitFor(
        () => document.querySelector(RIGHT_ASIDE),
        (aside) => clickTabInside(aside, tab),
      );
    }
  }, []);

  // Watch the base app: workspace on/off, hide replaced toolbar buttons, "PC" -> "device" wording,
  // and jump back to the reader when a document is opened from the library sheet.
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    let frame = 0;
    let headerSignature = '';

    const scan = () => {
      frame = 0;
      setInWorkspace(Boolean(root.querySelector('main')));

      root.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
        if (button.closest('aside')) return;
        if (REPLACED_BUTTONS.has(button.textContent?.trim() || '')) button.setAttribute('data-m-hide', '');
      });

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.nodeValue || '';
        if (/\bPC\b/.test(text)) node.nodeValue = text.replace(/\bPC\b/g, 'device');
      }

      const header = root.querySelector('header');
      const signature = header?.textContent || '';
      if (headerSignature && signature !== headerSignature && sheetRef.current === 'library') {
        setSheet('reader');
      }
      headerSignature = signature;
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(scan);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(root, {childList: true, subtree: true, characterData: true});
    scan();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Android back button: close a sheet first, leave the app only from the reader.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapApp.addListener('backButton', () => {
      if (sheetRef.current !== 'reader') setSheet('reader');
      else void CapApp.exitApp();
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, []);

  if (!compact || !inWorkspace) return null;

  const items: Array<{id: Sheet; label: string; Icon: typeof BookOpen}> = [
    {id: 'reader', label: 'Reader', Icon: BookOpen},
    {id: 'library', label: 'Library', Icon: Library},
    {id: 'notes', label: 'Notes', Icon: NotebookPen},
    {id: 'ask', label: 'Ask', Icon: Sparkles},
  ];

  return (
    <nav className="m-nav" aria-label="Atelier PDF sections">
      {items.map(({id, label, Icon}) => (
        <button
          key={id}
          type="button"
          className="m-nav-item"
          data-active={sheet === id ? 'true' : undefined}
          aria-current={sheet === id ? 'page' : undefined}
          onClick={() => showSheet(id)}
        >
          <Icon className="m-nav-icon" aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
