import { useRef } from 'react';
import { CATEGORY_META } from '../utils/reviewHelpers';

function EditorToolbar({
  report,
  isOriginalDocx,
  isOriginalPdf,
  hasVisualFile,
  viewMode,
  onChangeViewMode,
  pendingCounts,
  flaggedCount,
  safeCount,
  exportTargetCount,
  canUndo,
  canRedo,
  isExporting,
  activeCategory,
  onSelectCategory,
  onUndo,
  onRedo,
  onJumpIssue,
  onDownloadPdf,
  onDownloadDocx,
  onDownloadTxt,
  onCopyText,
  onReset,
}) {
  const dropdownRef = useRef(null);
  const { meta } = report;

  function closeDropdown() {
    if (dropdownRef.current) {
      dropdownRef.current.open = false;
    }
  }

  const activePendingTotal =
    activeCategory === 'ALL'
      ? pendingCounts.ALL
      : pendingCounts[activeCategory] ?? 0;

  return (
    <div className="sticky top-0 z-20 bg-base-100/95 backdrop-blur border-b border-base-300">
      <div className="max-w-5xl mx-auto px-4 py-2.5 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2
              className="font-semibold text-sm truncate max-w-44 sm:max-w-72"
              title={meta.fileName}
            >
              {meta.fileName}
            </h2>
            <span className="badge badge-soft badge-xs uppercase">{meta.fileType}</span>
            <span className="text-xs text-base-content/60 hidden md:inline">
              • {pendingCounts.ALL} belum ditinjau
              {flaggedCount > 0 ? `, ${flaggedCount} perlu revisi` : ''}
              {safeCount > 0 ? `, ${safeCount} aman` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="join">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="Urungkan aksi terakhir (Ctrl+Z)"
                className="btn btn-xs sm:btn-sm join-item"
              >
                ↶ Undo
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="Ulangi aksi (Ctrl+Y)"
                className="btn btn-xs sm:btn-sm join-item"
              >
                ↷ Redo
              </button>
            </div>

            <div className="join">
              <button
                type="button"
                onClick={() => onJumpIssue(-1)}
                disabled={activePendingTotal === 0}
                title="Lompat ke temuan sebelumnya"
                className="btn btn-xs sm:btn-sm join-item"
              >
                ←
              </button>
              <button
                type="button"
                onClick={() => onJumpIssue(1)}
                disabled={activePendingTotal === 0}
                title="Lompat ke temuan berikutnya"
                className="btn btn-xs sm:btn-sm join-item"
              >
                Temuan Berikutnya →
              </button>
            </div>

            <details ref={dropdownRef} className="dropdown dropdown-end">
              <summary className="btn btn-primary btn-xs sm:btn-sm">
                {isExporting && <span className="loading loading-spinner loading-xs" />}
                Unduh Hasil Review ▾
              </summary>
              <ul className="dropdown-content menu bg-base-100 rounded-box border border-base-300 shadow-lg w-72 p-1.5 mt-1 z-30">
                <li className="px-2.5 py-1.5 text-[11px] text-base-content/65 border-b border-base-200 mb-1 pointer-events-none">
                  {exportTargetCount === 0
                    ? 'Semua temuan sudah ditandai Aman.'
                    : flaggedCount > 0
                    ? `Menyertakan ${flaggedCount} temuan "Perlu Revisi"`
                    : `Menyertakan ${exportTargetCount} temuan potensial (selain yang Aman)`}
                </li>
                {isOriginalPdf && (
                  <li>
                    <button
                      type="button"
                      disabled={isExporting || exportTargetCount === 0}
                      onClick={() => {
                        closeDropdown();
                        onDownloadPdf();
                      }}
                      className="flex flex-col items-start gap-0.5 py-2"
                    >
                      <span className="font-semibold text-xs">Unduh PDF Ber-anotasi (.pdf)</span>
                      <span className="text-[11px] text-base-content/60">
                        Highlight &amp; catatan popup asli • 0% ubah teks/format
                      </span>
                    </button>
                  </li>
                )}
                <li>
                  <button
                    type="button"
                    disabled={isExporting || exportTargetCount === 0}
                    onClick={() => {
                      closeDropdown();
                      onDownloadDocx();
                    }}
                    className="flex flex-col items-start gap-0.5 py-2"
                  >
                    <span className="font-semibold text-xs">
                      {isOriginalDocx
                        ? 'Unduh Word Ber-komentar (.docx)'
                        : 'Unduh Laporan Review (.docx)'}
                    </span>
                    <span className="text-[11px] text-base-content/60">
                      {isOriginalDocx
                        ? 'Sematkan komentar Review asli Word • format 100% utuh'
                        : 'Ekspor daftar catatan temuan ke dokumen Word'}
                    </span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      closeDropdown();
                      onDownloadTxt();
                    }}
                    className="flex flex-col items-start gap-0.5 py-2"
                  >
                    <span className="font-medium text-xs">Unduh Daftar Review (.txt)</span>
                    <span className="text-[11px] text-base-content/60">
                      Ringkasan temuan per halaman/paragraf
                    </span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      closeDropdown();
                      onCopyText();
                    }}
                    className="text-xs py-2"
                  >
                    Salin Daftar Review ke Clipboard
                  </button>
                </li>
              </ul>
            </details>

            <button
              type="button"
              onClick={onReset}
              title="Tutup dan pindai dokumen baru"
              className="btn btn-ghost btn-xs sm:btn-sm"
            >
              Dokumen Baru
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-base-200">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSelectCategory('ALL')}
              className={`btn btn-xs ${activeCategory === 'ALL' ? 'btn-neutral' : 'btn-ghost'}`}
            >
              Semua ({pendingCounts.ALL})
            </button>

            {Object.entries(CATEGORY_META).map(([key, info]) => (
              <button
                key={key}
                type="button"
                onClick={() => onSelectCategory(key)}
                className={`btn btn-xs ${activeCategory === key ? 'btn-neutral' : 'btn-ghost'}`}
              >
                <span>{info.shortLabel}</span>
                <span className={`badge badge-xs ${info.badgeClass}`}>
                  {pendingCounts[key] ?? 0}
                </span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {hasVisualFile && (
              <div className="join">
                <button
                  type="button"
                  onClick={() => onChangeViewMode('visual')}
                  className={`btn btn-xs join-item ${
                    viewMode === 'visual' ? 'btn-neutral' : 'btn-ghost'
                  }`}
                >
                  Tampilan Asli
                </button>
                <button
                  type="button"
                  onClick={() => onChangeViewMode('text')}
                  className={`btn btn-xs join-item ${
                    viewMode === 'text' ? 'btn-neutral' : 'btn-ghost'
                  }`}
                >
                  Mode Teks
                </button>
              </div>
            )}

            <div className="hidden lg:flex items-center gap-1 text-xs text-base-content/55">
              <kbd className="kbd kbd-xs">Ctrl</kbd>+<kbd className="kbd kbd-xs">Z</kbd>
              <span>Undo</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default EditorToolbar;
