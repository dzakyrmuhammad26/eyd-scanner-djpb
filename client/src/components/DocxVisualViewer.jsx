import { useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import { CATEGORY_META } from '../utils/reviewHelpers';

function wrapRangeInBlock(textNodesInfo, matchStart, matchEnd, issue) {
  const affected = textNodesInfo.filter(
    (info) => info.end > matchStart && info.start < matchEnd
  );
  if (affected.length === 0) return false;

  // Potong batas akhir terlebih dahulu agar offset awal tetap valid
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

  // Pastikan wrapper selalu mewarisi font-weight (bold heading), ukuran font, dan menjaga spasi
  wrapper.style.fontWeight = 'inherit';
  wrapper.style.fontSize = 'inherit';
  wrapper.style.fontFamily = 'inherit';
  wrapper.style.fontStyle = 'inherit';
  wrapper.style.whiteSpace = 'pre-wrap';

  targetFirstNode.parentNode.insertBefore(wrapper, targetFirstNode);
  wrapper.appendChild(targetFirstNode);

  // Jika kata terpecah di beberapa run dalam DOM DOCX, gabungkan teksnya ke dalam wrapper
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
    list.push({
      node: current,
      start: cursor,
      end: cursor + len,
    });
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

    // Cari temuan yang teks paragrafnya cocok dengan elemen <p> ini
    const matchingIssues = issues
      .filter((issue) => {
        if (usedIssueIds.has(issue.id)) return false;
        const pText = (paragraphMap.get(issue.paragraphIndex) || '').replace(/\s+/g, ' ').trim();
        if (pText && (pText === normBlock || normBlock.includes(pText) || pText.includes(normBlock))) {
          return true;
        }
        return false;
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
        ctxPos !== -1
          ? ctxPos + beforeCtx.length
          : fresh.fullText.indexOf(issue.original);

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
  const containerRef = useRef(null);
  const [isRendered, setIsRendered] = useState(false);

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
        });

        if (!active) return;
        annotateRenderedDocxDom(hostEl, paragraphs, issues);
        setIsRendered(true);
      } catch {
        if (active) {
          onFallbackToTextMode();
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [sourceFile, paragraphs, issues, onFallbackToTextMode]);

  // Sinkronkan garis bawah & teks yang disetujui secara in-place tanpa merender ulang DOCX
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
    <div className="max-w-4xl mx-auto">
      {!isRendered && (
        <div className="bg-base-100 rounded-box border border-base-300 p-12 flex flex-col items-center gap-3 mb-4">
          <span className="loading loading-spinner loading-md" />
          <span className="text-sm text-base-content/70">Merender dokumen Word asli...</span>
        </div>
      )}

      <div
        ref={containerRef}
        onClick={handleContainerClick}
        className="bg-base-100 rounded-box border border-base-300 shadow-xs overflow-x-auto p-2 sm:p-6"
      />
    </div>
  );
}

export default DocxVisualViewer;
