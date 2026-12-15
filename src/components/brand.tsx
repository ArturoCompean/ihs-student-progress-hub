import Image from "next/image";
import markColor from "../../public/brand/mark-color.png";
import markWhite from "../../public/brand/mark-white.png";
import logoColor from "../../public/brand/logo-color.png";
import logoWhite from "../../public/brand/logo-white.png";

/** Picacho McGregor School symbol (official artwork). `onDark` uses the white version. */
export function BrandMark({ className = "", onDark = false }: { className?: string; onDark?: boolean }) {
  return <Image src={onDark ? markWhite : markColor} alt="" aria-hidden="true" className={`object-contain ${className}`} priority />;
}

/** Full Picacho McGregor School logo ("An Inspired school"). */
export function BrandLogo({ className = "", onDark = false }: { className?: string; onDark?: boolean }) {
  return <Image src={onDark ? logoWhite : logoColor} alt="Picacho McGregor School" className={`h-auto object-contain ${className}`} priority />;
}
