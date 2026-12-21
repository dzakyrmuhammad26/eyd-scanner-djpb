import { useCallback, useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import { sanitizeDocxRenderedContainer } from '../utils/domSanitizer';
import { CATEGORY_META } from '../utils/reviewHelpers';

function wrapRangeInBlock(textNodesInfo, matchStart, matchEnd, issue) {
  const affected = textNodesInfo.filter(
    (info) => info.end > matchStart && info.start < matchEnd
  );
  if (affected.length === 0) return false;

  const lastInfo = affected[affected.length - 1];
  const cutEndOffset = matchEnd - lastInfo.start;
  if (cutEndOffset < lastInfo.node.nodeValue.length) {
    lastInfo.node.splitText(cutEndOffset);
  }

  const firstInfo = affected[0];
  const cutStartOffset = matchStart - firstInfo.start;
  let targetFirstNode = firstInfo.node;
  if (cutStartOffset > 0) {
    targetFirstNode = firstInfo.node.splitText(cutStartOffset);
  }

  const wrapper = document.createElement('span');
  wrapper.setAttribute('data-issue-id', issue.id);
  wrapper.setAttribute('data-original', issue.original);
  wrapper.setAttribute('data-category', issue.category);
  wrapper.setAttribute('tabindex', '0');
  wrapper.setAttribute('role', 'button');

  wrapper.style.fontWeight = 'inherit';
  wrapper.style.fontSize = 'inherit';
  wrapper.style.fontFamily = 'inherit';
  wrapper.style.fontStyle = 'inherit';
  wrapper.style.whiteSpace = 'pre-wrap';

  targetFirstNode.parentNode.insertBefore(wrapper, targetFirstNode);
  wrapper.appendChild(targetFirstNode);

  for (let i = 1; i < affected.length; i += 1) {
    const extraNode = affected[i].node;
    if (extraNode.parentNode) {
      wrapper.appendChild(extraNode);
    }
  }

  return true;
}

function collectBlockTextNodes(blockEl) {
  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      if (node.parentElement?.closest('[data-issue-id]')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const list = [];
  let cursor = 0;
  let current = walker.nextNode();
  while (current) {
    const len = current.nodeValue.length;
    list.push({ node: current, start: cursor, end: cursor + len });
    cursor += len;
    current = walker.nextNode();
  }

  const fullText = list.map((item) => item.node.nodeValue).join('');
  return { list, fullText };
}

function annotateRenderedDocxDom(rootContainer, paragraphs, issues) {
  if (!rootContainer || !issues.length) return;

  const paragraphMap = new Map(paragraphs.map((p) => [p.index, p.text]));
  const domBlocks = Array.from(rootContainer.querySelectorAll('p'));
  if (domBlocks.length === 0) return;

  const usedIssueIds = new Set();

  for (const block of domBlocks) {
    const initial = collectBlockTextNodes(block);
    const normBlock = initial.fullText.replace(/\s+/g, ' ').trim();
    if (!normBlock) continue;

    const matchingIssues = issues
      .filter((issue) => {
        if (usedIssueIds.has(issue.id)) return false;
        const pText = (paragraphMap.get(issue.paragraphIndex) || '').replace(/\s+/g, ' ').trim();
        return pText && (pText === normBlock || normBlock.includes(pText) || pText.includes(normBlock));
      })
      .sort((a, b) => b.start - a.start);

    for (const issue of matchingIssues) {
      const fresh = collectBlockTextNodes(block);
      const pText = paragraphMap.get(issue.paragraphIndex) || '';
      const beforeCtx = pText.slice(Math.max(0, issue.start - 14), issue.start);
      const afterCtx = pText.slice(issue.end, Math.min(pText.length, issue.end + 14));

      const exactNeedle = `${beforeCtx}${issue.original}${afterCtx}`;
      const ctxPos = fresh.fullText.indexOf(exactNeedle);
      const foundStart =
        ctxPos !== -1 ? ctxPos + beforeCtx.length : fresh.fullText.indexOf(issue.original);

      if (foundStart !== -1) {
        const wrapped = wrapRangeInBlock(
          fresh.list,
          foundStart,
          foundStart + issue.original.length,
          issue
        );
        if (wrapped) usedIssueIds.add(issue.id);
      }
    }
  }
}

function DocxVisualViewer({
  sourceFile,
  paragraphs,
  issues,
  decisions,
  activeCategory,
  activeIssueId,
  onOpenIssue,
  onFallbackToTextMode,
}) {
  const viewportRef = useRef(null);
  const containerRef = useRef(null);
  const [isRendered, setIsRendered] = useState(false);
  const [fitToWidth, setFitToWidth] = useState(true);
  const [metrics, setMetrics] = useState({ scale: 1, height: null });

  const recomputeScale = useCallback(() => {
    const viewport = viewportRef.current;
    const host = containerRef.current;
    if (!viewport || !host) return;

    const availableWidth = viewport.clientWidth;
    const pageEl = host.querySelector('.docx-page');
    const naturalWidth = Math.max(pageEl?.offsetWidth || 0, host.scrollWidth || 0);
    const naturalHeight = host.scrollHeight || 0;

    if (!availableWidth || !naturalWidth || !naturalHeight) {
      setMetrics({ scale: 1, height: null });
      return;
    }

    const nextScale = fitToWidth ? Math.min(1, availableWidth / naturalWidth) : 1;
    setMetrics({
      scale: nextScale,
      height: nextScale < 0.999 ? Math.ceil(naturalHeight * nextScale) : null,
    });
  }, [fitToWidth]);

  useEffect(() => {
    let active = true;
    const hostEl = containerRef.current;
    if (!hostEl) return undefined;

    hostEl.innerHTML = '';

    (async () => {
      try {
        const buffer = await sourceFile.arrayBuffer();
        if (!active) return;

        await renderAsync(buffer, hostEl, null, {
          className: 'docx-page',
          inWrapper: false,
          ignoreWidth: false,
          ignoreHeight: false,
          breakPages: true,
          useBase64URL: true,
          renderAltChunks: false,
          renderChanges: false,
          renderComments: false,
          experimental: false,
        });

        if (!active) return;
        sanitizeDocxRenderedContainer(hostEl);
        annotateRenderedDocxDom(hostEl, paragraphs, issues);
        setIsRendered(true);
        requestAnimationFrame(recomputeScale);
      } catch {
        if (active) {
          onFallbackToTextMode();
        }
      }
    })();

    return () => {
      active = false;
      hostEl.innerHTML = '';
    };
  }, [sourceFile, paragraphs, issues, onFallbackToTextMode, recomputeScale]);

  useEffect(() => {
    if (!isRendered) return undefined;
    recomputeScale();

    const observer = new ResizeObserver(recomputeScale);
    if (viewportRef.current) observer.observe(viewportRef.current);
    return () => observer.disconnect();
  }, [isRendered, recomputeScale]);

  useEffect(() => {
    const hostEl = containerRef.current;
    if (!hostEl || !isRendered) return;

    const nodes = hostEl.querySelectorAll('[data-issue-id]');
    nodes.forEach((span) => {
      const id = span.getAttribute('data-issue-id');
      const original = span.getAttribute('data-original') || '';
      const category = span.getAttribute('data-category') || 'TYPO';
      const decision = decisions[id];
      const meta = CATEGORY_META[category] || CATEGORY_META.TYPO;
      const isVisible = activeCategory === 'ALL' || activeCategory === category;
      const isActive = activeIssueId === id;

      if (decision?.status === 'flagged') {
        span.textContent = original;
        span.className = `cursor-pointer bg-warning/25 underline decoration-warning decoration-2 underline-offset-4 hover:bg-warning/35 ${
          isActive ? 'ring-1 ring-warning' : ''
        }`;
      } else if (decision?.status === 'safe' || decision?.status === 'ignored' || !isVisible) {
        span.textContent = original;
        span.className = '';
      } else {
        span.textContent = original;
        span.className = `cursor-pointer ${meta.underlineClass} ${
          isActive ? 'bg-base-300/60' : ''
        }`;
      }
    });
  }, [isRendered, decisions, activeCategory, activeIssueId]);

  function handleContainerClick(event) {
    // Nonaktifkan navigasi hyperlink di dalam lembar review dokumen Word
    if (event.target.closest?.('a')) {
      event.preventDefault();
    }

    const target = event.target.closest?.('[data-issue-id]');
    if (!target) return;
    const issueId = target.getAttribute('data-issue-id');
    const decision = decisions[issueId];
    if (decision?.status === 'safe' || decision?.status === 'ignored') return;

    const category = target.getAttribute('data-category');
    if (!decision && activeCategory !== 'ALL' && activeCategory !== category) return;

    event.stopPropagation();
    onOpenIssue(issueId, target.getBoundingClientRect());
  }

  return (
    <div className="max-w-4xl mx-auto space-y-2">
      {!isRendered && (
        <div className="bg-base-100 rounded-box border border-base-300 p-8 sm:p-12 flex flex-col items-center gap-3 mb-4">
          <span className="loading loading-spinner loading-md" />
          <span className="text-sm text-base-content/70">Merender dokumen Word asli...</span>
        </div>
      )}

      {isRendered && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/70 px-1">
          <span>
            {metrics.scale < 0.99
              ? `Skala otomatis ${Math.round(metrics.scale * 100)}% (pas lebar layar)`
              : 'Tampilan Word Asli (100%)'}
          </span>
          <div className="flex items-center gap-1.5">
            <div className="join">
              <button
                type="button"
                onClick={() => setFitToWidth(true)}
                className={`btn btn-xs join-item ${fitToWidth ? 'btn-neutral' : 'btn-ghost'}`}
              >
                Pas Layar
              </button>
              <button
                type="button"
                onClick={() => setFitToWidth(false)}
                className={`btn btn-xs join-item ${!fitToWidth ? 'btn-neutral' : 'btn-ghost'}`}
              >
                100%
              </button>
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
      )}

      <div
        ref={viewportRef}
        className={`bg-base-100 rounded-box border border-base-300 shadow-xs p-2 sm:p-6 ${
          fitToWidth ? 'overflow-hidden' : 'overflow-x-auto'
        }`}
      >
        <div
          style={
            metrics.height && fitToWidth
              ? { height: `${metrics.height}px`, overflow: 'hidden' }
              : undefined
          }
        >
          <div
            ref={containerRef}
            onClick={handleContainerClick}
            style={
              metrics.scale < 0.999 && fitToWidth
                ? {
                    transform: `scale(${metrics.scale})`,
                    transformOrigin: 'top left',
                    width: 'max-content',
                  }
                : undefined
            }
          />
        </div>
      </div>
    </div>
  );
}

export default DocxVisualViewer;
