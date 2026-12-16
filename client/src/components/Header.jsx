function Header({ serverOnline, dictionaryInfo, onRefreshHealth }) {
  return (
    <header className="navbar bg-base-100 border-b border-base-300 px-4 lg:px-8">
      <div className="navbar-start gap-3">
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="text-base sm:text-lg font-bold tracking-tight">
              Pemindai Typo &amp; EYD Dokumen
            </span>
            <span className="badge badge-soft badge-neutral badge-sm font-semibold">DJPb</span>
          </div>
          <span className="text-xs text-base-content/60 hidden sm:inline">
            Mode Review In-Memory • Klik kata bergaris bawah untuk meninjau &amp; memberi catatan
          </span>
        </div>
      </div>

      <div className="navbar-end gap-2">
        {dictionaryInfo && (
          <span className="hidden md:inline-flex badge badge-ghost badge-sm">
            {dictionaryInfo.dictionaryWordCount.toLocaleString('id-ID')} kata KBBI +{' '}
            {dictionaryInfo.djpbWhitelistCount} istilah
          </span>
        )}

        <button
          type="button"
          onClick={onRefreshHealth}
          title="Klik untuk cek ulang koneksi server backend"
          className="btn btn-ghost btn-xs gap-2"
        >
          <span
            className={`status ${
              serverOnline === true
                ? 'status-success'
                : serverOnline === false
                ? 'status-error'
                : 'status-neutral'
            }`}
          />
          <span className="text-xs">
            {serverOnline === true
              ? 'API Aktif'
              : serverOnline === false
              ? 'API Offline'
              : 'Mengecek...'}
          </span>
        </button>
      </div>
    </header>
  );
}

export default Header;
