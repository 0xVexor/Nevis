import { build } from 'esbuild'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
await build({ absWorkingDir: root, stdin: { contents: "import * as api from './Engine/workspace'; window.Nevis = api", resolveDir: root }, bundle: true,
  format: 'esm', conditions: ['production'], jsx: 'automatic', banner: { js: 'window.nevisReady = (async () => {' }, footer: { js: '})();' }, target: 'safari16', minify: true,
  define: { 'import.meta.env':'{"MODE":"production"}', 'import.meta':'{}', 'import.meta.url':'window.location.href', 'import.meta.env.BASE_URL': "'./'", 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false', 'import.meta.env.PROD': 'true' },
  loader: { '.woff2':'file', '.woff':'file', '.ttf':'file', '.svg':'file', '.png':'file' },
  outfile: resolve(process.argv[2] || root + '/build', 'engine.js'), assetNames: 'assets/[name]-[hash]' })

// Excalidraw requests fonts relative to document.baseURI, as in the web build.
const { cp, mkdir, copyFile } = await import('node:fs/promises')
const fonts = resolve(process.argv[2] || root + '/build', 'excalidraw-assets/fonts')
await cp(resolve(root, '../../packages/editor/node_modules/@excalidraw/excalidraw/dist/prod/fonts'), fonts, { recursive: true })
await mkdir(resolve(fonts, 'Vazirmatn'), { recursive: true })
await copyFile(resolve(root, '../web/node_modules/@fontsource/vazirmatn/files/vazirmatn-arabic-400-normal.woff2'), resolve(fonts,'Vazirmatn/Vazirmatn-arabic-400.woff2'))
