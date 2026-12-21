import { CATEGORY_META } from '../utils/reviewHelpers';

function isAllCapsHeading(text) {
  const letters = text.match(/\p{L}/gu) || [];
  return letters.length >= 3 && text.length <= 90 && !/\p{Ll}/u.test(text);
}

/**
 * Render potongan teks [rangeStart, rangeEnd) dengan mempertahankan mark inline
 * (bold / italic) yang tumpang tindih dengan rentang tersebut.
 */
function renderFormattedSlice(
  fullText,
  rangeStart,
  rangeEnd,
  marks,
  keyPrefix,
  overrideText = null,
  forceBold = false
) {
  const sliceText = overrideText !== null ? overrideText : fullText.slice(rangeStart, rangeEnd);

  if (overrideText !== null) {
    const activeMark = (marks || []).find((m) => m.start < rangeEnd && m.end > rangeStart);
    const shouldBold = Boolean(activeMark?.bold || forceBold);
    const shouldItalic = Boolean(activeMark?.italic);
    let node = overrideText;
    if (shouldItalic) node = <em>{node}</em>;
    if (shouldBold) node = <strong className="font-bold">{node}</strong>;
    return node;
  }

  if (!marks || marks.length === 0) {
    return forceBold ? <strong className="font-bold">{sliceText}</strong> : sliceText;
  }

  const overlapping = marks.filter((m) => m.start < rangeEnd && m.end > rangeStart);
  if (overlapping.length === 0) {
    return sliceText;
  }

  const pointsSet = new Set([rangeStart, rangeEnd]);
  for (const m of overlapping) {
    pointsSet.add(Math.max(rangeStart, m.start));
    pointsSet.add(Math.min(rangeEnd, m.end));
  }
  const points = Array.from(pointsSet).sort((a, b) => a - b);

  return points.slice(0, -1).map((segStart, idx) => {
    const segEnd = points[idx + 1];
    const piece = fullText.slice(segStart, segEnd);
    let bold = false;
    let italic = false;
    for (const m of overlapping) {
      if (m.start <= segStart && m.end >= segEnd) {
        if (m.bold) bold = true;
        if (m.italic) italic = true;
      }
    }
    let content = piece;
    if (italic) content = <em>{content}</em>;
    if (bold) content = <strong className="font-bold">{content}</strong>;
    return <span key={`${keyPrefix}-m-${segStart}`}>{content}</span>;
  });
}

function renderRangeWithIssues({
  paragraph,
  rangeStart,
  rangeEnd,
  paragraphIssues,
  decisions,
  activeCategory,
  activeIssueId,
  onOpenIssue,
  isHeading = false,
}) {
  const marks = paragraph.marks || [];
  const relevantIssues = paragraphIssues
    .filter((issue) => issue.start >= rangeStart && issue.end <= rangeEnd)
    .sort((a, b) => a.start - b.start);

  if (relevantIssues.length === 0) {
    return renderFormattedSlice(
      paragraph.text,
      rangeStart,
      rangeEnd,
      marks,
      `p${paragraph.index}`,
      null,
      isHeading
    );
  }

  const segments = [];
  let cursor = rangeStart;

  for (const issue of relevantIssues) {
    if (issue.start > cursor) {
      segments.push(
        <span key={`plain-${issue.id}-${cursor}`}>
          {renderFormattedSlice(
            paragraph.text,
            cursor,
            issue.start,
            marks,
            `plain-${issue.id}`,
            null,
            isHeading
          )}
        </span>
      );
    }

    const decision = decisions[issue.id];
    const isCategoryVisible = activeCategory === 'ALL' || activeCategory === issue.category;
    const isActive = activeIssueId === issue.id;
    const categoryInfo = CATEGORY_META[issue.category] || CATEGORY_META.TYPO;
    const isWhitespaceOnly = /^\s+$/.test(issue.original);

    if (decision?.status === 'flagged') {
      segments.push(
        <span
          key={issue.id}
          role="button"
          tabIndex={0}
          data-issue-id={issue.id}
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
            decision.reviewNote
              ? `Perlu Revisi: ${decision.reviewNote}`
              : decision.chosenSuggestion
              ? `Perlu Revisi (Rekomendasi: ${decision.chosenSuggestion})`
              : 'Ditandai Perlu Revisi (klik untuk ubah)'
          }
          className={`whitespace-pre-wrap rounded-xs cursor-pointer transition-colors bg-warning/25 underline decoration-warning decoration-2 underline-offset-4 hover:bg-warning/35 ${
            isActive ? 'ring-1 ring-warning' : ''
          }`}
        >
          {renderFormattedSlice(
            paragraph.text,
            issue.start,
            issue.end,
            marks,
            `flag-${issue.id}`,
            null,
            isHeading
          )}
        </span>
      );
    } else if (decision?.status === 'safe' || decision?.status === 'ignored' || !isCategoryVisible) {
      segments.push(
        <span key={issue.id}>
          {renderFormattedSlice(
            paragraph.text,
            issue.start,
            issue.end,
            marks,
            `ign-${issue.id}`,
            null,
            isHeading
          )}
        </span>
      );
    } else {
      segments.push(
        <span
          key={issue.id}
          role="button"
          tabIndex={0}
          data-issue-id={issue.id}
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
          className={`whitespace-pre-wrap rounded-xs cursor-pointer transition-colors ${categoryInfo.underlineClass} ${
            isWhitespaceOnly ? 'bg-info/15 px-0.5' : ''
          } ${isActive ? 'bg-base-300/70' : ''}`}
        >
          {renderFormattedSlice(
            paragraph.text,
            issue.start,
            issue.end,
            marks,
            `pend-${issue.id}`,
            null,
            isHeading
          )}
        </span>
      );
    }

    cursor = issue.end;
  }

  if (cursor < rangeEnd) {
    segments.push(
      <span key={`tail-${paragraph.index}-${cursor}`}>
        {renderFormattedSlice(
          paragraph.text,
          cursor,
          rangeEnd,
          marks,
          `tail-${paragraph.index}`,
          null,
          isHeading
        )}
      </span>
    );
  }

  return segments;
}

function DocumentSheet({
  paragraphs,
  issues,
  decisions,
  activeCategory,
  activeIssueId,
  onOpenIssue,
}) {
  const issuesByParagraph = new Map();
  for (const issue of issues) {
    if (!issuesByParagraph.has(issue.paragraphIndex)) {
      issuesByParagraph.set(issue.paragraphIndex, []);
    }
    issuesByParagraph.get(issue.paragraphIndex).push(issue);
  }

  // Deteksi apakah mayoritas paragraf dokumen menggunakan huruf serif (Times New Roman, dll.)
  let serifCount = 0;
  let sansCount = 0;
  for (const p of paragraphs) {
    if (p.style?.fontFamily === 'serif') serifCount += 1;
    else if (p.style?.fontFamily === 'sans') sansCount += 1;
  }
  const useDocumentSerif = serifCount > 0 && serifCount >= sansCount;

  return (
    <article className="max-w-4xl mx-auto bg-base-100 rounded-box border border-base-300 shadow-xs px-4 py-5 sm:px-16 sm:py-12">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pb-3.5 sm:pb-4 mb-5 sm:mb-7 border-b border-base-200 text-xs text-base-content/60 font-sans">
        <span className="font-medium text-base-content/70">Lembar Peninjauan Dokumen</span>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 sm:gap-4 text-[11px] sm:text-xs leading-6">
          <span className="whitespace-nowrap pb-0.5 underline decoration-error decoration-wavy decoration-2 underline-offset-4">
            Typo
          </span>
          <span className="whitespace-nowrap pb-0.5 underline decoration-warning decoration-2 underline-offset-4">
            Kata Tidak Baku
          </span>
          <span className="whitespace-nowrap pb-0.5 underline decoration-info decoration-2 underline-offset-4">
            Tanda Baca EYD
          </span>
          <span className="whitespace-nowrap pb-0.5 underline decoration-secondary decoration-dashed decoration-2 underline-offset-4">
            Kata Asing
          </span>
          <span className="whitespace-nowrap bg-warning/25 underline decoration-warning decoration-2 underline-offset-4 px-1.5 py-0.5 rounded-xs">
            Perlu Revisi
          </span>
        </div>
      </div>

      <div className={useDocumentSerif ? 'font-serif' : 'font-sans'}>
        {paragraphs.map((paragraph, idx) => {
          const pIssues = issuesByParagraph.get(paragraph.index) || [];
          const style = paragraph.style || {};
          const isCentered = style.align === 'center';
          const isJustified = style.align === 'justify';
          const isRight = style.align === 'right';
          const isHeading = Boolean(style.isHeading) || isAllCapsHeading(paragraph.text);
          const indentLevel = Number(style.indentLevel || 0);
          const listMarker = style.listMarker || null;

          // Rapatkan jarak antar baris judul yang berurutan di tengah (seperti judul 2 baris)
          const nextPara = paragraphs[idx + 1];
          const nextIsCentered = nextPara?.style?.align === 'center';
          const spacingClass = isCentered && nextIsCentered ? 'mb-0.5' : 'mb-3.5';

          const alignClass = isCentered
            ? 'text-center'
            : isRight
            ? 'text-right'
            : isJustified
            ? 'text-justify'
            : 'text-left';

          const indentClass =
            indentLevel >= 2 ? 'pl-8 sm:pl-16' : indentLevel === 1 ? 'pl-4 sm:pl-10' : '';

          const hasNoInlineBold = !paragraph.marks || paragraph.marks.length === 0;
          const headingWeightClass = isHeading && hasNoInlineBold ? 'font-bold' : '';
          const fontSizeClass = isCentered && isHeading
            ? 'text-base sm:text-lg leading-7'
            : 'text-[15px] sm:text-base leading-7';

          // Jika paragraf memiliki penanda list (1., 2., a., b.) dan tidak ada temuan yang memotong penanda itu,
          // render dengan hanging indent asli sehingga baris ke-2 lurus rapi di bawah teks, bukan di bawah nomor!
          if (listMarker && paragraph.text.startsWith(listMarker)) {
            const markerMatch = paragraph.text.match(/^(\S+\s+)/);
            const splitOffset = markerMatch ? markerMatch[1].length : 0;
            const crossesSplit = pIssues.some(
              (iss) => iss.start < splitOffset && iss.end > splitOffset
            );

            if (splitOffset > 0 && !crossesSplit) {
              return (
                <div
                  key={paragraph.index}
                  className={`flex items-baseline gap-2 ${indentClass} ${spacingClass} ${fontSizeClass} text-base-content`}
                >
                  <span className="w-6 shrink-0 select-none">
                    {renderRangeWithIssues({
                      paragraph,
                      rangeStart: 0,
                      rangeEnd: splitOffset,
                      paragraphIssues: pIssues,
                      decisions,
                      activeCategory,
                      activeIssueId,
                      onOpenIssue,
                      isHeading,
                    })}
                  </span>
                  <div className={`flex-1 min-w-0 whitespace-pre-wrap break-words ${alignClass}`}>
                    {renderRangeWithIssues({
                      paragraph,
                      rangeStart: splitOffset,
                      rangeEnd: paragraph.text.length,
                      paragraphIssues: pIssues,
                      decisions,
                      activeCategory,
                      activeIssueId,
                      onOpenIssue,
                      isHeading,
                    })}
                  </div>
                </div>
              );
            }
          }

          return (
            <p
              key={paragraph.index}
              className={`whitespace-pre-wrap break-words text-base-content ${alignClass} ${indentClass} ${headingWeightClass} ${fontSizeClass} ${spacingClass}`}
            >
              {renderRangeWithIssues({
                paragraph,
                rangeStart: 0,
                rangeEnd: paragraph.text.length,
                paragraphIssues: pIssues,
                decisions,
                activeCategory,
                activeIssueId,
                onOpenIssue,
                isHeading,
              })}
            </p>
          );
        })}
      </div>
    </article>
  );
}

export default DocumentSheet;
