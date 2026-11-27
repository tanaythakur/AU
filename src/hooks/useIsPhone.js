import { useSyncExternalStore } from 'react'

// Matches Tailwind's `sm` breakpoint: below 640px counts as a phone.
const query = typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)') : null
const subscribe = (onChange) => {
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

export const useIsPhone = () => useSyncExternalStore(subscribe, () => !!query?.matches)
