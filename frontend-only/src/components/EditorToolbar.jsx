import { useRef } from 'react';
import { CATEGORY_META } from '../utils/reviewHelpers';

function DownloadMenu({
  label,
  dropdownClass = 'dropdown-end',
  btnClass = 'btn-xs sm:btn-sm',
  isExporting,
  exportTargetCount,
  flaggedCount,
  isOriginalPdf,
  isOriginalDocx,
  onDownloadPdf,
  onDownloadDocx,
  onDownloadTxt,
  onCopyText,
}) {
  const dropdownRef = useRef(null);

  function closeDropdown() {
    if (dropdownRef.current) {
      dropdownRef.current.open = false;
    }
  }

  return (
    <details ref={dropdownRef} className={`dropdown ${dropdownClass}`}>
      <summary className={`btn btn-primary ${btnClass}`}>
        {isExporting && <span className="loading loading-spinner loading-xs" />}
        {label}
      </summary>
      <ul className="dropdown-content menu bg-base-100 rounded-box border border-base-300 shadow-lg w-72 max-w-[calc(100vw-1.5rem)] p-1.5 my-1 z-30">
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
  );
}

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
  const { meta } = report;
  const activePendingTotal =
    activeCategory === 'ALL' ? pendingCounts.ALL : pendingCounts[activeCategory] ?? 0;

  const downloadProps = {
    isExporting,
    exportTargetCount,
    flaggedCount,
    isOriginalPdf,
    isOriginalDocx,
    onDownloadPdf,
    onDownloadDocx,
    onDownloadTxt,
    onCopyText,
  };

  return (
    <>
      <div className="sticky top-0 z-20 bg-base-100/95 backdrop-blur border-b border-base-300">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 py-2 sm:py-2.5 flex flex-col gap-2 sm:gap-2.5">
          {/* Baris 1: Info Dokumen + Aksi Desktop (atau Switch Mode & Reset di Mobile) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
              <h2
                className="font-semibold text-xs sm:text-sm truncate"
                title={meta.fileName}
              >
                {meta.fileName}
              </h2>
              <span className="badge badge-soft badge-xs uppercase shrink-0">{meta.fileType}</span>
              <span className="text-[11px] text-base-content/60 shrink-0 sm:hidden">
                • {pendingCounts.ALL}
              </span>
              <span className="text-xs text-base-content/60 hidden md:inline truncate">
                • {pendingCounts.ALL} belum ditinjau
                {flaggedCount > 0 ? `, ${flaggedCount} perlu revisi` : ''}
                {safeCount > 0 ? `, ${safeCount} aman` : ''}
              </span>
            </div>

            {/* Kontrol Ringkas Mobile */}
            <div className="flex items-center gap-1.5 shrink-0 sm:hidden">
              {hasVisualFile && (
                <div className="join">
                  <button
                    type="button"
                    onClick={() => onChangeViewMode('visual')}
                    className={`btn btn-xs join-item ${
                      viewMode === 'visual' ? 'btn-neutral' : 'btn-ghost'
                    }`}
                  >
                    Asli
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeViewMode('text')}
                    className={`btn btn-xs join-item ${
                      viewMode === 'text' ? 'btn-neutral' : 'btn-ghost'
                    }`}
                  >
                    Teks
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={onReset}
                title="Tutup dokumen dan bersihkan seluruh data dari memori browser"
                className="btn btn-ghost btn-xs"
              >
                Bersihkan
              </button>
            </div>

            {/* Kontrol Lengkap Desktop */}
            <div className="hidden sm:flex flex-wrap items-center gap-2 shrink-0">
              <div className="join">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  title="Urungkan aksi terakhir (Ctrl+Z)"
                  className="btn btn-sm join-item"
                >
                  ↶ Undo
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  title="Ulangi aksi (Ctrl+Y)"
                  className="btn btn-sm join-item"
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
                  className="btn btn-sm join-item"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={() => onJumpIssue(1)}
                  disabled={activePendingTotal === 0}
                  title="Lompat ke temuan berikutnya"
                  className="btn btn-sm join-item"
                >
                  Temuan Berikutnya →
                </button>
              </div>

              <DownloadMenu
                {...downloadProps}
                label="Unduh Hasil Review ▾"
                dropdownClass="dropdown-end"
                btnClass="btn-sm"
              />

              <button
                type="button"
                onClick={onReset}
                title="Tutup dokumen dan bersihkan seluruh data dari memori browser"
                className="btn btn-ghost btn-sm"
              >
                Bersihkan Sesi
              </button>
            </div>
          </div>

          {/* Baris 2: Filter Kategori (1 baris geser di mobile, wrap rapi di desktop) */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-base-200">
            <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => onSelectCategory('ALL')}
                className={`btn btn-xs shrink-0 ${
                  activeCategory === 'ALL' ? 'btn-neutral' : 'btn-ghost'
                }`}
              >
                Semua ({pendingCounts.ALL})
              </button>

              {Object.entries(CATEGORY_META).map(([key, info]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectCategory(key)}
                  className={`btn btn-xs shrink-0 ${
                    activeCategory === key ? 'btn-neutral' : 'btn-ghost'
                  }`}
                >
                  <span>{info.shortLabel}</span>
                  <span className={`badge badge-xs ${info.badgeClass}`}>
                    {pendingCounts[key] ?? 0}
                  </span>
                </button>
              ))}
            </div>

            <div className="hidden sm:flex items-center gap-2 shrink-0">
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

      {/* Mobile Fixed Bottom Action Bar */}
      <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-base-100/95 backdrop-blur border-t border-base-300 px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-2 shadow-lg">
        <div className="join shrink-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Urungkan (Undo)"
            className="btn btn-sm join-item px-2.5"
          >
            ↶
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Ulangi (Redo)"
            className="btn btn-sm join-item px-2.5"
          >
            ↷
          </button>
        </div>

        <div className="join flex-1 justify-center">
          <button
            type="button"
            onClick={() => onJumpIssue(-1)}
            disabled={activePendingTotal === 0}
            aria-label="Temuan sebelumnya"
            className="btn btn-sm join-item px-2.5"
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => onJumpIssue(1)}
            disabled={activePendingTotal === 0}
            className="btn btn-sm join-item flex-1 max-w-44"
          >
            Berikutnya →
          </button>
        </div>

        <div className="shrink-0">
          <DownloadMenu
            {...downloadProps}
            label="Unduh ▾"
            dropdownClass="dropdown-top dropdown-end"
            btnClass="btn-sm"
          />
        </div>
      </div>
    </>
  );
}

export default EditorToolbar;
