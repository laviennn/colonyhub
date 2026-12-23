/** An arrow to the month before or after. The control around it carries the name. */
export function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg className="cc-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      <path d={direction === 'left' ? 'm14.5 6-6 6 6 6' : 'm9.5 6 6 6-6 6'} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
