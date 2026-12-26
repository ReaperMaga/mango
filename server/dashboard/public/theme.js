// The chosen look, before the first paint (`shims/stores/workspace.ts` keeps it up to date).
(function () {
  var theme = 'system'
  try { theme = JSON.parse(localStorage.getItem('mango.dashboard') || '{}').theme || 'system' } catch (e) { /* nothing saved */ }
  if (theme === 'system') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme
})()

// The program itself did not arrive (the connection broke while the page opened): say so and try again, not an empty page
// for good. It stands alone, as nothing of the program is there: the three languages' words are here.
var asked = false
window.addEventListener('error', function (e) {
  if (asked || !e.target || e.target.tagName !== 'SCRIPT') return
  asked = true
  setTimeout(function () { location.reload() }, 3000)
  var say = function () {
    var root = document.getElementById('__nuxt')
    if (!root || root.childElementCount) return
    var words = { de: 'Mango Server ist nicht erreichbar. Neue Versuche laufen von selbst.', ru: 'Mango Server недоступен. Повторные попытки идут сами.' }
    var p = document.createElement('p')
    p.setAttribute('role', 'status')
    p.style.cssText = 'margin: 0; padding: 40vh 24px 0; text-align: center; color: var(--fg-muted)'
    p.textContent = words[(navigator.language || '').slice(0, 2)] || 'Can\u2019t reach Mango Server. Trying again by itself.'
    root.appendChild(p)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', say)
  else say()
}, true)
