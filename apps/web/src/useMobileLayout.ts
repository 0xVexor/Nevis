import { useEffect, useState } from 'react'

/** Breakpoint matching phones and tablets (up to 1024px) for the unified iOS-style mobile/tablet experience. */
export const MOBILE_TABLET_MEDIA = '(max-width: 1024px)'

export function isMobileViewport(): boolean {
  return typeof matchMedia === 'function' && matchMedia(MOBILE_TABLET_MEDIA).matches
}

export function useMobileLayout(): boolean {
  const [mobile, setMobile] = useState(isMobileViewport)
  useEffect(() => {
    const query = matchMedia(MOBILE_TABLET_MEDIA)
    const change = () => setMobile(query.matches)
    change()
    query.addEventListener('change', change)
    window.addEventListener('resize', change)
    return () => {
      query.removeEventListener('change', change)
      window.removeEventListener('resize', change)
    }
  }, [])
  return mobile
}
