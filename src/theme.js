import { useEffect } from 'react'

// Clients on the website platform can have their own brand in the client area
// (lib/blueprints.js, theme). This switches it on for the page and loads the
// brand's fonts once.
const FONTS = {
  rctpride: 'https://fonts.googleapis.com/css2?family=Archivo+Black&family=Montserrat:wght@500;600;700;800&display=swap',
}

export function useTheme(theme) {
  const key = theme?.key || null
  useEffect(() => {
    if (!key) return
    if (FONTS[key] && !document.querySelector(`link[data-theme-font="${key}"]`)) {
      const l = document.createElement('link')
      l.rel = 'stylesheet'; l.href = FONTS[key]; l.dataset.themeFont = key
      document.head.appendChild(l)
    }
    document.documentElement.dataset.theme = key
    return () => { delete document.documentElement.dataset.theme }
  }, [key])
}

export const themeImg = (theme, path) => (theme?.site && path ? `${theme.site}${path}` : '')
