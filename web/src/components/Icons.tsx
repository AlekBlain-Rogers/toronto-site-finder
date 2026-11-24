// Small inline icons; each carries an accessible label where it conveys information.
type P = { className?: string; label?: string };
const svg = (path: JSX.Element, { className = "h-4 w-4", label }: P) => (
  <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.8"
       role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    {label && <title>{label}</title>}
    {path}
  </svg>
);
export const WarnIcon = (p: P) => svg(<><path d="M10 3 2 17h16L10 3Z" strokeLinejoin="round" /><path d="M10 8v4M10 14.5v.5" strokeLinecap="round" /></>, p);
export const CraneIcon = (p: P) => svg(<><path d="M6 17V4l10 3H6M6 4 3 7M14 7v4" strokeLinejoin="round" /><path d="M4 17h5" /></>, p);
export const QuestionIcon = (p: P) => svg(<><circle cx="10" cy="10" r="7" /><path d="M8 8a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.6M10 14v.4" strokeLinecap="round" /></>, p);
export const InfoIcon = (p: P) => svg(<><circle cx="10" cy="10" r="7" /><path d="M10 9v5M10 6.5v.5" strokeLinecap="round" /></>, p);
export const CloseIcon = (p: P) => svg(<path d="M5 5l10 10M15 5 5 15" strokeLinecap="round" />, p);
export const SearchIcon = (p: P) => svg(<><circle cx="9" cy="9" r="6" /><path d="m14 14 4 4" strokeLinecap="round" /></>, p);
