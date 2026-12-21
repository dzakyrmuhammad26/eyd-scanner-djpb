import { useRef, useState } from 'react';

const MAX_FILE_SIZE_MB = 30;
const ALLOWED_EXTENSIONS = ['.docx', '.pdf'];

const SAMPLE_DJPB_TEXT =
  'Realisasi anggarn DIPA pada KPPN tahun ini sudah di analisa secara tehnik ,sehingga pencairan SP2D berjalan lancar.\n\nNamun masih ada beberapa catatan dimana dokumen pertanggungjawaban belum di tandatangani oleh PPK. silahkan periksa kembali sebelum di laporkan ke Kanwil.';

function UploadZone({ isLoading, onScanFile, onScanText, onCancelScan, onClientError }) {
  const [activeTab, setActiveTab] = useState('file');
  const [selectedFile, setSelectedFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [rawText, setRawText] = useState('');
  const [checkCapitalizedWords, setCheckCapitalizedWords] = useState(false);
  const [showForeignInfo, setShowForeignInfo] = useState(true);
  const fileInputRef = useRef(null);

  function validateAndSelectFile(file) {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

    if (!hasValidExt) {
      onClientError('Format file tidak didukung. Pilih file .docx atau .pdf digital.');
      return;
    }

    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      onClientError(`Ukuran file terlalu besar. Maksimal ${MAX_FILE_SIZE_MB} MB.`);
      return;
    }

    onClientError('');
    setSelectedFile(file);
  }

  function handleDrop(event) {
    event.preventDefault();
    setIsDragging(false);
    validateAndSelectFile(event.dataTransfer.files?.[0]);
  }

  function handleFileSubmit(event) {
    event.preventDefault();
    if (!selectedFile) {
      onClientError('Pilih file .docx atau .pdf terlebih dahulu.');
      return;
    }
    onScanFile(selectedFile, { checkCapitalizedWords, showForeignInfo });
  }

  function handleTextSubmit(event) {
    event.preventDefault();
    if (!rawText.trim()) {
      onClientError('Masukkan teks atau muat contoh paragraf terlebih dahulu.');
      return;
    }
    onScanText(rawText, { checkCapitalizedWords, showForeignInfo });
  }

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        if (activeTab === 'file') setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        if (activeTab === 'file') handleDrop(e);
      }}
      className={`card card-border bg-base-100 shadow-xs w-full max-w-2xl mx-auto overflow-hidden transition-colors ${
        isDragging ? 'ring-2 ring-primary' : ''
      }`}
    >
      <div className="card-body p-4 sm:p-6 gap-4 sm:gap-5 min-w-0">
        <div>
          <h1 className="card-title text-base sm:text-xl leading-snug">
            Review Dokumen Dinas (.docx / .pdf)
          </h1>
          <p className="text-xs sm:text-sm text-base-content/70 mt-1 leading-relaxed">
            Menandai potensi typo, kata tidak baku KBBI, dan tanda baca EYD V tanpa mengubah teks
            atau format dokumen asli.
          </p>
        </div>

        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-500/25 bg-red-500/10 px-3.5 py-3 text-xs sm:text-[13px] leading-relaxed text-red-900/90"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0 mt-0.5 text-red-600"
          >
            <path
              fillRule="evenodd"
              d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12zM12 8.25a.75.75 0 01.75.75v3.75a.75.75 0 01-1.5 0V9a.75.75 0 01.75-.75zm0 8.25a.75.75 0 100-1.5.75.75 0 000 1.5z"
              clipRule="evenodd"
            />
          </svg>
          <p className="min-w-0">
            <span className="font-semibold text-red-950">Pemrosesan 100% Lokal di Browser:</span>{' '}
            dokumen tidak dikirim ke server mana pun. Meskipun demikian, pengguna tetap{' '}
            <span className="font-semibold text-red-950">
              dilarang memproses dokumen berklasifikasi Rahasia atau Sangat Rahasia
            </span>{' '}
            pada aplikasi ini.
          </p>
        </div>

        <div role="tablist" className="tabs tabs-box w-full grid grid-cols-2 sm:w-fit sm:inline-grid">
          <button
            type="button"
            role="tab"
            className={`tab text-xs sm:text-sm px-2 sm:px-4 ${
              activeTab === 'file' ? 'tab-active font-medium' : ''
            }`}
            onClick={() => setActiveTab('file')}
          >
            <span className="sm:hidden">Unggah File</span>
            <span className="hidden sm:inline">Unggah File (.docx / .pdf)</span>
          </button>
          <button
            type="button"
            role="tab"
            className={`tab text-xs sm:text-sm px-2 sm:px-4 ${
              activeTab === 'text' ? 'tab-active font-medium' : ''
            }`}
            onClick={() => setActiveTab('text')}
          >
            Uji Teks Langsung
          </button>
        </div>

        {activeTab === 'file' ? (
          <form onSubmit={handleFileSubmit} autoComplete="off" className="space-y-4 min-w-0">
            <fieldset className="fieldset min-w-0 w-full">
              <legend className="fieldset-legend text-xs sm:text-sm">
                Pilih atau seret file dokumen
              </legend>
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.pdf"
                className="file-input file-input-sm sm:file-input-md w-full max-w-full min-w-0"
                onChange={(e) => validateAndSelectFile(e.target.files?.[0])}
              />
              <p className="text-xs text-base-content/60 whitespace-normal leading-relaxed mt-1">
                Maksimal {MAX_FILE_SIZE_MB} MB • Mendukung .docx dan .pdf berbasis teks digital
              </p>
            </fieldset>

            {selectedFile && (
              <div className="alert alert-soft text-xs">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{selectedFile.name}</div>
                  <div className="text-base-content/70">
                    {(selectedFile.size / 1024).toFixed(1)} KB •{' '}
                    {selectedFile.name.toLowerCase().endsWith('.docx')
                      ? 'Hasil review diekspor sebagai Komentar Word (.docx) tanpa mengubah teks asli'
                      : 'Hasil review diekspor sebagai PDF Ber-anotasi (.pdf) tanpa merusak layout'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  disabled={isLoading}
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  Hapus
                </button>
              </div>
            )}

            <fieldset className="fieldset min-w-0 w-full bg-base-200/50 border border-base-300 rounded-box px-3 sm:px-4 py-2.5 sm:py-3">
              <legend className="fieldset-legend text-xs">Opsi Pemeriksaan</legend>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-base-content/80 leading-snug">
                  Tandai kata asing (Inggris) yang belum dicetak miring (Info EYD V)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs shrink-0"
                  checked={showForeignInfo}
                  onChange={(e) => setShowForeignInfo(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-base-content/80 leading-snug">
                  Periksa juga kata berhuruf kapital (nama orang, jalan, atau instansi)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs shrink-0"
                  checked={checkCapitalizedWords}
                  onChange={(e) => setCheckCapitalizedWords(e.target.checked)}
                />
              </label>
            </fieldset>

            <div className="card-actions justify-end gap-2">
              {isLoading && onCancelScan && (
                <button
                  type="button"
                  onClick={onCancelScan}
                  className="btn btn-ghost btn-sm sm:btn-md"
                >
                  Batalkan
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary btn-sm sm:btn-md w-full sm:w-auto"
                disabled={isLoading || !selectedFile}
              >
                {isLoading && <span className="loading loading-spinner loading-xs" />}
                {isLoading ? 'Memindai...' : 'Mulai Review Dokumen'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleTextSubmit} autoComplete="off" className="space-y-4 min-w-0">
            <fieldset className="fieldset min-w-0 w-full">
              <div className="flex items-center justify-between gap-2">
                <legend className="fieldset-legend text-xs sm:text-sm">
                  Tempel teks surat / nota dinas
                </legend>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs shrink-0"
                  onClick={() => {
                    onClientError('');
                    setRawText(SAMPLE_DJPB_TEXT);
                  }}
                >
                  Muat Contoh Teks
                </button>
              </div>
              <textarea
                id="raw-eyd-text"
                rows={6}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="textarea w-full text-xs sm:text-sm leading-relaxed"
                placeholder="Tempel teks dokumen di sini..."
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
            </fieldset>

            <fieldset className="fieldset min-w-0 w-full bg-base-200/50 border border-base-300 rounded-box px-3 sm:px-4 py-2.5 sm:py-3">
              <legend className="fieldset-legend text-xs">Opsi Pemeriksaan</legend>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-base-content/80 leading-snug">
                  Tandai kata asing (Inggris) yang belum dicetak miring (Info EYD V)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs shrink-0"
                  checked={showForeignInfo}
                  onChange={(e) => setShowForeignInfo(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-base-content/80 leading-snug">
                  Periksa juga kata berhuruf kapital (nama orang, jalan, atau instansi)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs shrink-0"
                  checked={checkCapitalizedWords}
                  onChange={(e) => setCheckCapitalizedWords(e.target.checked)}
                />
              </label>
            </fieldset>

            <div className="card-actions justify-end gap-2">
              {isLoading && onCancelScan && (
                <button
                  type="button"
                  onClick={onCancelScan}
                  className="btn btn-ghost btn-sm sm:btn-md"
                >
                  Batalkan
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary btn-sm sm:btn-md w-full sm:w-auto"
                disabled={isLoading || !rawText.trim()}
              >
                {isLoading && <span className="loading loading-spinner loading-xs" />}
                {isLoading ? 'Memindai...' : 'Pindai Teks'}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

export default UploadZone;
