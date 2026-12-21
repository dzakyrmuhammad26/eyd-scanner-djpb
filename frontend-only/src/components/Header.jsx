function Header({ onResetHome }) {
  return (
    <header className="navbar bg-base-100 shadow-sm px-4 lg:px-8">
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          onResetHome?.();
        }}
        className="btn btn-ghost text-lg sm:text-xl font-bold px-2 sm:px-4"
      >
        EjaanCek DJPb
      </a>
    </header>
  );
}

export default Header;
