import { useEffect, useState } from 'react';
import { Logo } from './Logo.tsx';

interface HeaderProps {
  onOpenActionModal: () => void;
}

export function Header({ onOpenActionModal }: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  function handleMobileAction() {
    setMobileMenuOpen(false);
    onOpenActionModal();
  }

  return (
    <header className="sticky top-0 z-30 bg-white">
      {/* Desktop header — unchanged */}
      <div className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-10 hidden md:flex min-h-[76px] flex-wrap items-center gap-x-8 gap-y-3 py-3 lg:flex-nowrap lg:py-0">
        <div className="flex flex-wrap items-center gap-8 md:gap-10 lg:flex-nowrap">
          <a
            href="#top"
            className="flex shrink-0 items-center gap-2.5 text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black sm:gap-3"
          >
            <Logo size={32} className="shrink-0" />
            <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.02em] sm:text-[17px]">
              Mendspec
            </span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="flex flex-wrap items-center gap-6 text-sm font-medium text-[#52525B] md:gap-7 lg:flex-nowrap"
          >
            <a
              href="#how-it-works"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
            >
              How It Works
            </a>
            <a
              href="https://github.com/mendspec/mendspec"
              target="_blank"
              rel="noopener noreferrer"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
            >
              GitHub
            </a>
            <a
              href="#license"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
            >
              MIT Open Source
            </a>
          </nav>
        </div>

        <button
          type="button"
          onClick={onOpenActionModal}
          className="ml-auto inline-flex min-h-[38px] shrink-0 items-center justify-center whitespace-nowrap rounded-[2px] bg-black px-3.5 py-2 text-[12px] font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black sm:min-h-[40px] sm:px-4 sm:text-[13px]"
        >
          Copy GitHub Action YAML
        </button>
      </div>

      {/* Mobile-only header with monochrome hamburger menu */}
      <div className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 relative flex md:hidden min-h-[68px] items-center justify-between py-3">
        <a
          href="#top"
          onClick={() => setMobileMenuOpen(false)}
          className="flex shrink-0 items-center gap-2.5 text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
        >
          <Logo size={32} className="shrink-0" />
          <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.02em] sm:text-[17px]">
            Mendspec
          </span>
        </a>

        <button
          type="button"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-navigation-menu"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="inline-flex h-10 w-10 shrink-0 flex-col items-center justify-center gap-[5px] border border-[#000000] bg-[#FFFFFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          <span aria-hidden="true" className="block h-[1.5px] w-4 bg-[#000000]" />
          <span aria-hidden="true" className="block h-[1.5px] w-4 bg-[#000000]" />
          <span aria-hidden="true" className="block h-[1.5px] w-4 bg-[#000000]" />
        </button>

        {mobileMenuOpen && (
          <nav
            id="mobile-navigation-menu"
            aria-label="Mobile navigation"
            className="absolute left-5 right-5 top-full z-40 border border-[#E4E4E7] bg-[#FFFFFF] sm:left-8 sm:right-8"
          >
            <div className="flex flex-col divide-y divide-[#E4E4E7]">
              <a
                href="#how-it-works"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-3 text-sm font-medium text-[#52525B] transition-colors hover:bg-[#FAFAFA] hover:text-black focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-black"
              >
                How It Works
              </a>
              <a
                href="https://github.com/mendspec/mendspec"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-3 text-sm font-medium text-[#52525B] transition-colors hover:bg-[#FAFAFA] hover:text-black focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-black"
              >
                GitHub
              </a>
              <a
                href="#license"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-3 text-sm font-medium text-[#52525B] transition-colors hover:bg-[#FAFAFA] hover:text-black focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-black"
              >
                MIT Open Source
              </a>
              <div className="p-3">
                <button
                  type="button"
                  onClick={handleMobileAction}
                  className="inline-flex min-h-[40px] w-full items-center justify-center whitespace-nowrap rounded-[2px] bg-black px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  Copy GitHub Action YAML
                </button>
              </div>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
