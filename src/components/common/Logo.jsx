import fullBlack from '@/assets/brand/logo-black.png'
import markBlack from '@/assets/brand/mark-black.png'
import markWhite from '@/assets/brand/mark-white.png'
import { BRAND } from '@/data/db'

/**
 * Academy logo. Pick `on` by the surface behind it: "dark" shows the white artwork, "light" the black one.
 * `variant="mark"` is the monogram alone, for small spaces where the wording would be unreadable.
 * `variant="full"` includes the wording and is used on light surfaces only.
 */
export default function Logo({ on = 'light', variant = 'mark', className }) {
  const src = variant === 'full' ? fullBlack : on === 'dark' ? markWhite : markBlack
  return <img src={src} alt={`${BRAND.name} logo`} className={className} />
}
