/**
 * The Keyfall mark: one falling tile meeting a key at the strike line. Small sizes use the
 * pixel-grid variant so edges stay crisp. Decorative unless given a label.
 */
export function Logo({ size = 24, label, className }: { size?: number; label?: string; className?: string }) {
  const src = size <= 32 ? 'brand/logo-small.svg' : 'brand/logo.svg'
  return <img src={src} width={size} height={size} alt={label ?? ''} aria-hidden={label ? undefined : true} className={className} draggable={false} />
}
