interface LogoProps {
  size?: number;
  className?: string;
}

/**
 * Reusable Mendspec open monochrome Mended Seam brand mark.
 */
export function Logo({ size = 28, className = '' }: LogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Mendspec"
      className={className}
    >
      <rect x="3" y="13" width="9.5" height="6" rx="1.2" fill="#000000" />
      <rect x="19.5" y="13" width="9.5" height="6" rx="1.2" fill="#000000" />
      <path d="M11 20.5L17.8 11.5H21L14.2 20.5H11Z" fill="#000000" />
    </svg>
  );
}
