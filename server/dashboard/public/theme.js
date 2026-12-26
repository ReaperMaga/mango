// The chosen look, before the first paint (`shims/stores/workspace.ts` keeps it up to date).
(function () {
  var theme = 'system'
  try { theme = JSON.parse(localStorage.getItem('mango.dashboard') || '{}').theme || 'system' } catch (e) { /* nothing saved */ }
  if (theme === 'system') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme
})()
