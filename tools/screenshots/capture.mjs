/**
 * Capture Captivate UI screenshots via Playwright + Electron.
 *
 * Requires a packaged unpacked app (or CAPTIVATE_SCREENSHOT_APP) and
 * CAPTIVATE_SCREENSHOT=1 harness in the renderer (see docs/SCREENSHOTS.md).
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

const manifestPath = path.join(__dirname, 'manifest.json')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

const outDir = path.resolve(
  repoRoot,
  process.env.CAPTIVATE_SCREENSHOT_OUT || manifest.outputDir || 'docs/screenshots'
)
const settleMs = Number(
  process.env.CAPTIVATE_SCREENSHOT_SETTLE_MS || manifest.settleMs || 700
)
const only = new Set(
  (process.env.CAPTIVATE_SCREENSHOT_ONLY || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
)

function resolveLaunch() {
  const fromEnv = process.env.CAPTIVATE_SCREENSHOT_APP?.trim()
  if (fromEnv) {
    if (!fs.existsSync(fromEnv)) {
      throw new Error(`CAPTIVATE_SCREENSHOT_APP not found: ${fromEnv}`)
    }
    return { executablePath: fromEnv, args: [] }
  }

  const packagedCandidates = [
    path.join(repoRoot, 'release/build/win-unpacked/Captivate 2.exe'),
    path.join(repoRoot, 'release/build/linux-unpacked/captivate-2'),
    path.join(repoRoot, 'release/build/linux-unpacked/Captivate 2'),
    path.join(
      repoRoot,
      'release/build/mac/Captivate 2.app/Contents/MacOS/Captivate 2'
    ),
    path.join(
      repoRoot,
      'release/build/mac-arm64/Captivate 2.app/Contents/MacOS/Captivate 2'
    ),
    path.join(
      repoRoot,
      'release/build/mac-x64/Captivate 2.app/Contents/MacOS/Captivate 2'
    ),
  ]

  for (const candidate of packagedCandidates) {
    if (fs.existsSync(candidate)) {
      return { executablePath: candidate, args: [] }
    }
  }

  // Local smoke-test: Electron + built release/app (no installer needed).
  const electronExe = path.join(
    repoRoot,
    'node_modules',
    'electron',
    'dist',
    process.platform === 'win32'
      ? 'electron.exe'
      : process.platform === 'darwin'
        ? 'Electron.app/Contents/MacOS/Electron'
        : 'electron'
  )
  const mainJs = path.join(repoRoot, 'release/app/dist/main/main.js')
  if (fs.existsSync(electronExe) && fs.existsSync(mainJs)) {
    console.log(
      'No packaged app found; using local Electron + release/app (smoke-test mode).'
    )
    return {
      executablePath: electronExe,
      args: ['.'],
      cwd: repoRoot,
      envExtras: { NODE_ENV: 'production' },
    }
  }

  throw new Error(
    [
      'No Captivate binary found.',
      'Run npm run build (smoke test) or npm run package:win,',
      'or set CAPTIVATE_SCREENSHOT_APP.',
    ].join(' ')
  )
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForHarness(page, timeoutMs = 60000) {
  await page.waitForFunction(
    () =>
      typeof window.__captivateScreenshot === 'object' &&
      window.__captivateScreenshot?.ready === true,
    null,
    { timeout: timeoutMs }
  )
}

async function findWindowByPage(app, pageName, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const windows = app.windows()
    for (const win of windows) {
      try {
        const url = win.url()
        if (url.includes(`page=${pageName}`)) {
          return win
        }
      } catch {
        // window may be closing
      }
    }
    await sleep(200)
  }
  return null
}

function copyProjectForCapture(srcCap, destDir) {
  fs.mkdirSync(destDir, { recursive: true })
  const destCap = path.join(destDir, path.basename(srcCap))
  fs.copyFileSync(srcCap, destCap)
  const srcCfx = srcCap.replace(/\.cap$/i, '.cfx')
  const destCfx = destCap.replace(/\.cap$/i, '.cfx')
  if (fs.existsSync(srcCfx)) {
    fs.copyFileSync(srcCfx, destCfx)
  }
  return destCap
}

async function startShowClock(mainWindow) {
  try {
    let started = false
    const deadline = Date.now() + 5000
    while (!started && Date.now() < deadline) {
      started = await mainWindow.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button'))
        if (
          buttons.some((el) => (el.getAttribute('title') || '') === 'Stop show clock')
        ) {
          return true
        }
        const button = buttons.find(
          (el) => (el.getAttribute('title') || '') === 'Start show clock'
        )
        if (!button) return false
        button.click()
        return true
      })
      if (!started) await sleep(200)
    }
    if (!started) {
      const titles = await mainWindow.evaluate(() =>
        Array.from(document.querySelectorAll('button'))
          .map((el) => el.getAttribute('title') || '')
          .filter(Boolean)
          .slice(0, 20)
      )
      console.warn('  start show clock button not found', titles)
      return
    }
    await sleep(Math.max(settleMs, 800))
    console.log('  started show clock')
  } catch (err) {
    console.warn('  could not start show clock:', err?.message || err)
  }
}

async function prepareShotUi(mainWindow, shot) {
  if (shot.id === 'one-shots') {
    const generated = await mainWindow.evaluate(() => {
      const button = Array.from(document.querySelectorAll('button')).find(
        (el) => (el.textContent || '').trim() === 'Generate'
      )
      if (!button) return false
      button.click()
      return true
    })
    if (generated) {
      await mainWindow.waitForFunction(
        () => !/No one-shots yet/.test(document.body?.innerText || ''),
        null,
        { timeout: 15000 }
      )
      await sleep(settleMs)
      console.log('  generated one-shots')
    }
  }

  if (shot.id === 'performance') {
    await mainWindow.evaluate(() => {
      const unlock = Array.from(document.querySelectorAll('button')).find(
        (el) => (el.textContent || '').trim() === 'Locked'
      )
      unlock?.click()
    })
    await sleep(250)
    for (let i = 0; i < 4; i += 1) {
      await mainWindow.evaluate(() => {
        const add = Array.from(document.querySelectorAll('button')).find(
          (el) => (el.textContent || '').trim() === 'Add Pad'
        )
        add?.click()
      })
      await sleep(120)
    }
    await mainWindow.evaluate(() => {
      const add = Array.from(document.querySelectorAll('button')).find(
        (el) => (el.textContent || '').trim() === 'Add Slider'
      )
      add?.click()
    })
    await sleep(200)
    await mainWindow.evaluate(() => {
      const lock = Array.from(document.querySelectorAll('button')).find(
        (el) => (el.textContent || '').trim() === 'Unlocked'
      )
      lock?.click()
    })
    await sleep(settleMs)
    console.log('  added demo performance pads')
  }
}

async function waitForDemoPatch(mainWindow, timeoutMs = 20000) {
  await mainWindow.evaluate(async () => {
    const api = window.__captivateScreenshot
    if (!api) throw new Error('Screenshot harness missing')
    await api.setPage('Universe')
  })
  await mainWindow.waitForFunction(
    () => /Wash L/.test(document.body?.innerText || ''),
    null,
    { timeout: timeoutMs }
  )
}

async function waitForVisualizerReady(target, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const fps = await target.evaluate(() => {
        const match = (document.body?.innerText || '').match(/(\d+)\s*FPS/)
        return match ? Number(match[1]) : 0
      })
      if (fps >= 8) return
    } catch {
      // window may still be mounting
    }
    await sleep(250)
  }
}

async function dismissFirstRunTour(mainWindow) {
  try {
    const notNow = mainWindow.getByRole('button', { name: /^not now$/i })
    if (await notNow.count()) {
      await notNow.first().click({ timeout: 2000 })
      await sleep(300)
      console.log('  dismissed first-run tour prompt')
    }
  } catch {
    // Prompt is optional; later shots still run.
  }
}

async function enableVisualizerIfNeeded(target) {
  try {
    const off = target.getByRole('button', { name: /^visualizer off$/i })
    if (await off.count()) {
      await off.first().click({ timeout: 3000 })
      await sleep(settleMs)
      console.log('  turned visualizer on')
    }
  } catch (err) {
    console.warn('  could not turn visualizer on:', err?.message || err)
  }
}

async function recoverFromErrorBoundary(mainWindow, projectPath) {
  // If a prior shot crashed the ErrorBoundary, recover so later shots aren't poisoned.
  const recovered = await mainWindow.evaluate(async () => {
    const button = Array.from(document.querySelectorAll('button')).find((el) =>
      /restart from defaults/i.test(el.textContent || '')
    )
    if (!button) return false
    button.click()
    await new Promise((r) => setTimeout(r, 400))
    return true
  })
  if (!recovered) return
  console.warn('  recovered from ErrorBoundary (Restart from defaults)')
  await sleep(settleMs)
  if (projectPath && fs.existsSync(projectPath)) {
    await mainWindow.evaluate(async (filePath) => {
      await window.__captivateScreenshot.loadProject(filePath)
    }, projectPath)
    await sleep(settleMs)
  }
}

async function captureShot(app, mainWindow, shot, projectPath) {
  const targetPath = path.join(outDir, shot.file)
  console.log(`→ ${shot.id}: ${shot.file}`)

  await recoverFromErrorBoundary(mainWindow, projectPath)
  await dismissFirstRunTour(mainWindow)

  await mainWindow.evaluate(async (spec) => {
    const api = window.__captivateScreenshot
    if (!api) throw new Error('Screenshot harness missing')
    await api.closeOverlays()
    if (spec.page) {
      await api.setPage(spec.page)
    }
  }, { page: shot.page })

  await sleep(settleMs)
  await prepareShotUi(mainWindow, shot)

  if (shot.overlay) {
    await mainWindow.evaluate(async (overlay) => {
      await window.__captivateScreenshot.setOverlay(overlay)
    }, shot.overlay)
    await sleep(settleMs)
    await mainWindow.screenshot({ path: targetPath })
    await mainWindow.evaluate(async () => {
      await window.__captivateScreenshot.closeOverlays()
    })
    return { ok: true, path: targetPath }
  }

  if (shot.openWindow) {
    const before = new Set(app.windows().map((w) => w))
    await mainWindow.evaluate(async (pageName) => {
      await window.__captivateScreenshot.openPageWindow(pageName)
    }, shot.openWindow)

    let target =
      (await findWindowByPage(app, shot.openWindow)) ||
      app.windows().find((w) => !before.has(w)) ||
      null

    if (!target) {
      console.warn(`  skip: detached window for ${shot.openWindow} not found`)
      return { ok: false, reason: 'window-missing' }
    }

    try {
      await waitForHarness(target, 15000)
    } catch {
      // Detached windows may not mount the same harness; still capture.
    }
    await sleep(settleMs)
    if (shot.openWindow === 'Video') {
      await enableVisualizerIfNeeded(target)
      await waitForVisualizerReady(target)
      await sleep(settleMs)
    }
    if (shot.openWindow === 'Lighting3D') {
      await sleep(Math.max(settleMs, 2000))
    }

    if (shot.clickInWindow) {
      try {
        const titled = target.locator(
          `button[title="${shot.clickInWindow}"], [role="button"][title="${shot.clickInWindow}"]`
        )
        if (await titled.count()) {
          await titled.first().click({ timeout: 4000 })
        } else {
          await target.evaluate(async (titlePattern) => {
            const api = window.__captivateScreenshot
            if (api?.clickByTitle) {
              await api.clickByTitle(titlePattern)
              return
            }
            const pattern = new RegExp(titlePattern, 'i')
            const button = Array.from(
              document.querySelectorAll('button, [role="button"]')
            ).find((el) => {
              const title = el.getAttribute('title') || ''
              const aria = el.getAttribute('aria-label') || ''
              return pattern.test(title) || pattern.test(aria)
            })
            if (!button) {
              throw new Error(`No button matching ${titlePattern}`)
            }
            button.click()
          }, shot.clickInWindow)
        }
        await sleep(settleMs)
      } catch (err) {
        console.warn(
          `  clickInWindow failed (${shot.clickInWindow}):`,
          err?.message || err
        )
      }
    }

    await target.screenshot({ path: targetPath })
    return { ok: true, path: targetPath }
  }

  await mainWindow.screenshot({ path: targetPath })
  return { ok: true, path: targetPath }
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true })

  const launch = resolveLaunch()
  console.log(`Launching: ${launch.executablePath}`)
  if (launch.args?.length) console.log(`Args: ${launch.args.join(' ')}`)
  console.log(`Output: ${outDir}`)

  const viewport = manifest.viewport || { width: 1440, height: 900 }
  const userDataDir = (
    process.env.CAPTIVATE_SCREENSHOT_USER_DATA ||
    path.join(repoRoot, 'tools/screenshots/.capture-user-data')
  ).trim()
  fs.mkdirSync(userDataDir, { recursive: true })
  const app = await electron.launch({
    executablePath: launch.executablePath,
    args: [...(launch.args || []), `--user-data-dir=${userDataDir}`],
    cwd: launch.cwd,
    env: {
      ...process.env,
      ...(launch.envExtras || {}),
      CAPTIVATE_SCREENSHOT: '1',
    },
    timeout: 120000,
  })

  try {
    const mainWindow = await app.firstWindow({ timeout: 120000 })
    await mainWindow.setViewportSize(viewport)
    await waitForHarness(mainWindow)
    await sleep(settleMs)
    await dismissFirstRunTour(mainWindow)

    const projectPath = (
      process.env.CAPTIVATE_SCREENSHOT_PROJECT ||
      path.join(repoRoot, 'tools/screenshots/fixtures/demo.cap')
    ).trim()
    if (projectPath && fs.existsSync(projectPath)) {
      const captureProjectPath = copyProjectForCapture(
        projectPath,
        path.join(userDataDir, 'project')
      )
      console.log(`Loading project: ${captureProjectPath}`)
      await mainWindow.evaluate(async (filePath) => {
        await window.__captivateScreenshot.loadProject(filePath)
      }, captureProjectPath)
      await sleep(Math.max(settleMs, 1500))
      await dismissFirstRunTour(mainWindow)
      await waitForDemoPatch(mainWindow)
      console.log('  demo patch is visible')
      await startShowClock(mainWindow)
    } else {
      console.warn(
        `Demo project not found (${projectPath || 'none'}); capturing current autosave.`
      )
    }

    const shots = (manifest.shots || []).filter(
      (shot) => only.size === 0 || only.has(shot.id)
    )

    let ok = 0
    let failed = 0
    for (const shot of shots) {
      try {
        const result = await captureShot(app, mainWindow, shot, projectPath)
        if (result.ok) ok += 1
        else failed += 1
      } catch (err) {
        failed += 1
        console.error(`  error (${shot.id}):`, err?.message || err)
      }
    }

    console.log(`Done: ${ok} captured, ${failed} failed/skipped`)
    if (ok === 0) process.exitCode = 1
  } finally {
    // Packaged/local Electron can hang on graceful close; force-kill the process tree.
    const proc = app.process()
    const pid = proc?.pid
    await Promise.race([app.close().catch(() => {}), sleep(1500)])
    if (pid) {
      try {
        if (process.platform === 'win32') {
          const { spawnSync } = await import('node:child_process')
          spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
            stdio: 'ignore',
          })
        } else {
          process.kill(pid, 'SIGKILL')
        }
      } catch {
        // already gone
      }
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
