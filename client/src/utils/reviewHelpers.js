export const CATEGORY_META = {
  TYPO: {
    label: 'Typo / Ejaan',
    shortLabel: 'Typo',
    badgeClass: 'badge-soft badge-error',
    underlineClass:
      'underline decoration-error decoration-wavy decoration-2 underline-offset-4 hover:bg-error/10',
    pdfOverlayClass:
      'border-b-2 border-error hover:bg-error/15 transition-colors',
  },
  KATA_BAKU: {
    label: 'Kata Tidak Baku',
    shortLabel: 'Kata Baku',
    badgeClass: 'badge-soft badge-warning',
    underlineClass:
      'underline decoration-warning decoration-2 underline-offset-4 hover:bg-warning/15',
    pdfOverlayClass:
      'border-b-2 border-warning hover:bg-warning/20 transition-colors',
  },
  EYD_TANDA_BACA: {
    label: 'Spasi & Tanda Baca EYD',
    shortLabel: 'Tanda Baca',
    badgeClass: 'badge-soft badge-info',
    underlineClass:
      'underline decoration-info decoration-2 underline-offset-4 hover:bg-info/15',
    pdfOverlayClass:
      'border-b-2 border-info hover:bg-info/20 transition-colors',
  },
  KATA_ASING: {
    label: 'Kata Asing (EYD V)',
    shortLabel: 'Kata Asing',
    badgeClass: 'badge-soft badge-secondary',
    underlineClass:
      'underline decoration-secondary decoration-dashed decoration-2 underline-offset-4 hover:bg-secondary/10',
    pdfOverlayClass:
      'border-b-2 border-secondary border-dashed hover:bg-secondary/15 transition-colors',
  },
};

export function selectIssuesForReviewExport(issues, decisions) {
  if (!Array.isArray(issues)) return [];
  const flagged = issues.filter((issue) => decisions[issue.id]?.status === 'flagged');
  if (flagged.length > 0) {
    return flagged;
  }
  return issues.filter((issue) => decisions[issue.id]?.status !== 'safe');
}

export function buildReviewAnnotationsPayload(paragraphs, issues, decisions) {
  const paragraphMap = new Map(paragraphs.map((p) => [p.index, p.text]));
  const selectedIssues = selectIssuesForReviewExport(issues, decisions);

  return selectedIssues.map((issue) => {
    const decision = decisions[issue.id] || {};
    const pText = paragraphMap.get(issue.paragraphIndex) || '';
    const contextBefore = pText.slice(Math.max(0, issue.start - 18), issue.start);
    const contextAfter = pText.slice(issue.end, Math.min(pText.length, issue.end + 18));

    return {
      id: issue.id,
      paragraphIndex: issue.paragraphIndex,
      start: issue.start,
      end: issue.end,
      original: issue.original,
      category: issue.category,
      rule: issue.rule,
      reason: issue.reason,
      suggestions: issue.suggestions || [],
      chosenSuggestion: decision.chosenSuggestion || '',
      reviewNote: decision.reviewNote || '',
      contextBefore,
      contextAfter,
      paragraphText: pText,
      pdfPatch: issue.pdfPatch || null,
      pdfBoxes: issue.pdfBoxes || null,
    };
  });
}

export function buildReviewChecklistText(paragraphs, issues, decisions, fileName = 'Dokumen') {
  const selected = selectIssuesForReviewExport(issues, decisions);
  const lines = [
    `DAFTAR TEMUAN REVIEW EYD & TYPO — ${fileName}`,
    `Total temuan untuk ditindaklanjuti: ${selected.length}`,
    '='.repeat(56),
    '',
  ];

  if (selected.length === 0) {
    lines.push('Tidak ada temuan yang perlu direvisi.');
    return lines.join('\n');
  }

  selected.forEach((issue, idx) => {
    const decision = decisions[issue.id] || {};
    const meta = CATEGORY_META[issue.category] || CATEGORY_META.TYPO;
    const pageInfo = issue.boxes?.[0]?.page ? `Halaman ${issue.boxes[0].page} • ` : '';
    const paraInfo = `Paragraf ${issue.paragraphIndex + 1}`;
    const note = decision.reviewNote?.trim()
      ? `Catatan: ${decision.reviewNote.trim()}`
      : decision.chosenSuggestion
      ? `Rekomendasi: ${decision.chosenSuggestion}`
      : issue.suggestions?.length > 0
      ? `Saran kamus: ${issue.suggestions.slice(0, 3).join(' / ')}`
      : '';

    lines.push(`${idx + 1}. [${pageInfo}${paraInfo} • ${meta.label}] "${issue.original}"`);
    if (note) lines.push(`   ${note}`);
    lines.push(`   Alasan: ${issue.reason}`);
    lines.push('');
  });

  return lines.join('\n');
}

export function applyAcceptedIssues(paragraphText, paragraphIssues, decisions) {
  const accepted = paragraphIssues
    .filter((issue) => decisions[issue.id]?.status === 'accepted')
    .sort((a, b) => b.start - a.start);

  let updated = paragraphText;
  for (const issue of accepted) {
    const replacement = decisions[issue.id]?.chosenSuggestion;
    if (typeof replacement !== 'string') continue;
    updated = updated.slice(0, issue.start) + replacement + updated.slice(issue.end);
  }
  return updated;
}

export function applyAcceptedIssuesWithMarks(paragraph, paragraphIssues, decisions) {
  const accepted = paragraphIssues
    .filter((issue) => decisions[issue.id]?.status === 'accepted')
    .sort((a, b) => b.start - a.start);

  let updatedText = paragraph.text;
  let updatedMarks = Array.isArray(paragraph.marks)
    ? paragraph.marks.map((m) => ({ ...m }))
    : [];

  for (const issue of accepted) {
    const replacement = decisions[issue.id]?.chosenSuggestion;
    if (typeof replacement !== 'string') continue;

    const delta = replacement.length - (issue.end - issue.start);
    updatedText =
      updatedText.slice(0, issue.start) + replacement + updatedText.slice(issue.end);

    updatedMarks = updatedMarks
      .map((m) => {
        if (m.end <= issue.start) return m;
        if (m.start >= issue.end) {
          return { ...m, start: m.start + delta, end: m.end + delta };
        }
        return {
          ...m,
          start: Math.min(m.start, issue.start),
          end: Math.max(issue.start + replacement.length, m.end + delta),
        };
      })
      .filter((m) => m.end > m.start);
  }

  return {
    text: updatedText,
    style: paragraph.style || {},
    marks: updatedMarks,
  };
}

export function buildReviewedParagraphs(paragraphs, issues, decisions) {
  const issuesByParagraph = new Map();
  for (const issue of issues) {
    if (!issuesByParagraph.has(issue.paragraphIndex)) {
      issuesByParagraph.set(issue.paragraphIndex, []);
    }
    issuesByParagraph.get(issue.paragraphIndex).push(issue);
  }

  return paragraphs.map((paragraph) => {
    const pIssues = issuesByParagraph.get(paragraph.index) || [];
    return applyAcceptedIssues(paragraph.text, pIssues, decisions);
  });
}

export function buildRichReviewedParagraphs(paragraphs, issues, decisions) {
  const issuesByParagraph = new Map();
  for (const issue of issues) {
    if (!issuesByParagraph.has(issue.paragraphIndex)) {
      issuesByParagraph.set(issue.paragraphIndex, []);
    }
    issuesByParagraph.get(issue.paragraphIndex).push(issue);
  }

  return paragraphs.map((paragraph) => {
    const pIssues = issuesByParagraph.get(paragraph.index) || [];
    return applyAcceptedIssuesWithMarks(paragraph, pIssues, decisions);
  });
}

export function buildReviewedDocumentText(paragraphs, issues, decisions) {
  return buildReviewedParagraphs(paragraphs, issues, decisions).join('\n\n');
}

export function buildAcceptedChangesPayload(paragraphs, issues, decisions, resolvedPdfTraits = {}) {
  const paragraphMap = new Map(paragraphs.map((p) => [p.index, p.text]));

  return issues
    .filter((issue) => decisions[issue.id]?.status === 'accepted')
    .map((issue) => {
      const pText = paragraphMap.get(issue.paragraphIndex) || '';
      const contextBefore = pText.slice(Math.max(0, issue.start - 18), issue.start);
      const contextAfter = pText.slice(issue.end, Math.min(pText.length, issue.end + 18));
      const trait = resolvedPdfTraits[issue.id];
      const mergedPdfPatch = issue.pdfPatch
        ? {
            ...issue.pdfPatch,
            ...(trait
              ? {
                  bold: Boolean(trait.bold ?? issue.pdfPatch.bold),
                  italic: Boolean(trait.italic ?? issue.pdfPatch.italic),
                  serif: Boolean(trait.serif ?? issue.pdfPatch.serif),
                  fontSize: trait.fontSize || issue.pdfPatch.fontSize,
                }
              : {}),
          }
        : null;

      return {
        id: issue.id,
        paragraphIndex: issue.paragraphIndex,
        start: issue.start,
        end: issue.end,
        original: issue.original,
        replacement: decisions[issue.id].chosenSuggestion,
        contextBefore,
        contextAfter,
        paragraphText: pText,
        pdfPatch: mergedPdfPatch,
      };
    });
}

export function triggerBlobDownload(blob, downloadName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = downloadName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
