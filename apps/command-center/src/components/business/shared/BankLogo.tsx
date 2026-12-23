import type { BankLogo as Logo } from './bank-logos';

/** Wide and square logos get about the same surface, so none looks more important. In em of the text around it. */
const widthOf = (ratio: number) => Math.min(Math.sqrt(11 * ratio), 9.5);

export function BankLogo({ logo, alt }: { logo: Logo; alt: string }) {
  const width = widthOf(logo.ratio);
  return (
    // An <img> keeps the file as the bank made it, and sharp in print.
    // eslint-disable-next-line @next/next/no-img-element
    <img className="cc-bank-logo" src={logo.src} alt={alt} style={{ width: `${width}em`, height: `${width / logo.ratio}em` }} />
  );
}
