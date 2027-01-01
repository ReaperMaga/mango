// Run with node mockups/orchestrator/build.mjs. The result also works directly from disk.
import { build, normalizePath } from 'vite'
import { createServer } from 'node:http'
import vue from '@vitejs/plugin-vue'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'

const root = import.meta.dirname
const app = normalizePath(resolve(root, '../../app'))
const output = resolve(root, 'dist')
// The Mango controls normally get these imports from Nuxt.
const controls = {
  UiButton: 'computed', UiSegmented: 'useId', UiRadio: 'useAttrs, computed',
  UiInput: 'useAttrs, computed, ref, onMounted, watch',
  UiTextarea: 'useAttrs, computed, ref, onMounted, watch',
  UiSearch: 'ref, computed', RipenessDot: 'computed, useId',
  AgentIcon: 'computed', UiDialog: 'ref, useId, watch, nextTick, onMounted, onBeforeUnmount',
  useOverlay: 'reactive, computed, watch, onScopeDispose',
}

const result = await build({
  configFile: false, root, publicDir: false,
  resolve: { alias: { '~': app } },
  plugins: [{
    name: 'prototype-controls', enforce: 'pre',
    transform(code, id) {
      if (!id.startsWith(app + '/')) return
      const name = basename(id).split('.')[0]
      if (!controls[name] || id.includes('?')) return
      let extra = "import { " + controls[name] + " } from 'vue'\n"
      if (code.includes('useI18n()')) extra += "import { useI18n } from " + JSON.stringify(normalizePath(resolve(root, 'labels.js'))) + "\n"
      return name === 'useOverlay' ? extra + code : code.replace(/<script setup[^>]*>/, '$&\n' + extra)
    }
  }, vue()],
  build: {
    write: false, assetsInlineLimit: Infinity, cssCodeSplit: false,
    modulePreload: false, target: 'es2022',
    rolldownOptions: { input: resolve(root, 'main.js') }
  }
})
const assets = result.output
const css = assets.find(asset => asset.fileName.endsWith('.css')).source
const js = assets.find(asset => asset.isEntry).code
const shell = await readFile(resolve(root, 'index.html'), 'utf8')
const html = shell.replace('</head>', () => '<style>' + css + '</style></head>')
  .replace(/<script .*?<\/script>/, () => '<script type="module">' + js.replaceAll('</script', '<\\/script') + '</script>')
await mkdir(output, { recursive: true })
await writeFile(resolve(output, 'index.html'), html)
console.log('Standalone preview at ' + resolve(output, 'index.html'))

if (process.argv.includes('--serve')) {
  const port = 4186
  createServer((req, res) => {
    const path = req.url.split('?')[0]
    if (!['/', '/index.html', '/mango-orchestrator.html'].includes(path)) return res.writeHead(404).end()
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    if (path === '/mango-orchestrator.html') {
      res.setHeader('Content-Disposition', 'attachment; filename="mango-orchestrator.html"')
    }
    res.end(html)
  }).listen(port, '127.0.0.1', () => console.log('Mockups at http://127.0.0.1:' + port))
}
