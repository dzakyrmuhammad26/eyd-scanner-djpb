import { useEffect, useRef, useState } from 'react';
import { CATEGORY_META } from '../utils/reviewHelpers';

const POPOVER_WIDTH = 320;
const VIEWPORT_PADDING = 12;

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (e) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

function computePopoverCoords(rect) {
  if (!rect || typeof window === 'undefined') {
    return { top: 120, left: 24, placeAbove: false };
  }

  const spaceBelow = window.innerHeight - rect.bottom;
  const placeAbove = spaceBelow < 230 && rect.top > 240;
  const top = placeAbove ? Math.max(12, rect.top - 10) : rect.bottom + 8;
  const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - POPOVER_WIDTH - VIEWPORT_PADDING);
  const left = Math.min(Math.max(VIEWPORT_PADDING, rect.left), maxLeft);

  return { top, left, placeAbove };
}

function formatVisibleToken(token) {
  if (/^\s+$/.test(token)) {
    return `[spasi ×${token.length}]`;
  }
  if (/^\s+[,;:.?!]$/.test(token)) {
    return `[spasi]${token.trim()}`;
  }
  return token;
}

function IssuePopover({
  issue,
  anchorRect,
  decision,
  sameWordPendingCount,
  onFlagRevision,
  onMarkSafe,
  onMarkAllSafeSameWord,
  onRevert,
  onClose,
}) {
  const popoverRef = useRef(null);
  const isMobile = useIsMobile();
  const [liveRect, setLiveRect] = useState(null);
  const [customNote, setCustomNote] = useState(decision?.reviewNote || '');

  useEffect(() => {
    if (!issue) return undefined;

    function syncAnchorPosition() {
      if (isMobile) return;
      const el = document.querySelector(`[data-issue-id="${issue.id}"]`);
      if (el) {
        setLiveRect({ issueId: issue.id, rect: el.getBoundingClientRect() });
      }
    }

    function handlePointerDown(event) {
      if (popoverRef.current && popoverRef.current.contains(event.target)) {
        return;
      }
      if (event.target.closest?.(`[data-issue-id="${issue.id}"]`)) {
        return;
      }
      onClose();
    }

    window.addEventListener('scroll', syncAnchorPosition, true);
    window.addEventListener('resize', syncAnchorPosition);
    document.addEventListener('pointerdown', handlePointerDown);

    return () => {
      window.removeEventListener('scroll', syncAnchorPosition, true);
      window.removeEventListener('resize', syncAnchorPosition);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [issue, isMobile, onClose]);

  if (!issue) return null;

  const effectiveRect =
    liveRect && liveRect.issueId === issue.id ? liveRect.rect : anchorRect;
  const coords = isMobile ? null : computePopoverCoords(effectiveRect);
  const meta = CATEGORY_META[issue.category] || CATEGORY_META.TYPO;
  const isFlagged = decision?.status === 'flagged';
  const suggestions = issue.suggestions || [];

  const floatingStyle = coords
    ? {
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        width: `${POPOVER_WIDTH}px`,
        transform: coords.placeAbove ? 'translateY(-100%)' : 'none',
      }
    : undefined;

  return (
    <>
      {isMobile && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 bg-black/30 z-40"
        />
      )}

      <div
        ref={(node) => {
          popoverRef.current = node;
        }}
        role="dialog"
        aria-label="Detail temuan EYD dan Typo"
        style={floatingStyle}
        className={
          isMobile
            ? 'fixed inset-x-0 bottom-0 z-50 card bg-base-100 border-t border-base-300 shadow-2xl rounded-t-xl rounded-b-none max-h-[82dvh] overflow-y-auto'
            : 'card card-border bg-base-100 shadow-xl z-40'
        }
      >
        <div className="card-body p-4 sm:p-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-3.5 gap-2.5">
          {isMobile && (
            <div className="w-10 h-1 bg-base-300 rounded-full mx-auto -mt-1 mb-0.5" />
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`badge badge-xs ${meta.badgeClass}`}>{meta.shortLabel}</span>
              <span className="text-xs font-medium text-base-content/70 truncate">
                {issue.rule}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup detail"
              className="btn btn-ghost btn-sm sm:btn-xs btn-circle"
            >
              ✕
            </button>
          </div>

          <p className="text-xs text-base-content/75 leading-relaxed">{issue.reason}</p>

          {isFlagged ? (
            <div className="space-y-2.5 pt-1">
              <div className="space-y-1 text-xs bg-warning/10 border border-warning/30 px-2.5 py-2 rounded-field">
                <div className="flex items-center justify-between gap-2">
                  <span className="badge badge-soft badge-warning badge-xs font-semibold">
                    Perlu Revisi
                  </span>
                  <span className="font-mono text-base-content/75 break-all">
                    &ldquo;{formatVisibleToken(issue.original)}&rdquo;
                  </span>
                </div>
                {(decision.chosenSuggestion || decision.reviewNote) && (
                  <p className="text-[11px] text-base-content/80">
                    {decision.reviewNote
                      ? `Catatan: ${decision.reviewNote}`
                      : `Rekomendasi: "${formatVisibleToken(decision.chosenSuggestion)}"`}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onMarkSafe(issue.id)}
                  className="btn btn-ghost btn-sm sm:btn-xs"
                >
                  Ubah ke Aman
                </button>
                <button
                  type="button"
                  onClick={() => onRevert(issue.id)}
                  className="btn btn-sm sm:btn-xs"
                >
                  Reset Status
                </button>
              </div>
            </div>
          ) : (
            <>
              {suggestions.length > 0 ? (
                <div className="space-y-1.5 pt-0.5">
                  <span className="text-[11px] font-medium text-base-content/60">
                    Rekomendasi kamus (ketuk untuk tandai revisi):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {suggestions.map((suggestion, idx) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => onFlagRevision(issue.id, suggestion, customNote)}
                        className={`btn btn-sm sm:btn-xs font-mono ${
                          idx === 0 ? 'btn-soft btn-primary font-semibold' : 'btn-outline'
                        }`}
                      >
                        {formatVisibleToken(suggestion)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : issue.category === 'KATA_ASING' ? (
                <div className="text-xs text-base-content/75 bg-secondary/10 border border-secondary/20 px-2.5 py-2 rounded-field leading-relaxed">
                  Menurut <strong className="font-semibold">EYD V</strong>, istilah asing sebaiknya
                  dicetak miring (<em>italic</em>) atau gunakan padanan bahasa Indonesia.
                </div>
              ) : (
                <div className="text-xs italic text-base-content/60 bg-base-200/60 px-2.5 py-1.5 rounded-field">
                  Tidak ada saran otomatis di kamus. Tentukan apakah kata ini aman atau perlu revisi.
                </div>
              )}

              <div className="space-y-2 pt-1">
                <input
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onFlagRevision(issue.id, suggestions[0] || '', customNote);
                    }
                  }}
                  placeholder="Tambah catatan review (opsional)..."
                  className="input input-sm sm:input-xs w-full"
                />

                <button
                  type="button"
                  onClick={() => onFlagRevision(issue.id, suggestions[0] || '', customNote)}
                  className="btn btn-soft btn-warning btn-sm sm:btn-xs w-full"
                >
                  Tandai Perlu Revisi
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-base-200">
                <button
                  type="button"
                  onClick={() => onMarkSafe(issue.id)}
                  className="btn btn-ghost btn-sm sm:btn-xs text-success"
                >
                  ✓ Kata Ini Aman
                </button>

                {sameWordPendingCount > 1 && !/^\s+$/.test(issue.original) && (
                  <button
                    type="button"
                    onClick={() => onMarkAllSafeSameWord(issue.original)}
                    className="btn btn-ghost btn-sm sm:btn-xs"
                  >
                    Aman Semua ({sameWordPendingCount})
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

export default IssuePopover;
