/**
 * Find in chat: Cmd+F (Ctrl+F on Linux and Windows) opens a bar over the open
 * chat. It marks every match in the chat's messages, Enter and Shift+Enter
 * move between them, the bar counts them ("3 of 12") and Esc closes it.
 * The browser pane and the terminal keep their own Cmd+F.
 *
 * Matches are painted with the CSS Custom Highlight API, so the chat's own
 * DOM (which React owns) is never changed.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { findOffsets, isFindShortcut, keyBelongsToPane, locate, matchCountLabel, stepMatch } from "../chatFind.js";

const ALL = "agenc-find";
const CURRENT = "agenc-find-current";

/** Text inside these is not part of a message a person reads. */
const SKIP = "script, style, textarea, input, select, svg, [aria-hidden='true'], .chat-find";

function textPieces(root: HTMLElement): { readonly nodes: Text[]; readonly starts: number[]; readonly text: string } {
  const nodes: Text[] = [];
  const starts: number[] = [];
  const parts: string[] = [];
  const shown = new Map<Element, boolean>();
  const visible = (element: Element): boolean => {
    let seen = shown.get(element);
    if (seen === undefined) {
      seen = element.closest(SKIP) === null &&
        (typeof element.checkVisibility === "function" ? element.checkVisibility() : element.getClientRects().length > 0);
      shown.set(element, seen);
    }
    return seen;
  };
  let length = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node as Text;
    const parent = text.parentElement;
    if (text.data.length === 0 || parent === null || !visible(parent)) continue;
    nodes.push(text);
    starts.push(length);
    parts.push(text.data);
    length += text.data.length;
  }
  return { nodes, starts, text: parts.join("") };
}

function matchRanges(root: HTMLElement, query: string): Range[] {
  const { nodes, starts, text } = textPieces(root);
  return findOffsets(text, query).map(([from, to]) => {
    const [startPiece, startOffset] = locate(starts, from);
    const [endPiece, endOffset] = locate(starts, to, true);
    const range = document.createRange();
    range.setStart(nodes[startPiece] as Text, startOffset);
    range.setEnd(nodes[endPiece] as Text, endOffset);
    return range;
  });
}

function paint(ranges: readonly Range[], current: number): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  const at = ranges[current];
  CSS.highlights.set(ALL, new Highlight(...ranges.filter((_, index) => index !== current)));
  CSS.highlights.set(CURRENT, at === undefined ? new Highlight() : new Highlight(at));
}

function clearPaint(): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  CSS.highlights.delete(ALL);
  CSS.highlights.delete(CURRENT);
}

/** Bring a match into the middle of the chat's scroller, if it is not already in view. */
function reveal(range: Range, scroller: HTMLElement): void {
  const box = range.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (box.top >= view.top + 24 && box.bottom <= view.bottom - 24) return;
  scroller.scrollTop += box.top - view.top - (view.height - box.height) / 2;
}

export function ChatFind({
  scrollerRef,
  sessionKey,
  platform = window.agenc?.platform ?? "",
}: {
  /** The open chat's scroller: matches are looked for in it and scrolled into view in it. */
  readonly scrollerRef: RefObject<HTMLElement | null>;
  /** Changes when another chat opens: the bar closes. */
  readonly sessionKey?: string | undefined;
  readonly platform?: string;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [total, setTotal] = useState(0);
  const [current, setCurrent] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const rangesRef = useRef<Range[]>([]);
  const currentRef = useRef(-1);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const show = useCallback((index: number, scroll: boolean) => {
    const ranges = rangesRef.current;
    const at = ranges.length === 0 ? -1 : Math.min(Math.max(index, 0), ranges.length - 1);
    currentRef.current = at;
    setCurrent(at);
    paint(ranges, at);
    const range = ranges[at];
    const scroller = scrollerRef.current;
    if (scroll && range !== undefined && scroller !== null) reveal(range, scroller);
  }, [scrollerRef]);

  const search = useCallback((keepPlace: boolean) => {
    const scroller = scrollerRef.current;
    rangesRef.current = scroller === null ? [] : matchRanges(scroller, query);
    setTotal(rangesRef.current.length);
    show(keepPlace ? currentRef.current : 0, !keepPlace);
  }, [query, scrollerRef, show]);

  const close = useCallback(() => {
    setOpen(false);
    rangesRef.current = [];
    currentRef.current = -1;
    setTotal(0);
    setCurrent(-1);
    clearPaint();
    const back = returnFocusRef.current;
    returnFocusRef.current = null;
    if (back !== null && back.isConnected) back.focus();
  }, []);

  // Cmd+F / Ctrl+F opens the bar, or selects its words when it is open already.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || !isFindShortcut(event, platform) || keyBelongsToPane(event.target)) return;
      event.preventDefault();
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== inputRef.current) returnFocusRef.current = active;
      setOpen(true);
      requestAnimationFrame(() => inputRef.current?.select());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [platform]);

  // Another chat: the bar and its marks go.
  useEffect(() => () => close(), [sessionKey, close]);

  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
  }, [open]);

  // New words: look again from the first match.
  useEffect(() => {
    if (!open) return;
    search(false);
  }, [open, search]);

  // The chat changes while the bar is open (a streamed answer, a fold opened): count again, keep the place.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!open || scroller === null || typeof MutationObserver === "undefined") return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => { frame = 0; search(true); });
    });
    observer.observe(scroller, { childList: true, subtree: true, characterData: true });
    return () => { observer.disconnect(); if (frame !== 0) cancelAnimationFrame(frame); };
  }, [open, scrollerRef, search]);

  useEffect(() => clearPaint, []);

  if (!open) return null;
  const step = (back: boolean): void => show(stepMatch(currentRef.current, rangesRef.current.length, back), true);
  const label = matchCountLabel(current, total, query);
  return (
    <div className="chat-find" role="search" aria-label="Find in chat">
      <input
        ref={inputRef}
        className="chat-find-input"
        type="text"
        aria-label="Find in chat"
        placeholder="Find in chat"
        spellCheck={false}
        value={query}
        onChange={event => setQuery(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            step(event.shiftKey);
          }
        }}
      />
      <span className={`chat-find-count${total === 0 && label !== "" ? " none" : ""}`} aria-live="polite" aria-atomic="true">{label}</span>
      <button type="button" className="chat-find-btn" aria-label="Previous match" title="Previous match (Shift+Enter)"
        disabled={total === 0} onClick={() => step(true)}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <button type="button" className="chat-find-btn" aria-label="Next match" title="Next match (Enter)"
        disabled={total === 0} onClick={() => step(false)}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <button type="button" className="chat-find-btn" aria-label="Close find" title="Close (Esc)" onClick={close}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>
    </div>
  );
}
