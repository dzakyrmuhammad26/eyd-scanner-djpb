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
    <section className="card card-border bg-base-100 shadow-xs max-w-2xl mx-auto mt-4">
      <div className="card-body gap-5">
        <div>
          <h1 className="card-title text-xl">Review &amp; Tandai Dokumen Dinas (DOCX / PDF)</h1>
          <p className="text-sm text-base-content/70 mt-1">
            Aplikasi hanya menandai kata yang berpotensi salah ketik, tidak baku, atau kurang tepat
            secara EYD. Anda menentukan sendiri mana kata yang aman atau perlu direvisi, lalu unduh
            dalam bentuk komentar Word atau highlight PDF tanpa mengubah format asli.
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
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-box p-8 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-primary bg-primary/5'
                  : 'border-base-300 hover:border-base-content/40 bg-base-200/40'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.pdf"
                className="hidden"
                onChange={(e) => validateAndSelectFile(e.target.files?.[0])}
              />
              <p className="font-semibold text-sm sm:text-base">
                {selectedFile
                  ? selectedFile.name
                  : 'Seret file .docx atau .pdf ke sini, atau klik untuk memilih'}
              </p>
              <p className="text-xs text-base-content/60 mt-1">
                {selectedFile
                  ? `${(selectedFile.size / 1024).toFixed(1)} KB • ${
                      selectedFile.name.toLowerCase().endsWith('.docx')
                        ? 'Hasil review dapat diunduh sebagai komentar Word (.docx) tanpa mengubah teks asli'
                        : 'Hasil review dapat diunduh sebagai PDF ber-anotasi (highlight + catatan) tanpa merusak layout'
                    }`
                  : `Maksimal ${MAX_FILE_SIZE_MB} MB • Mendukung DOCX dan PDF berbasis teks digital`}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center justify-between gap-3 py-0.5 cursor-pointer">
                <span className="text-xs text-base-content/75">
                  Tandai kata asing (Inggris) yang belum dicetak miring (Info EYD V)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs"
                  checked={showForeignInfo}
                  onChange={(e) => setShowForeignInfo(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-0.5 cursor-pointer">
                <span className="text-xs text-base-content/75">
                  Periksa juga kata berhuruf kapital (nama orang, jalan, atau instansi)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs"
                  checked={checkCapitalizedWords}
                  onChange={(e) => setCheckCapitalizedWords(e.target.checked)}
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              {selectedFile && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={isLoading}
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  Ganti File
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary btn-sm sm:btn-md"
                disabled={isLoading || !selectedFile}
              >
                {isLoading && <span className="loading loading-spinner loading-xs" />}
                {isLoading ? 'Memindai...' : 'Mulai Pindai Dokumen'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleTextSubmit} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="raw-eyd-text" className="text-sm font-medium">
                Tempel teks surat / nota dinas:
              </label>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => {
                  onClientError('');
                  setRawText(SAMPLE_DJPB_TEXT);
                }}
              >
                Muat Contoh Surat Dinas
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

            <div className="space-y-1.5">
              <label className="flex items-center justify-between gap-3 py-0.5 cursor-pointer">
                <span className="text-xs text-base-content/75">
                  Tandai kata asing (Inggris) yang belum dicetak miring (Info EYD V)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs"
                  checked={showForeignInfo}
                  onChange={(e) => setShowForeignInfo(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-0.5 cursor-pointer">
                <span className="text-xs text-base-content/75">
                  Periksa juga kata berhuruf kapital (nama orang, jalan, atau instansi)
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs"
                  checked={checkCapitalizedWords}
                  onChange={(e) => setCheckCapitalizedWords(e.target.checked)}
                />
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="btn btn-primary btn-sm sm:btn-md"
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
