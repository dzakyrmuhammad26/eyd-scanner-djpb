import { useCallback, useEffect, useMemo, useState } from 'react';
import DocumentSheet from './components/DocumentSheet';
import DocxVisualViewer from './components/DocxVisualViewer';
import EditorToolbar from './components/EditorToolbar';
import Footer from './components/Footer';
import Header from './components/Header';
import IssuePopover from './components/IssuePopover';
import PdfVisualViewer from './components/PdfVisualViewer';
import UploadZone from './components/UploadZone';
import {
  cancelActiveScan,
  exportAnnotatedDocx,
  exportAnnotatedPdf,
  preloadScannerEngine,
  scanDocumentFile,
  scanRawText,
} from './services/localScanner.service';

const IDLE_SESSION_TIMEOUT_MS = 15 * 60 * 1000; // 15 menit (keamanan komputer bersama)
import {
  buildReviewAnnotationsPayload,
  buildReviewChecklistText,
  selectIssuesForReviewExport,
  triggerBlobDownload,
} from './utils/reviewHelpers';

function App() {
  const [dictionaryError, setDictionaryError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  const [report, setReport] = useState(null);
  const [sourceFile, setSourceFile] = useState(null);
  const [viewMode, setViewMode] = useState('visual'); // 'visual' | 'text'

  const [history, setHistory] = useState({
    past: [],
    present: {},
    future: [],
  });

  const [activeCategory, setActiveCategory] = useState('ALL');
  const [activePopover, setActivePopover] = useState(null);

  const decisions = history.present;

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = setTimeout(() => setToastMessage(''), 2400);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const loadLocalDictionaries = useCallback(async () => {
    setDictionaryError('');
    try {
      await preloadScannerEngine();
    } catch (error) {
      setDictionaryError(
        error?.message || 'Gagal memuat kamus lokal ke memori browser. Silakan coba muat ulang.'
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await preloadScannerEngine();
      } catch (error) {
        if (active) {
          setDictionaryError(
            error?.message ||
              'Gagal memuat kamus lokal ke memori browser. Silakan coba muat ulang.'
          );
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const commitDecisions = useCallback((updater) => {
    setHistory((prev) => {
      const nextPresent =
        typeof updater === 'function' ? updater(prev.present) : updater;
      return {
        past: [...prev.past, prev.present],
        present: nextPresent,
        future: [],
      };
    });
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      const newPast = prev.past.slice(0, -1);
      return {
        past: newPast,
        present: previous,
        future: [prev.present, ...prev.future],
      };
    });
    setActivePopover(null);
    showToast('Perubahan terakhir dibatalkan (Undo)');
  }, [showToast]);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const [next, ...restFuture] = prev.future;
      return {
        past: [...prev.past, prev.present],
        present: next,
        future: restFuture,
      };
    });
    setActivePopover(null);
    showToast('Perubahan diterapkan kembali (Redo)');
  }, [showToast]);

  useEffect(() => {
    if (!report) return undefined;

    function handleKeyDown(event) {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) {
        return;
      }

      if (event.key === 'Escape') {
        setActivePopover(null);
        return;
      }

      const isMod = event.ctrlKey || event.metaKey;
      if (!isMod) return;

      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        if (history.past.length > 0) {
          event.preventDefault();
          handleUndo();
        }
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        if (history.future.length > 0) {
          event.preventDefault();
          handleRedo();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [report, history.past.length, history.future.length, handleUndo, handleRedo]);

  function applyScanResult(data, uploadedFile = null) {
    setReport(data);
    setSourceFile(uploadedFile);
    setViewMode(uploadedFile ? 'visual' : 'text');
    setHistory({ past: [], present: {}, future: [] });
    setActiveCategory('ALL');
    setActivePopover(null);
    setDictionaryError('');
  }

  const clearSessionState = useCallback(() => {
    setReport(null);
    setSourceFile(null);
    setViewMode('visual');
    setHistory({ past: [], present: {}, future: [] });
    setActiveCategory('ALL');
    setActivePopover(null);
    setErrorMessage('');
  }, []);

  // Bersihkan state dari memori saat meninggalkan/menutup tab (cegah snapshot BFCache komputer bersama)
  useEffect(() => {
    function handlePageHide() {
      clearSessionState();
    }
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [clearSessionState]);

  // Auto-clear sesi dokumen setelah 15 menit tidak aktif pada komputer bersama
  useEffect(() => {
    if (!report) return undefined;

    let idleTimer;
    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        clearSessionState();
        showToast('Sesi dokumen dibersihkan otomatis setelah 15 menit tidak aktif.');
      }, IDLE_SESSION_TIMEOUT_MS);
    };

    const activityEvents = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    activityEvents.forEach((evt) => window.addEventListener(evt, resetIdleTimer, { passive: true }));
    resetIdleTimer();

    return () => {
      clearTimeout(idleTimer);
      activityEvents.forEach((evt) => window.removeEventListener(evt, resetIdleTimer));
    };
  }, [report, clearSessionState, showToast]);

  async function handleScanFile(file, options) {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const data = await scanDocumentFile(file, options);
      applyScanResult(data, file);
    } catch (error) {
      if (error?.code === 'SCAN_CANCELLED') {
        showToast('Pemindaian dibatalkan');
      } else {
        setErrorMessage(error.message || 'Gagal memindai dokumen.');
      }
    } finally {
      setIsLoading(false);
    }
  }

  async function handleScanText(text, options) {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const data = await scanRawText(text, options);
      applyScanResult(data, null);
    } catch (error) {
      if (error?.code === 'SCAN_CANCELLED') {
        showToast('Pemindaian dibatalkan');
      } else {
        setErrorMessage(error.message || 'Gagal memindai teks.');
      }
    } finally {
      setIsLoading(false);
    }
  }

  function handleCancelScan() {
    cancelActiveScan();
  }

  function handleOpenIssue(issueId, rect) {
    setActivePopover((prev) =>
      prev?.issueId === issueId ? null : { issueId, rect }
    );
  }

  function handleFlagRevision(issueId, chosenSuggestion = '', reviewNote = '') {
    commitDecisions((prev) => ({
      ...prev,
      [issueId]: {
        status: 'flagged',
        chosenSuggestion: chosenSuggestion || '',
        reviewNote: (reviewNote || '').trim(),
      },
    }));
    setActivePopover(null);
  }

  function handleMarkSafe(issueId) {
    commitDecisions((prev) => ({
      ...prev,
      [issueId]: { status: 'safe' },
    }));
    setActivePopover(null);
  }

  function handleMarkAllSafeSameWord(word) {
    if (!report) return;
    const targetLower = word.toLowerCase();
    let count = 0;

    commitDecisions((prev) => {
      const next = { ...prev };
      for (const issue of report.issues) {
        if (!next[issue.id] && issue.original.toLowerCase() === targetLower) {
          next[issue.id] = { status: 'safe' };
          count += 1;
        }
      }
      return next;
    });

    setActivePopover(null);
    if (count > 0) {
      showToast(`Menandai aman ${count} kemunculan kata "${word}"`);
    }
  }

  function handleRevertIssue(issueId) {
    commitDecisions((prev) => {
      const next = { ...prev };
      delete next[issueId];
      return next;
    });
    setActivePopover(null);
  }

  const { pendingCounts, flaggedCount, safeCount, exportTargetCount } = useMemo(() => {
    const counts = {
      ALL: 0,
      TYPO: 0,
      KATA_BAKU: 0,
      EYD_TANDA_BACA: 0,
      KATA_ASING: 0,
    };
    let flagged = 0;
    let safe = 0;

    if (report) {
      for (const issue of report.issues) {
        const decision = decisions[issue.id];
        if (!decision) {
          counts.ALL += 1;
          if (counts[issue.category] !== undefined) {
            counts[issue.category] += 1;
          }
        } else if (decision.status === 'flagged') {
          flagged += 1;
        } else if (decision.status === 'safe' || decision.status === 'ignored') {
          safe += 1;
        }
      }
    }

    const exportTotal = report ? selectIssuesForReviewExport(report.issues, decisions).length : 0;

    return {
      pendingCounts: counts,
      flaggedCount: flagged,
      safeCount: safe,
      exportTargetCount: exportTotal,
    };
  }, [report, decisions]);

  const visiblePendingIssues = useMemo(() => {
    if (!report) return [];
    return report.issues.filter(
      (issue) =>
        !decisions[issue.id] &&
        (activeCategory === 'ALL' || issue.category === activeCategory)
    );
  }, [report, decisions, activeCategory]);

  function handleJumpIssue(direction) {
    if (visiblePendingIssues.length === 0) return;

    const currentIdx = activePopover
      ? visiblePendingIssues.findIndex((i) => i.id === activePopover.issueId)
      : -1;

    let nextIdx;
    if (currentIdx === -1) {
      nextIdx = direction >= 0 ? 0 : visiblePendingIssues.length - 1;
    } else {
      nextIdx =
        (currentIdx + direction + visiblePendingIssues.length) %
        visiblePendingIssues.length;
    }

    const targetIssue = visiblePendingIssues[nextIdx];
    const el = document.querySelector(`[data-issue-id="${targetIssue.id}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        setActivePopover({
          issueId: targetIssue.id,
          rect: el.getBoundingClientRect(),
        });
      }, 180);
    }
  }

  async function handleDownloadPdf() {
    if (!report || !sourceFile) return;
    setIsExporting(true);
    setErrorMessage('');
    try {
      const reviewAnnotations = buildReviewAnnotationsPayload(
        report.paragraphs,
        report.issues,
        decisions
      );
      const { blob, downloadName } = await exportAnnotatedPdf({
        sourceFile,
        fileName: report.meta.fileName,
        reviewAnnotations,
      });
      triggerBlobDownload(blob, downloadName);
      showToast(`Berhasil mengunduh ${downloadName}`);
    } catch (error) {
      setErrorMessage(error.message || 'Gagal mengunduh PDF ber-anotasi.');
    } finally {
      setIsExporting(false);
    }
  }

  async function handleDownloadDocx() {
    if (!report) return;
    setIsExporting(true);
    setErrorMessage('');
    try {
      const reviewAnnotations = buildReviewAnnotationsPayload(
        report.paragraphs,
        report.issues,
        decisions
      );

      const { blob, downloadName } = await exportAnnotatedDocx({
        sourceFile,
        fileName: report.meta.fileName,
        reviewAnnotations,
      });

      triggerBlobDownload(blob, downloadName);
      showToast(`Berhasil mengunduh ${downloadName}`);
    } catch (error) {
      setErrorMessage(error.message || 'Gagal mengunduh dokumen Word.');
    } finally {
      setIsExporting(false);
    }
  }

  function handleDownloadTxt() {
    if (!report) return;
    const checklistText = buildReviewChecklistText(
      report.paragraphs,
      report.issues,
      decisions,
      report.meta.fileName
    );
    const baseName = (report.meta.fileName || 'dokumen').replace(/\.[^.]+$/, '');
    const blob = new Blob([checklistText], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `${baseName}_catatan_review.txt`);
    showToast(`Berhasil mengunduh ${baseName}_catatan_review.txt`);
  }

  async function handleCopyText() {
    if (!report) return;
    const checklistText = buildReviewChecklistText(
      report.paragraphs,
      report.issues,
      decisions,
      report.meta.fileName
    );
    try {
      await navigator.clipboard.writeText(checklistText);
      showToast('Disalin ke clipboard — bersihkan clipboard jika memakai komputer bersama');
    } catch {
      setErrorMessage('Browser menolak akses clipboard otomatis.');
    }
  }

  function handleResetScan() {
    clearSessionState();
  }

  const handleFallbackToTextMode = useCallback(() => {
    setViewMode('text');
  }, []);

  const activeIssue = useMemo(() => {
    if (!report || !activePopover) return null;
    return report.issues.find((item) => item.id === activePopover.issueId) || null;
  }, [report, activePopover]);

  const sameWordPendingCount = useMemo(() => {
    if (!report || !activeIssue) return 0;
    const target = activeIssue.original.toLowerCase();
    return report.issues.filter(
      (item) => !decisions[item.id] && item.original.toLowerCase() === target
    ).length;
  }, [report, activeIssue, decisions]);

  const isOriginalDocx = Boolean(
    sourceFile && sourceFile.name.toLowerCase().endsWith('.docx')
  );
  const isOriginalPdf = Boolean(
    sourceFile && sourceFile.name.toLowerCase().endsWith('.pdf')
  );
  const hasVisualFile = isOriginalDocx || isOriginalPdf;

  return (
    <div
      id="top"
      className={`min-h-screen flex flex-col ${report ? 'bg-base-200/50' : 'bg-base-100'}`}
    >
      <Header onResetHome={handleResetScan} />

      {report && (
        <EditorToolbar
          report={report}
          isOriginalDocx={isOriginalDocx}
          isOriginalPdf={isOriginalPdf}
          hasVisualFile={hasVisualFile}
          viewMode={viewMode}
          onChangeViewMode={(mode) => {
            setViewMode(mode);
            setActivePopover(null);
          }}
          pendingCounts={pendingCounts}
          flaggedCount={flaggedCount}
          safeCount={safeCount}
          exportTargetCount={exportTargetCount}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          isExporting={isExporting}
          activeCategory={activeCategory}
          onSelectCategory={(cat) => {
            setActiveCategory(cat);
            setActivePopover(null);
          }}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onJumpIssue={handleJumpIssue}
          onDownloadPdf={handleDownloadPdf}
          onDownloadDocx={handleDownloadDocx}
          onDownloadTxt={handleDownloadTxt}
          onCopyText={handleCopyText}
          onReset={handleResetScan}
        />
      )}

      <main
        className={`flex-1 px-3 sm:px-4 lg:px-8 pt-4 sm:py-6 space-y-4 ${
          report ? 'pb-20 sm:pb-6' : 'pb-6'
        }`}
      >
        {dictionaryError && (
          <div role="alert" className="alert alert-soft alert-warning max-w-3xl mx-auto text-xs sm:text-sm">
            <span>{dictionaryError}</span>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={loadLocalDictionaries}
            >
              Muat Ulang Kamus
            </button>
          </div>
        )}

        {errorMessage && (
          <div role="alert" className="alert alert-soft alert-error max-w-3xl mx-auto">
            <span>{errorMessage}</span>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setErrorMessage('')}
            >
              Tutup
            </button>
          </div>
        )}

        {report?.meta?.hasMinimalSelectableText && (
          <div role="alert" className="alert alert-soft alert-info max-w-4xl mx-auto">
            <span>
              Dokumen berhasil dimuat. Sebagian besar elemen berupa grafik, diagram, atau gambar
              non-teks — hanya teks digital yang diperiksa.
            </span>
          </div>
        )}

        {(report?.meta?.issuesTruncated || report?.meta?.paragraphsTruncated) && (
          <div role="alert" className="alert alert-soft alert-warning max-w-4xl mx-auto text-xs sm:text-sm">
            <span>
              Dokumen berukuran sangat besar: hasil tampilan dibatasi hingga 3.000 temuan / 5.000
              paragraf agar browser tetap responsif.
            </span>
          </div>
        )}

        {!report ? (
          <UploadZone
            isLoading={isLoading}
            onScanFile={handleScanFile}
            onScanText={handleScanText}
            onCancelScan={handleCancelScan}
            onClientError={setErrorMessage}
          />
        ) : viewMode === 'visual' && isOriginalPdf ? (
          <PdfVisualViewer
            sourceFile={sourceFile}
            issues={report.issues}
            decisions={decisions}
            activeCategory={activeCategory}
            activeIssueId={activePopover?.issueId ?? null}
            onOpenIssue={handleOpenIssue}
            onFallbackToTextMode={handleFallbackToTextMode}
          />
        ) : viewMode === 'visual' && isOriginalDocx ? (
          <DocxVisualViewer
            sourceFile={sourceFile}
            paragraphs={report.paragraphs}
            issues={report.issues}
            decisions={decisions}
            activeCategory={activeCategory}
            activeIssueId={activePopover?.issueId ?? null}
            onOpenIssue={handleOpenIssue}
            onFallbackToTextMode={handleFallbackToTextMode}
          />
        ) : (
          <DocumentSheet
            paragraphs={report.paragraphs}
            issues={report.issues}
            decisions={decisions}
            activeCategory={activeCategory}
            activeIssueId={activePopover?.issueId ?? null}
            onOpenIssue={handleOpenIssue}
          />
        )}
      </main>

      <IssuePopover
        key={activeIssue?.id || 'empty-popover'}
        issue={activeIssue}
        anchorRect={activePopover?.rect ?? null}
        decision={activeIssue ? decisions[activeIssue.id] : null}
        sameWordPendingCount={sameWordPendingCount}
        onFlagRevision={handleFlagRevision}
        onMarkSafe={handleMarkSafe}
        onMarkAllSafeSameWord={handleMarkAllSafeSameWord}
        onRevert={handleRevertIssue}
        onClose={() => setActivePopover(null)}
      />

      {toastMessage && (
        <div className={`toast toast-end z-50 ${report ? 'bottom-16 sm:bottom-4' : 'bottom-4'}`}>
          <div className="alert alert-soft alert-info shadow-md py-2 px-3.5 text-xs">
            <span>{toastMessage}</span>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}

export default App;
