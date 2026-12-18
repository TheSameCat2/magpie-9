// Full-screen scenes: the centre card (menu / end-of-run / initials entry),
// the credits, scores, and settings panels, and the tutorial lesson cards.

import { formatVolume, stepVolume } from '../config/audio.js'
import { BOARD_SIZE } from '../config/rules.js'
import { formatTime } from '../lib/time.js'
import { stepQualityMode } from '../render/quality.js'
import { byId, hide, onPress, queryAll, retrigger, setVisible, show } from './dom.js'
import { MENU_BLURBS, MENU_ITEMS, QUALITY_CAPTIONS, endCopy, entryCopy, stepMenu } from './copy.js'

/**
 * `state` is the HUD's shared scene/mode record; `refresh` re-applies the
 * chrome (which buttons/hints are visible) after a scene change; `help` is
 * closed whenever a scene is swapped so the modal never lingers.
 */
export function createScreens(state, { refresh, help }) {
  const center = byId('center')
  const title = byId('title')
  const prompt = byId('prompt')
  const menuEl = byId('menu')
  const menuBtns = queryAll('button', menuEl)
  const creditsEl = byId('credits')
  const scoresEl = byId('scores')
  const settingsEl = byId('settings')
  const settingsCaption = byId('settingsQualityCaption')
  const settingsLive = byId('settingsLive')
  const scoresPanel = byId('scoresPanel')
  const scoresList = byId('scoresList')
  const scoresStatus = byId('scoresStatus')
  const scoresDay = document.getElementById('scoresDay')
  const scoresTabs = queryAll('#scoresTabs button')
  const entryEl = byId('entry')
  const entrySlots = queryAll('.slot', entryEl)
  const entryLive = byId('entryLive')
  const lessonEl = byId('lesson')
  const lessonBlocks = queryAll('.lesson', lessonEl)
  const backBtns = queryAll('.screen .back')
  const blurb = byId('blurb')

  let menuIndex = 0
  let settingsIndex = 0
  let settingsListener = null
  const settingsModel = { master: 1, music: 1, effects: 1, quality: 'auto' }

  function hidePanels() {
    help.hideHelp()
    hide(creditsEl)
    hide(scoresEl)
    hide(settingsEl)
  }

  function hideEntry() {
    hide(entryEl)
    entryLive.textContent = ''
  }

  function hideLesson() {
    if (lessonEl.classList.contains('hidden')) return
    hide(lessonEl)
    refresh()
  }

  /** Bring the centre card up with the given title/prompt and end-state styling. */
  function raiseCard({ title: heading, prompt: line, dead, extract }) {
    show(center)
    center.classList.toggle('dead', dead)
    center.classList.toggle('extract', extract)
    retrigger(center, 'rise')
    if (heading === 'MAGPIE-9') {
      const accent = document.createElement('span')
      accent.textContent = '-9'
      title.replaceChildren('MAGPIE', accent)
    } else {
      title.textContent = heading
    }
    if (line == null) hide(prompt)
    else {
      prompt.textContent = line
      show(prompt)
    }
  }

  function setMenuIndex(i, { focus = false } = {}) {
    menuIndex = stepMenu(i, 0, menuBtns.length)
    menuBtns.forEach((b, k) => {
      const on = k === menuIndex
      b.classList.toggle('sel', on)
      b.tabIndex = on ? 0 : -1
      if (on) b.setAttribute('aria-current', 'true')
      else b.removeAttribute('aria-current')
    })
    const item = menuBtns[menuIndex]?.dataset.item
    blurb.textContent = MENU_BLURBS[item] ?? ''
    if (focus && state.inputMode !== 'touch') menuBtns[menuIndex]?.focus({ preventScroll: true })
  }

  function showMenu() {
    const fromPanel = state.scene === 'credits' || state.scene === 'scores' || state.scene === 'settings'
    state.scene = 'menu'
    hidePanels()
    hideLesson()
    hideEntry()
    raiseCard({ title: 'MAGPIE-9', prompt: null, dead: false, extract: false })
    show(menuEl)
    refresh()
    setMenuIndex(menuIndex, { focus: fromPanel })
  }

  function showPlaying() {
    state.scene = 'playing'
    hide(center)
    hidePanels()
    hideEntry()
    refresh()
  }

  function showDead(score, newBest, extra = {}) {
    state.scene = 'dead'
    hideEntry()
    hide(menuEl)
    raiseCard({
      ...endCopy({ gameMode: state.gameMode, score, newBest, ...extra }),
      dead: true,
      extract: !!extra.extracted,
    })
    refresh()
  }

  function renderEntry(entry) {
    entrySlots.forEach((slot, i) => {
      slot.classList.toggle('sel', i === entry.cursor)
      slot.querySelector('b').textContent = entry.chars[i]
    })
    const pos = Math.max(0, Math.min(entry.chars.length - 1, entry.cursor ?? 0))
    entryLive.textContent = `Letter ${pos + 1}: ${entry.chars[pos]}, initials ${entry.chars.join('')}`
  }

  function showEntry(score, rank, entry, extra = {}) {
    state.scene = 'entry'
    hidePanels()
    hide(menuEl)
    raiseCard({ ...entryCopy({ score, rank, ...extra }), dead: true, extract: !!extra.challenge })
    show(entryEl)
    renderEntry(entry)
    refresh()
  }

  function settingsRows() {
    return queryAll('.settings-row', settingsEl)
  }

  function paintSettings() {
    settingsRows().forEach((row, i) => {
      row.classList.toggle('sel', i === settingsIndex)
    })
    for (const channel of ['master', 'music', 'effects']) {
      const row = settingsEl.querySelector(`[data-setting="${channel}"]`)
      if (!row) continue
      const steps = Math.round(settingsModel[channel] * 10)
      row.querySelectorAll('.settings-meter i').forEach((seg, i) => seg.classList.toggle('on', i < steps))
      const readout = row.querySelector('.settings-readout')
      if (readout) readout.textContent = formatVolume(settingsModel[channel])
    }
    const qualityBtns = queryAll('[data-quality]', settingsEl)
    const qualityFocused = qualityBtns.includes(/** @type {HTMLElement} */ (document.activeElement))
    for (const btn of qualityBtns) {
      const on = btn.dataset.quality === String(settingsModel.quality)
      btn.classList.toggle('sel', on)
      btn.setAttribute('aria-checked', on ? 'true' : 'false')
      btn.tabIndex = on ? 0 : -1
      if (on && qualityFocused) btn.focus({ preventScroll: true })
    }
    settingsCaption.textContent = QUALITY_CAPTIONS[settingsModel.quality] ?? ''
  }

  function showSettings(model = {}) {
    state.scene = 'settings'
    settingsModel.master = model.master ?? 1
    settingsModel.music = model.music ?? 1
    settingsModel.effects = model.effects ?? 1
    settingsModel.quality = model.quality ?? 'auto'
    settingsIndex = 0
    settingsLive.textContent = ''
    hidePanels()
    hideEntry()
    hide(center)
    show(settingsEl)
    paintSettings()
    refresh()
    const firstControl = /** @type {HTMLElement | null} */ (
      settingsEl.querySelector('[data-setting="master"] [data-settings-nudge="-1"]')
    )
    firstControl?.focus({ preventScroll: true })
  }

  function focusSettingsRow(row) {
    const index = settingsRows().indexOf(row)
    if (index >= 0) settingsIndex = index
  }

  function applyVolume(channel, dir) {
    if (channel !== 'master' && channel !== 'music' && channel !== 'effects') return
    const next = stepVolume(settingsModel[channel], dir)
    const changed = next !== settingsModel[channel]
    if (changed) settingsModel[channel] = next
    paintSettings()
    settingsLive.textContent = `${channel.toUpperCase()} ${formatVolume(settingsModel[channel])}`
    if (changed) settingsListener?.({ channel, value: next })
  }

  function applyQuality(next) {
    const changed = next !== settingsModel.quality
    if (changed) settingsModel.quality = next
    paintSettings()
    if (changed) settingsListener?.({ quality: settingsModel.quality })
  }

  function moveSettings(dir) {
    settingsIndex = stepMenu(settingsIndex, dir, settingsRows().length)
    paintSettings()
  }

  function resetRecords() {
    paintSettings()
    settingsListener?.({ records: true })
    settingsLive.textContent = 'LOCAL RECORDS CLEARED'
  }

  function adjustSettings(dir) {
    const row = settingsRows()[settingsIndex]
    if (!row) return
    if (row.dataset.setting === 'records') return
    if (row.dataset.setting === 'quality') applyQuality(stepQualityMode(settingsModel.quality, dir))
    else applyVolume(row.dataset.setting, dir)
  }

  function showCredits() {
    state.scene = 'credits'
    hidePanels()
    hideEntry()
    hide(center)
    show(creditsEl)
    refresh()
    const back = /** @type {HTMLElement | null} */ (creditsEl.querySelector('.back'))
    back?.focus({ preventScroll: true })
  }

  function renderScoreRows(board, rank, kind) {
    scoresList.replaceChildren()
    const asTime = kind === 'challenge'
    for (let i = 0; i < BOARD_SIZE; i++) {
      const item = board?.[i]
      const row = document.createElement('li')
      row.classList.toggle('you', rank === i + 1)
      const place = document.createElement('span')
      place.className = 'rank'
      place.textContent = String(i + 1).padStart(2, '0')
      const name = document.createElement('span')
      name.className = 'initials'
      if (rank === i + 1) {
        const mark = document.createElement('span')
        mark.className = 'you-mark'
        mark.setAttribute('aria-hidden', 'true')
        mark.textContent = '▸'
        name.append(mark, document.createTextNode(` ${item ? item.initials : '---'}`))
        const you = document.createElement('span')
        you.className = 'sr-only'
        you.textContent = ', your score'
        name.append(you)
      } else {
        name.textContent = item ? item.initials : '---'
      }
      const pts = document.createElement('span')
      pts.className = 'pts'
      pts.textContent = item ? (asTime ? formatTime(item.score) : String(item.score)) : '---'
      row.append(place, name, pts)
      scoresList.appendChild(row)
    }
  }

  function showScores(board, rank, status, view = {}) {
    const opening = scoresEl.classList.contains('hidden')
    const tabFocused = scoresTabs.includes(/** @type {HTMLElement} */ (document.activeElement))
    state.scene = 'scores'
    hidePanels()
    hideEntry()
    hide(center)
    show(scoresEl)
    const kind = view.kind === 'challenge' || view.kind === 'bends' ? view.kind : 'run'
    const label = status || ''
    if (label === 'LOADING') {
      scoresStatus.removeAttribute('role')
      scoresStatus.setAttribute('aria-live', 'off')
    } else {
      scoresStatus.setAttribute('role', 'status')
      scoresStatus.removeAttribute('aria-live')
    }
    scoresStatus.textContent = label
    setVisible(scoresStatus, !!label)
    if (scoresDay) {
      const day = kind === 'challenge' && view.day ? view.day : ''
      scoresDay.textContent = day
      setVisible(scoresDay, !!day)
    }
    scoresTabs.forEach((btn) => {
      const on = btn.dataset.board === kind
      btn.classList.toggle('sel', on)
      btn.setAttribute('aria-selected', on ? 'true' : 'false')
      btn.tabIndex = on ? 0 : -1
      if (on && btn.id) scoresPanel.setAttribute('aria-labelledby', btn.id)
    })
    renderScoreRows(board, rank, kind)
    refresh()
    if (opening || tabFocused) {
      scoresTabs.find((btn) => btn.classList.contains('sel'))?.focus({ preventScroll: true })
    }
  }

  function showLesson(type) {
    for (const block of lessonBlocks) {
      const on = block.dataset.lesson === type
      setVisible(block, on)
      if (on) {
        const heading = block.querySelector('.overlay-title')
        if (heading?.id) lessonEl.setAttribute('aria-labelledby', heading.id)
      }
    }
    show(lessonEl)
    lessonEl.tabIndex = -1
    refresh()
    lessonEl.focus({ preventScroll: true })
  }

  // Menu / screen buttons do not stop propagation: the input layer already
  // ignores pointerdown on buttons, and letting it through unlocks audio.
  // onPress also fires for a keyboard click (detail 0) once Enter/Space is
  // allowed to reach a focused button.
  function bindMenu({ onSelect, onBack, onExit, onBoard, onSettings }) {
    settingsListener = onSettings
    menuBtns.forEach((btn, i) => {
      onPress(btn, () => {
        setMenuIndex(i, { focus: true })
        onSelect?.(btn.dataset.item)
      })
    })
    for (const btn of backBtns) onPress(btn, () => onBack?.())
    onPress(byId('exit'), () => onExit?.())
    scoresTabs.forEach((btn) => {
      onPress(btn, () => onBoard?.(btn.dataset.board), { stopPropagation: true })
    })
    for (const btn of queryAll('[data-settings-nudge]', settingsEl)) {
      onPress(
        btn,
        () => {
          const row = /** @type {HTMLElement | null} */ (btn.closest('.settings-row'))
          focusSettingsRow(row)
          applyVolume(row?.dataset.setting, Number(btn.dataset.settingsNudge))
        },
        { stopPropagation: true },
      )
    }
    for (const btn of queryAll('[data-quality]', settingsEl)) {
      onPress(
        btn,
        () => {
          focusSettingsRow(btn.closest('.settings-row'))
          applyQuality(btn.dataset.quality)
        },
        { stopPropagation: true },
      )
    }
    onPress(
      byId('btnResetRecords'),
      () => {
        focusSettingsRow(byId('btnResetRecords').closest('.settings-row'))
        resetRecords()
      },
      { stopPropagation: true },
    )
  }

  function bindEntry({ onAction }) {
    for (const btn of queryAll('[data-entry]', entryEl)) {
      onPress(
        btn,
        () => {
          if (btn.dataset.entry === 'select') onAction?.('select')
          else if (btn.dataset.entry === 'skip') onAction?.('skip')
          else onAction?.({ slot: Number(btn.dataset.slot), dir: Number(btn.dataset.dir) })
        },
        { stopPropagation: true },
      )
    }
  }

  return {
    showMenu,
    showPlaying,
    showDead,
    showEntry,
    hideEntry,
    renderEntry,
    showCredits,
    showSettings,
    moveSettings,
    adjustSettings,
    showScores,
    showLesson,
    hideLesson,
    bindMenu,
    bindEntry,
    moveMenu(dir) {
      setMenuIndex(stepMenu(menuIndex, dir, menuBtns.length), { focus: true })
    },
    get menuItem() {
      return menuBtns[menuIndex]?.dataset.item ?? MENU_ITEMS[0]
    },
  }
}
