import { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { CATEGORY_META } from '../utils/reviewHelpers';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function PdfPageSurface({
  pdfDoc,
  pageNumber,
  numPages,
  pageIssues,
  decisions,
  activeCategory,
  activeIssueId,
  zoom,
  onOpenIssue,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [pageSize, setPageSize] = useState({ width: 595, height: 842 });
  const [isNearViewport, setIsNearViewport] = useState(
    () => pageNumber <= 3 || typeof IntersectionObserver !== 'function'
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver !== 'function') {
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        if (visible) {
          setIsNearViewport(true);
        } else if (numPages > 20) {
          setIsNearViewport(false);
        }
      },
      { rootMargin: '500px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [numPages]);

  useEffect(() => {
    if (!isNearViewport) {
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return undefined;
    }

    let cancelled = false;
    let renderTask = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const pWidth = baseViewport.width || 595;
        const pHeight = baseViewport.height || 842;
        setPageSize({ width: pWidth, height: pHeight });

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const baseScale = window.innerWidth < 640 ? 1.35 : 1.65;
        const renderScale = baseScale * dpr;
        const hiViewport = page.getViewport({ scale: renderScale });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        canvas.width = Math.floor(hiViewport.width);
        canvas.height = Math.floor(hiViewport.height);

        renderTask = page.render({
          canvasContext: ctx,
          viewport: hiViewport,
        });
        await renderTask.promise;
      } catch {
        // Abaikan pembatalan render saat halaman berganti
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask?.cancel) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, isNearViewport]);

  return (
    <div
      ref={containerRef}
      style={{
        aspectRatio: `${pageSize.width} / ${pageSize.height}`,
        width: zoom > 1 ? `${Math.round(zoom * 100)}%` : '100%',
      }}
      className="relative max-w-none sm:max-w-4xl mx-auto bg-white shadow-sm border border-base-300 overflow-hidden select-none"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      <div className="absolute inset-0">
        {pageIssues.map(({ issue, box, boxIdx }) => {
          const decision = decisions[issue.id];
          const isCategoryVisible =
            activeCategory === 'ALL' || activeCategory === issue.category;

          if (decision?.status === 'safe' || decision?.status === 'ignored') return null;
          if (!decision && !isCategoryVisible) return null;

          const isActive = activeIssueId === issue.id;
          const isFlagged = decision?.status === 'flagged';
          const meta = CATEGORY_META[issue.category] || CATEGORY_META.TYPO;
          const isPrimaryBox = boxIdx === 0;

          return (
            <span
              key={`${issue.id}-b${boxIdx}`}
              role="button"
              tabIndex={0}
              data-issue-id={isPrimaryBox ? issue.id : undefined}
              onClick={(e) => {
                e.stopPropagation();
                onOpenIssue(issue.id, e.currentTarget.getBoundingClientRect());
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenIssue(issue.id, e.currentTarget.getBoundingClientRect());
                }
              }}
              title={
                isFlagged
                  ? `Ditandai Perlu Revisi${
                      decision.reviewNote
                        ? `: ${decision.reviewNote}`
                        : decision.chosenSuggestion
                        ? ` (Rekomendasi: ${decision.chosenSuggestion})`
                        : ''
                    }`
                  : issue.reason
              }
              style={{
                position: 'absolute',
                left: `${box.leftPct}%`,
                top: `${box.topPct}%`,
                width: `${box.widthPct}%`,
                height: `${box.heightPct}%`,
              }}
              className={`cursor-pointer after:content-[''] after:absolute after:-inset-y-1.5 after:-inset-x-1 ${
                isFlagged
                  ? 'bg-warning/25 border-b-2 border-warning hover:bg-warning/35 transition-colors'
                  : meta.pdfOverlayClass
              } ${isActive ? 'bg-primary/15 ring-1 ring-primary' : ''}`}
            />
          );
        })}
      </div>
    </div>
  );
}

function PdfVisualViewer({
  sourceFile,
  issues,
  decisions,
  activeCategory,
  activeIssueId,
  onOpenIssue,
  onFallbackToTextMode,
}) {
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [isRendering, setIsRendering] = useState(true);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let active = true;
    let loadedDoc = null;

    (async () => {
      try {
        const buffer = await sourceFile.arrayBuffer();
        const task = pdfjsLib.getDocument({ data: buffer });
        loadedDoc = await task.promise;
        if (!active) {
          await loadedDoc.destroy().catch(() => {});
          return;
        }
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setIsRendering(false);
      } catch {
        if (active) {
          setIsRendering(false);
          onFallbackToTextMode();
        }
      }
    })();

    return () => {
      active = false;
      if (loadedDoc) {
        loadedDoc.destroy().catch(() => {});
      }
    };
  }, [sourceFile, onFallbackToTextMode]);

  const issuesByPage = useMemo(() => {
    const map = new Map();
    for (const issue of issues) {
      if (!Array.isArray(issue.boxes)) continue;
      issue.boxes.forEach((box, boxIdx) => {
        if (!map.has(box.page)) map.set(box.page, []);
        map.get(box.page).push({ issue, box, boxIdx });
      });
    }
    return map;
  }, [issues]);

  if (isRendering) {
    return (
      <div className="max-w-4xl mx-auto bg-base-100 rounded-box border border-base-300 p-8 sm:p-12 flex flex-col items-center gap-3">
        <span className="loading loading-spinner loading-md" />
        <span className="text-sm text-base-content/70">Merender halaman PDF asli...</span>
      </div>
    );
  }

  if (!pdfDoc) return null;

  return (
    <div className="max-w-4xl mx-auto space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/70 px-1">
        <span>{numPages} halaman PDF</span>
        <div className="flex items-center gap-1.5">
          <div className="join">
            {[
              { value: 1, label: 'Pas Layar' },
              { value: 1.25, label: '125%' },
              { value: 1.5, label: '150%' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setZoom(opt.value)}
                className={`btn btn-xs join-item ${
                  zoom === opt.value ? 'btn-neutral' : 'btn-ghost'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onFallbackToTextMode}
            className="btn btn-ghost btn-xs sm:hidden"
          >
            Mode Teks
          </button>
        </div>
      </div>

      <div className={zoom > 1 ? 'overflow-x-auto pb-2' : ''}>
        <div className="space-y-4 sm:space-y-6">
          {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
            <PdfPageSurface
              key={pageNum}
              pdfDoc={pdfDoc}
              pageNumber={pageNum}
              numPages={numPages}
              pageIssues={issuesByPage.get(pageNum) || []}
              decisions={decisions}
              activeCategory={activeCategory}
              activeIssueId={activeIssueId}
              zoom={zoom}
              onOpenIssue={onOpenIssue}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default PdfVisualViewer;
