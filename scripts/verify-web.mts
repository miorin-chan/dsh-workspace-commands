/** Run from the workspace checkout with a built plugin. Never touch the user's profile. */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { runDisposableWebProfile } from '../../../tools/dsh-web-drive/lib/harness.mts'
import { bySel, byText, dismissWelcomeNotice, type ScreenshotClip } from '../../../tools/dsh-web-drive/lib/page.mts'
import { openPackage, packageDetail, returnToConversation } from '../../../packages/dsh-plugin-shots/dist/index.js'
import { nativeSetBundleEnabled } from '../../../tools/atlas-leaf-pilot/standalone-env.mts'

const plugin = fileURLToPath(new URL('../', import.meta.url))
const locale = process.argv.includes('--en') ? 'en' : 'zh'
const theme = process.argv.includes('--dark') ? 'dark' : 'light'
const snapshot = process.argv.includes('--shots')
const en = locale === 'en'
const name = '@miorin/dsh-workspace-commands'
await runDisposableWebProfile({
  prefix: 'dsh-command-test-', workspaceName: 'studio', plugins: [plugin], theme, locale,
  async setup({ workspace }) {
    await mkdir(join(workspace, 'web'))
    await writeFile(join(workspace, 'package.json'), JSON.stringify({ scripts: {
      build: 'node -e "console.log(123456789)"', test: 'node -e "console.error(56789); process.exit(2)"',
      watch: 'node -e "setTimeout(()=>{},40000)"', lint: 'echo lint',
    } }))
    await writeFile(join(workspace, 'web/Makefile'), 'build:\n\t@echo web\npreview:\n\t@echo preview\n')
  },
}, async ({ page }) => {
  const visible = (selector: string) => `Boolean(${bySel(selector)})`
  async function click(selector: string) {
    await page.waitFor(visible(selector), 6000)
    await page.click(bySel(selector))
  }
  const menu = '.dsh-wc-menu'
  async function checkHome() {
    await page.waitFor(visible('.dsh-wc-toggle'))
    assert.ok(await page.eval(`(() => {
      const button = document.querySelector('.dsh-wc-toggle')
      const rect = button.getBoundingClientRect()
      const header = document.querySelector('header:has([data-conversation-header-corner])').getBoundingClientRect()
      const sidebar = document.querySelector('[data-sidebar-right-expand]')?.getBoundingClientRect()
      return document.querySelectorAll('.dsh-wc-toggle').length === 1 && !button.closest('[data-composer-seat]') &&
        rect.top >= header.top && rect.bottom <= header.bottom && header.right - rect.right <= 52 &&
        (!sidebar || (rect.right <= sidebar.left && Math.abs(rect.top - sidebar.top) <= 2)) &&
        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === button
    })()`), 'One clickable home trigger beside the sidebar control, outside the composer')
  }
  try {
    await dismissWelcomeNotice(page)
    await checkHome()
    if (!process.argv.includes('--blank')) {
      await page.typeInto('[data-composer-input]', 'Studio')
      await page.key('Enter')
      await page.waitFor(`document.querySelector('header .dsh-wc-trigger') && document.body.innerText.includes('15 tok')`, 10000)
      assert.equal(await page.eval(`document.querySelectorAll('.dsh-wc-toggle').length`), 1)
    }
    await page.typeInto('[data-composer-input]', 'Existing draft')
    await click('.dsh-wc-trigger')
    await page.waitFor(visible('.dwc-launch'), 8000)
    assert.ok(await page.eval(`!document.querySelector('${menu}').innerText.includes('preview')`))
    await click('.dsh-wc-toggle')
    await page.waitFor(`!${visible(menu)}`)
    await click('.dsh-wc-toggle')
    await page.waitFor(visible('.dwc-launch'))
    if (process.argv.includes('--narrow')) {
      await page.session.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, mobile: false, deviceScaleFactor: 1 })
      await page.waitFor(`document.querySelector('${menu}')?.getBoundingClientRect().right <= innerWidth`)
      if (process.argv.includes('--blank')) await checkHome()
      assert.ok(await page.eval(`[...document.querySelectorAll('.dwc-view,.dwc-scroll')].every(el=>el.scrollWidth<=el.clientWidth)`))
      await page.session.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 860, mobile: false, deviceScaleFactor: 1 })
      await page.waitFor(`document.querySelector('${menu}')?.getBoundingClientRect().width === 396`)
    }
    await page.hover(bySel('.dwc-row'))
    await click('.dwc-row .dwc-icon:last-child')
    await page.waitFor(visible('.dwc-pinned'))
    await page.hover(bySel('.dwc-search'))
    if (snapshot) {
      const dir = join(plugin, 'docs/assets/screenshots')
      await mkdir(dir, { recursive: true })
      const clip = await page.eval(`(() => { const {x,y,width,height}=document.querySelector('${menu}').getBoundingClientRect(); return {x:x-1,y:y-1,width:width+2,height:height+2} })()`) as ScreenshotClip
      await page.shot(join(dir, `menu${en ? '-en' : ''}-${theme}.png`), clip)
    }
    console.log(await page.eval(`document.querySelector('${menu}').innerText`))
    assert.ok(await page.eval(`(() => {
      const row = document.querySelector('.dwc-row')
      const run = row.querySelector('.dwc-launch').getBoundingClientRect()
      const detail = row.querySelector('.dwc-detail').getBoundingClientRect()
      return run.width === 24 && run.height === 24 && run.right <= detail.left &&
        document.elementFromPoint(run.x + 12, run.y + 12)?.closest('button') === row.querySelector('.dwc-launch') &&
        document.elementFromPoint(detail.x + detail.width / 2, detail.y + 1)?.closest('button') === row.querySelector('.dwc-detail')
    })()`))
    await click('.dwc-row .dwc-detail')
    await click('.dwc-shortcut')
    await page.waitFor(visible('.dsh-wc-run'))
    if (process.argv.includes('--blank')) await checkHome()
    await click('.dsh-wc-toggle')
    await click('.dsh-wc-run')
    await page.waitFor(visible('.dwc-title .dwc-shortcut[aria-pressed=true]'))
    await click('.dwc-shortcut')
    await page.key('Escape')
    await click('.dwc-row .dwc-launch')
    await click('.dwc-actions .dwc-primary')
    await page.waitFor(`document.querySelector('.dwc-output')?.innerText.includes('123456789') && !document.querySelector('.dwc-card .dwc-running')`, 10000)
    assert.ok(await page.eval(`Boolean(document.querySelector('.dwc-card .dwc-success'))`))
    await page.key('Escape')
    await page.click(byText('watch', '.dwc-detail'))
    await click('.dwc-actions .dwc-primary')
    await page.waitFor(`document.querySelector('.dwc-output')?.innerText.includes('setTimeout')`)
    await click('.dwc-actions .dwc-failed')
    await page.waitFor(visible('.dwc-head.dwc-stopped'))
    await page.key('Escape')
    await page.click(byText('test', '.dwc-detail'))
    await click('.dwc-actions .dwc-primary')
    await page.waitFor(visible('.dwc-head.dwc-failed'))
    await click('.dwc-share')
    await page.waitFor(`document.querySelector('[data-composer-input]').innerText.includes('56789')`, 5000)
    assert.ok(await page.eval(`document.querySelector('[data-composer-input]').innerText.includes('Existing draft')`))
    console.log('Build, stop, failure and draft append verified')
    await click('.dsh-wc-trigger')
    await click('.dwc-all')
    await page.waitFor(visible('.dwc-view[data-compact=false] .dwc-launch'))
    assert.equal(await page.eval(`Boolean(document.querySelector('.dwc-view .dwc-pinned'))`), true)
    await click('[data-folder="web"] > button')
    await page.waitFor(visible('[data-folder="web"] .dwc-launch'))
    await click('[data-folder="web"] > button')
    await page.typeInto('.dwc-search input', 'web build')
    await page.waitFor(`document.querySelectorAll('.dwc-launch').length === 1 && document.querySelector('.dwc-launch').title.includes('web')`)
    console.log('Sidebar search:', await page.eval(`document.querySelector('.dwc-view').innerText`))
    await page.key('ArrowDown')
    await page.key('Enter')
    await click('.dwc-actions .dwc-primary')
    await page.waitFor(visible('.dwc-head.dwc-success'))
    assert.equal(await page.eval(`document.querySelector('.dwc-output').innerText.trim()`), 'web')
    assert.ok(await page.eval(`[...document.querySelectorAll('.dwc-view, .dwc-card')].every(el=>el.clientWidth>=el.scrollWidth)`))
    await openPackage(page, name, locale)
    const detail = `document.querySelector('${packageDetail(name)}')`
    const overview = `${packageDetail(name)} [role=tab][id$="-overview"]`
    await page.waitFor(`${visible(overview)} || [...${detail}.querySelectorAll('img')].some(img=>img.naturalWidth>500)`)
    if (await page.eval(visible(overview))) await click(overview)
    await page.waitFor(`${detail}?.innerText.includes('${en ? 'Workspace commands' : '工作区命令'}') && [...${detail}.querySelectorAll('img')].some(img=>img.naturalWidth>500)`)
    console.log('Localized detail image loaded')
    if (!en) {
      await nativeSetBundleEnabled(page, name, false)
      await returnToConversation(page, locale)
      await page.waitFor(`document.querySelector('[data-composer-input]') && !document.querySelector('.dsh-wc-trigger')`)
      await openPackage(page, name, locale)
      await nativeSetBundleEnabled(page, name, true)
      await returnToConversation(page, locale)
      await click('.dsh-wc-trigger')
      await page.waitFor(visible('.dwc-launch'))
      console.log('Disable and re-enable verified')
    }
  } catch (error) {
    console.error(await page.eval(`Array.from(document.querySelectorAll('[data-plugin-detail] img'), img=>[img.alt, img.naturalWidth])`))
    console.error(await page.eval(`document.querySelector('.dsh-wc-trigger')?.outerHTML`))
    console.error(await page.eval(`document.body.innerText.slice(-1500)`))
    console.error(await page.eval(`document.querySelector('.dwc-view')?.outerHTML.slice(0,2100)`))
    throw error
  }
})
