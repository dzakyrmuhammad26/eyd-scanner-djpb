function Footer() {
  return (
    <footer className="footer sm:footer-horizontal footer-center bg-base-200 text-base-content p-4 border-t border-base-300">
      <aside>
        <p className="text-xs text-base-content/75">
          Copyright © {new Date().getFullYear()} EjaanCek DJPb — Pemrosesan 100% Lokal di Browser •
          Dilarang untuk Dokumen Rahasia / Sangat Rahasia
        </p>
      </aside>
    </footer>
  );
}

export default Footer;
