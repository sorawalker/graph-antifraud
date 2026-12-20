/* global matchMedia, localStorage, document */
// Apply the saved palette before the stylesheet and React load.
{
  let theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  try {
    const saved = localStorage.getItem('zveno.theme')
    if (saved === 'dark' || saved === 'light') theme = saved
  } catch {
    // Storage can be blocked in private browsing.
  }
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}
