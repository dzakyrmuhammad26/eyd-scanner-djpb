import { useRef, useState } from 'react';

const MAX_FILE_SIZE_MB = 30;
const ALLOWED_EXTENSIONS = ['.docx', '.pdf'];

const SAMPLE_DJPB_TEXT =
  'Realisasi anggarn DIPA pada KPPN tahun ini sudah di analisa secara tehnik ,sehingga pencairan SP2D berjalan lancar.\n\nNamun masih ada beberapa catatan dimana dokumen pertanggungjawaban belum di tandatangani oleh PPK. silahkan periksa kembali sebelum di laporkan ke Kanwil.';

function UploadZone({ isLoading, onScanFile, onScanText, onClientError }) {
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
      className={`card card-border bg-base-100 shadow-xs max-w-2xl mx-auto transition-colors ${
        isDragging ? 'ring-2 ring-primary' : ''
      }`}
    >
      <div className="card-body gap-5">
        <div>
          <h1 className="card-title text-xl">Review Dokumen Dinas (.docx / .pdf)</h1>
          <p className="text-sm text-base-content/70 mt-1">
            Menandai potensi typo, kata tidak baku KBBI, dan tanda baca EYD V tanpa mengubah teks
            atau format dokumen asli.
          </p>
        </div>

        <div role="tablist" className="tabs tabs-box w-fit">
          <button
            type="button"
            role="tab"
            className={`tab ${activeTab === 'file' ? 'tab-active' : ''}`}
            onClick={() => setActiveTab('file')}
          >
            Unggah File (.docx / .pdf)
          </button>
          <button
            type="button"
            role="tab"
            className={`tab ${activeTab === 'text' ? 'tab-active' : ''}`}
            onClick={() => setActiveTab('text')}
          >
            Uji Teks Langsung
          </button>
        </div>

        {activeTab === 'file' ? (
          <form onSubmit={handleFileSubmit} className="space-y-4">
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Pilih atau seret file dokumen</legend>
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.pdf"
                className="file-input w-full"
                onChange={(e) => validateAndSelectFile(e.target.files?.[0])}
              />
              <p className="label">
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

            <fieldset className="fieldset bg-base-200/50 border border-base-300 rounded-box px-4 py-3">
              <legend className="fieldset-legend">Opsi Pemeriksaan</legend>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-base-content/80">
                  Tandai kata asing (Inggris) yang belum dicetak miring (Info EYD V)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs"
                  checked={showForeignInfo}
                  onChange={(e) => setShowForeignInfo(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-base-content/80">
                  Periksa juga kata berhuruf kapital (nama orang, jalan, atau instansi)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs"
                  checked={checkCapitalizedWords}
                  onChange={(e) => setCheckCapitalizedWords(e.target.checked)}
                />
              </label>
            </fieldset>

            <div className="card-actions justify-end">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isLoading || !selectedFile}
              >
                {isLoading && <span className="loading loading-spinner loading-xs" />}
                {isLoading ? 'Memindai...' : 'Mulai Review Dokumen'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleTextSubmit} className="space-y-4">
            <fieldset className="fieldset">
              <div className="flex items-center justify-between gap-2">
                <legend className="fieldset-legend">Tempel teks surat / nota dinas</legend>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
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
                className="textarea w-full leading-relaxed"
                placeholder="Tempel teks dokumen di sini..."
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
            </fieldset>

            <fieldset className="fieldset bg-base-200/50 border border-base-300 rounded-box px-4 py-3">
              <legend className="fieldset-legend">Opsi Pemeriksaan</legend>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-base-content/80">
                  Tandai kata asing (Inggris) yang belum dicetak miring (Info EYD V)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs"
                  checked={showForeignInfo}
                  onChange={(e) => setShowForeignInfo(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-base-content/80">
                  Periksa juga kata berhuruf kapital (nama orang, jalan, atau instansi)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs"
                  checked={checkCapitalizedWords}
                  onChange={(e) => setCheckCapitalizedWords(e.target.checked)}
                />
              </label>
            </fieldset>

            <div className="card-actions justify-end">
              <button
                type="submit"
                className="btn btn-primary"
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
