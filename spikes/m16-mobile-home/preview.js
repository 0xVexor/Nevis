const isEnglish = new URLSearchParams(location.search).get('lang') === 'en'
const translate = (value) => isEnglish ? english.get(value) ?? value : value

function localize(root) {
  if (!isEnglish) return
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const copy = node.data.trim()
    if (english.has(copy)) node.data = node.data.replace(copy, translate(copy))
  }
  for (const element of root.querySelectorAll('[aria-label], [placeholder]')) {
    for (const name of ['aria-label', 'placeholder']) {
      if (element.hasAttribute(name)) element.setAttribute(name, translate(element.getAttribute(name)))
    }
  }
}

if (isEnglish) {
  document.documentElement.lang = 'en'
  document.documentElement.dir = 'ltr'
  document.title = translate(document.title)
}

const icons = {
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-7h6v7"/>',
  pages: '<path d="M8 3h8l4 4v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M15 3v5h5M10 12h6m-6 4h6"/>',
  tasks: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/>',
  cards: '<rect x="6" y="7" width="14" height="13" rx="2"/><path d="m4 16-1-9a2 2 0 0 1 2-2l10-2m-5 10h6m-6 3h3"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9 3-.6 2.3-2 .9-2-.6-2 3.5 1.6 1.7v2.4l-1.6 1.7 2 3.5 2-.6 2 .9L9 21h6l.6-2.3 2-.9 2 .6 2-3.5-1.6-1.7v-2.4l1.6-1.7-2-3.5-2 .6-2-.9L15 3z"/>',
  appearance: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z"/>',
  language: '<circle cx="12" cy="12" r="8"/><ellipse cx="12" cy="12" rx="4" ry="8"/><path d="M4 12h16"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14-4L4 9m0-5v5h5m-5 4a8 8 0 0 0 14 4l2-2m0 5v-5h-5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  back: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  pencil: '<path d="m4 20 4-.8L20 7l-3-3L5 16zM14 7l3 3"/>',
  templates: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 10h16m-10 0v10"/>',
  files: '<path d="m9 14 6-6a3 3 0 0 1 4 4l-7 7a5 5 0 0 1-7-7l8-8"/>',
}
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`
const documents = [
  { id: 'weekly', title: 'برنامهٔ هفته', time: 'امروز', excerpt: 'این هفته روی بازبینی طرح موبایل و جمع‌بندی یادداشت‌های پژوهش تمرکز می‌کنم.' },
  { id: 'meeting', title: 'یادداشت جلسهٔ طراحی', time: 'دیروز', excerpt: 'طرح‌های صفحهٔ خانه را روی گوشی بررسی کنیم و مسیر شروع نوشتن را کوتاه نگه داریم.' },
  { id: 'reading', title: 'فهرست مطالعه', time: '۳ روز پیش', excerpt: 'کتاب‌ها و مقاله‌هایی که می‌خواهم این ماه بخوانم.' },
]
const tasks = [
  { title: 'بازبینی طرح صفحهٔ خانه', source: 'meeting', checked: false },
  { title: 'جمع‌بندی یادداشت‌های پژوهش', source: 'weekly', checked: false },
  { title: 'مرور یادداشت‌های جلسه', source: 'inbox', checked: false },
  { title: 'مرتب‌کردن فهرست مطالعه', source: 'reading', checked: true },
]
const inbox = { id: 'inbox', title: 'صندوق ورودی' }
const allTasks = { id: 'all', title: 'همهٔ کارها' }
const taskLists = []
let taskSource = allTasks.id
const section = (title, content, action = '') => `<section class="group"><header><h2>${title}</h2>${action}</header>${content}</section>`
const link = (label, target) => `<button class="text-button" type="button" data-open="${target}">${label}${icon('arrow')}</button>`
const documentsList = (items) => `<div class="document-list">${items.map(doc => `
  <button class="doc-row" type="button" data-open="${doc.id}">
    <span class="tile">${icon('pages')}</span><strong>${escapeText(pageDetails(doc).title)}</strong><small>${doc.time}</small>
  </button>`).join('')}</div>`
const pageStates = new Map()

function escapeText(value) {
  const element = document.createElement('span')
  element.textContent = value
  return element.innerHTML
}

function pageDetails(doc) {
  if (pageStates.has(doc.id)) return pageStates.get(doc.id)
  return { title: translate(doc.title), body: translate(doc.excerpt) }
}

function renderHome() {
  const latest = { ...documents[0], ...pageDetails(documents[0]) }
  latest.excerpt = latest.body
  document.querySelector('#home-content').innerHTML = `
  <section class="reading" aria-labelledby="reading-heading">
    <h1 id="reading-heading">ادامهٔ نوشتن</h1>
    <button class="resume-card" type="button" data-open="${latest.id}">
      <span class="resume-meta">${icon('pages')} آخرین ویرایش</span>
      <strong>${escapeText(latest.title)}</strong>
      <span class="excerpt">${escapeText(latest.excerpt)}</span>
      <span class="resume-action" aria-hidden="true">${icon('arrow')}</span>
    </button>
  </section>
  ${section('صفحه‌های اخیر', documentsList(documents.slice(1)), link('همهٔ صفحه‌ها', 'pages'))}`
  localize(document.querySelector('#home-content'))
}

renderHome()
document.querySelector('[data-open="search"]').innerHTML = icon('search')
for (const button of document.querySelectorAll('[data-icon]')) {
  button.insertAdjacentHTML('afterbegin', icon(button.dataset.icon))
}

localize(document.body)

const dialog = document.querySelector('dialog')
const heading = document.querySelector('#dialog-title')
const body = document.querySelector('#dialog-body')
let draft = ''
let opener

const activity = '0100101001010010101000100111'.split('')
const editedDays = activity.filter(day => day === '1').length
const activityLabel = isEnglish ? `${editedDays} days edited in the last 4 weeks` :
  `${editedDays.toLocaleString('fa-IR')} روز ویرایش در ۴ هفتهٔ اخیر`
const workspaceLinks = [
  ['new', 'pencil', 'یادداشت سریع'],
  ['favorites', 'pages', 'علاقه‌مندی‌ها'],
  ['templates', 'templates', 'قالب‌ها'],
  ['files', 'files', 'فایل‌ها'],
]

const settingsGroups = [
  ['شخصی‌سازی', [
    ['appearance', 'appearance', 'ظاهر', 'رنگ و پوستهٔ برنامه'],
    ['editor', 'pencil', 'ویرایشگر و قلم', 'قلم و اندازهٔ متن سند'],
    ['language', 'language', 'زبان و چیدمان', 'زبان رابط و جهت نمایش'],
  ]],
  ['فضای کاری و داده‌ها', [
    ['sync', 'sync', 'همگام‌سازی', 'فضای کاری در دستگاه‌های دیگر'],
    ['backup', 'files', 'داده‌ها و پشتیبان‌گیری', 'ورود، خروجی و نسخهٔ پشتیبان'],
  ]],
]
const settingEntries = settingsGroups.flatMap(([, entries]) => entries)
const sheetBack = dialog.querySelector('.sheet-back')
const sheetClose = dialog.querySelector('form button')
let sheetParent
sheetBack.innerHTML = icon('back')

const menuRow = ([target, symbol, label, hint]) => `
  <button type="button" data-open="${target}">
    <span class="menu-icon">${icon(symbol)}</span><span class="menu-copy"><strong>${label}</strong>${hint ? `<small>${hint}</small>` : ''}</span>
    <span class="menu-chevron">${icon('back')}</span>
  </button>`

const previews = {
  workspace: { title: 'فضای شخصی', content: () => `
    <nav class="workspace-links" aria-label="ابزارهای فضای کاری">${workspaceLinks.map(menuRow).join('')}</nav>
    <nav class="workspace-links settings-shortcut" aria-label="تنظیمات">${menuRow(['settings', 'settings', 'تنظیمات'])}</nav>
    <details class="activity"><summary>فعالیت نوشتن</summary>
      <div class="activity-days" role="img" aria-label="${activityLabel}">${activity.map(day => `<span data-edited="${day}"></span>`).join('')}</div>
      <small>۴ هفتهٔ اخیر</small>
    </details>` },
  settings: { title: 'تنظیمات', content: () => settingsGroups.map(([label, entries]) => `
    <section class="settings-group"><h3>${label}</h3><div class="workspace-links">${entries.map(menuRow).join('')}</div></section>`).join('') },
  favorites: { title: 'علاقه‌مندی‌ها', content: () => documentsList(documents.slice(2)) },
  templates: { title: 'قالب‌ها', content: () => '<ul><li>یادداشت جلسه</li><li>درس‌گفتار</li><li>فهرست کارها</li></ul>' },
  files: { title: 'فایل‌ها', content: () => '<p>فایلی در این فضای کاری نمونه نیست.</p>' },
  pages: { title: 'صفحه‌ها', content: () => documentsList(documents) },
  'task-sources': { title: 'انتخاب فهرست کارها', content: renderTaskSources },
  cards: { title: 'مرور فلش‌کارت‌ها', content: () => '<p>۳ کارت آمادهٔ مرور</p>' },
  new: { title: 'یادداشت تازه', content: () => '<label for="draft">متن یادداشت</label><textarea id="draft" rows="6" placeholder="اینجا بنویسید…"></textarea><p class="hint">متن در همین پیش‌نمایش تا زمان بارگذاری دوباره باقی می‌ماند.</p>' },
  search: { title: 'جست‌وجو در صفحه‌ها', content: () => `<input type="search" id="search" aria-label="عنوان صفحه" placeholder="عنوان صفحه"><div id="results">${documentsList(documents)}</div>` },
}

const homeView = document.querySelector('#home-view')
const homeMain = document.querySelector('#home-main')
const taskMain = document.querySelector('#tasks-main')
const taskComposer = taskMain.querySelector('.task-composer')
const taskSourceTrigger = taskMain.querySelector('.task-source-trigger')

function taskSourceTitle(id) {
  const identified = taskLists.find(item => item.id === id)
  if (identified) return identified.title
  const doc = documents.find(item => item.id === id)
  if (doc) return pageDetails(doc).title
  return translate(id === inbox.id ? inbox.title : allTasks.title)
}

function renderTaskSources() {
  const row = (id) => `<button type="button" data-task-source="${id}" aria-pressed="${id === taskSource}">${escapeText(taskSourceTitle(id))}${id === taskSource ? icon('check') : ''}</button>`
  return `<nav class="task-sources">
    ${row(allTasks.id)}${row(inbox.id)}
    <h3>${translate('فهرست‌ها')}</h3>
    ${taskLists.map(list => row(list.id)).join('')}
    <form class="task-new-list">
      <input name="list" aria-label="${translate('نام فهرست')}" placeholder="${translate('فهرست جدید')}" required>
      <button type="submit" aria-label="${translate('ساخت فهرست')}">${icon('plus')}</button>
    </form>
    <h3>${translate('صفحه‌های دارای کار')}</h3>
    ${documents.map(doc => row(doc.id)).join('')}
  </nav>`
}

function renderTasks() {
  taskSourceTrigger.textContent = `${taskSourceTitle(taskSource)} ⌄`
  const rows = tasks.map((task, index) => ({ ...task, index })).filter(task => taskSource === allTasks.id || task.source === taskSource)
  const row = (task) => {
    const source = escapeText(taskSourceTitle(task.source))
    const label = escapeText(task.userWritten ? task.title : translate(task.title))
    const sourceLabel = documents.some(doc => doc.id === task.source)
      ? `<button type="button" class="task-origin" data-open="${task.source}">${source}</button>`
      : `<small class="task-origin">${source}</small>`
    return `<div class="task-item">
      <input id="task-${task.index}" type="checkbox" data-task="${task.index}" ${task.checked ? 'checked' : ''}>
      <div><label for="task-${task.index}" dir="auto">${label}</label>${sourceLabel}</div>
    </div>`
  }
  const open = rows.filter(task => !task.checked)
  const completed = rows.filter(task => task.checked)
  taskMain.querySelector('#task-rows').innerHTML = open.length ? open.map(row).join('') : `<p class="task-empty">${translate('کار بازی در این فهرست نیست.')}</p>`
  taskMain.querySelector('#completed-task-rows').innerHTML = completed.map(row).join('')
  const details = taskMain.querySelector('.task-completed')
  details.hidden = !completed.length
  details.querySelector('summary').textContent = isEnglish ? `Completed (${completed.length})` : `تکمیل‌شده‌ها (${completed.length.toLocaleString('fa-IR')})`
  taskComposer.hidden = taskSource !== allTasks.id && taskSource !== inbox.id
}

function openTaskSource(id) {
  taskSource = id
  taskMain.querySelector('.task-completed').open = false
  renderTasks()
  if (dialog.open) dialog.close()
}

function showHomeTab(tab) {
  const showingTasks = tab === 'tasks'
  homeMain.hidden = showingTasks
  taskMain.hidden = !showingTasks
  for (const key of ['home', 'tasks']) {
    const button = homeView.querySelector(`.appnav [data-open="${key}"]`)
    if (key === tab) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  }
  if (showingTasks) renderTasks()
}

taskComposer.addEventListener('submit', event => {
  event.preventDefault()
  const input = taskComposer.elements.namedItem('task')
  const title = input.value.trim()
  if (!title) return
  tasks.push({ title, source: inbox.id, checked: false, userWritten: true })
  input.value = ''
  renderTasks()
  taskMain.querySelector('.tasks-scroll').scrollTop = taskMain.querySelector('.tasks-scroll').scrollHeight
})

body.addEventListener('submit', event => {
  if (!event.target.matches('.task-new-list')) return
  event.preventDefault()
  const title = event.target.elements.namedItem('list').value.trim()
  if (!title) return
  const id = `list-${taskLists.length + 1}`
  taskLists.push({ id, title })
  openTaskSource(id)
})

const documentView = document.querySelector('#document-view')
const paper = document.querySelector('.document-paper')
const back = document.querySelector('.page-back')
const edit = document.querySelector('.page-edit')
let activeDoc
let returnFocus

const blockTypes = {
  text: ['متن', '¶', 'p'],
  h1: ['عنوان ۱', 'H1', 'h2'],
  h2: ['عنوان ۲', 'H2', 'h3'],
  h3: ['عنوان ۳', 'H3', 'h4'],
  bullet: ['فهرست نشانه‌دار', '•', 'p'],
  ordered: ['فهرست شماره‌دار', '1.', 'p'],
  check: ['چک‌لیست', '☐', 'p'],
}
const weeklyBlocks = [
  ['h2', 'این هفته'],
  ['bullet', 'طرح موبایل را روی آیفون مرور کنم.'],
  ['bullet', 'یادداشت‌های پژوهش را جمع‌بندی کنم.'],
  ['h2', 'یادداشت‌ها'],
  ['text', 'مسیر باز کردن سند و برگشتن به خانه را در نمونه امتحان کنم.'],
]
const blockTools = document.querySelector('.block-tools')
const blockMenu = document.querySelector('.block-menu')
const blockType = document.querySelector('.block-type')
const blockAdd = document.querySelector('.block-add')
let activeField
let menuMode

function renderDocument() {
  const current = pageDetails(activeDoc)
  const blocks = current.blocks ?? [
    { type: 'text', value: current.body },
    ...(activeDoc.id === 'weekly' ? weeklyBlocks.map(([type, label]) => ({ type, value: translate(label) })) : []),
  ]
  paper.innerHTML = `
    ${activeDoc.id === 'weekly' ? `<p class="page-location">${translate('برنامه‌ریزی')}</p>` : ''}
    <h1 id="page-title" tabindex="-1">${escapeText(current.title)}</h1>
    <p class="page-date">${translate(activeDoc.time)}</p>
    <div class="paper-rule"></div>
    <div class="document-blocks">${blocks.map(({ type, value }) => {
      const tag = blockTypes[type][2]
      return `<div class="document-block" data-type="${type}"><${tag} class="block-text" dir="auto">${escapeText(value)}</${tag}></div>`
    }).join('')}</div>`
}

function openDocument(doc, trigger) {
  returnFocus = dialog.open ? opener : trigger
  back.lastChild.textContent = translate(taskMain.hidden ? 'خانه' : 'کارها')
  activeDoc = doc
  if (dialog.open) dialog.close()
  homeView.hidden = true
  documentView.hidden = false
  renderDocument()
  documentView.querySelector('main').scrollTop = 0
  paper.querySelector('h1').focus()
}

function resizeField(field) {
  field.style.height = 'auto'
  field.style.height = `${field.scrollHeight + 2}px`
}

function makeEditable(container, label, fieldName) {
  const value = container.textContent
  const field = document.createElement('textarea')
  field.rows = 1
  field.dir = 'auto'
  field.dataset.field = fieldName
  field.setAttribute('aria-label', label)
  field.value = value
  container.replaceChildren(field)
  resizeField(field)
  return field
}

function selectField(field) {
  activeField = field
  const [label, symbol] = blockTypes[field.closest('.document-block').dataset.type]
  blockType.textContent = `${symbol}  ${translate(label)}  ⌄`
  blockType.setAttribute('aria-label', `${translate('نوع بلوک')}: ${translate(label)}`)
}

function editBlock(block) {
  return makeEditable(block.querySelector('.block-text'), translate('متن سند'), 'block')
}

function beginEdit({ focusText = true } = {}) {
  documentView.dataset.editing = 'true'
  const title = makeEditable(paper.querySelector('#page-title'), translate('عنوان سند'), 'title')
  title.id = 'page-title-input'
  for (const block of paper.querySelectorAll('.document-block')) editBlock(block)
  const first = paper.querySelector('[data-field="block"]')
  selectField(first)
  blockTools.hidden = false
  edit.innerHTML = `${icon('check')}${translate('انجام شد')}`
  if (focusText) {
    first.focus()
    first.setSelectionRange(first.value.length, first.value.length)
  }
}

function finishEdit() {
  const title = paper.querySelector('[data-field="title"]')
  if (!title) return
  const blocks = [...paper.querySelectorAll('.document-block')].map(block => ({
    type: block.dataset.type,
    value: block.querySelector('textarea').value,
  }))
  pageStates.set(activeDoc.id, {
    title: title.value.replace(/\s*\n\s*/g, ' ').trim() || pageDetails(activeDoc).title,
    body: blocks[0].value,
    blocks,
  })
  closeBlockMenu()
  blockTools.hidden = true
  delete documentView.dataset.editing
  edit.innerHTML = `${icon('pencil')}${translate('ویرایش')}`
  renderDocument()
}

function closeBlockMenu() {
  blockMenu.hidden = true
  blockType.setAttribute('aria-expanded', 'false')
  blockAdd.setAttribute('aria-expanded', 'false')
  menuMode = undefined
}

function toggleBlockMenu(mode, trigger) {
  const wasOpen = menuMode === mode
  closeBlockMenu()
  if (wasOpen) return
  menuMode = mode
  const label = translate(mode === 'add' ? 'افزودن بلوک' : 'نوع بلوک')
  const type = activeField.closest('.document-block').dataset.type
  blockMenu.innerHTML = `<p>${label}</p>${Object.entries(blockTypes).map(([id, [name, symbol]]) => `
    <button type="button" data-block-type="${id}" ${mode === 'convert' ? `aria-pressed="${id === type}"` : ''}>
      <b dir="ltr">${symbol}</b><span>${translate(name)}</span>${mode === 'convert' && id === type ? icon('check') : ''}
    </button>`).join('')}`
  blockMenu.hidden = false
  trigger.setAttribute('aria-expanded', 'true')
}

blockType.addEventListener('click', () => toggleBlockMenu('convert', blockType))
blockAdd.addEventListener('click', () => toggleBlockMenu('add', blockAdd))
blockTools.addEventListener('pointerdown', event => {
  if (event.target.closest('button') && document.activeElement === activeField) event.preventDefault()
})
blockMenu.addEventListener('click', event => {
  const option = event.target.closest('[data-block-type]')
  if (!option) return
  const type = option.dataset.blockType
  let block = activeField.closest('.document-block')
  if (menuMode === 'add') {
    const next = document.createElement('div')
    next.className = 'document-block'
    next.innerHTML = '<div class="block-text"></div>'
    block.after(next)
    block = next
    activeField = editBlock(block)
  }
  block.dataset.type = type
  closeBlockMenu()
  selectField(activeField)
  activeField.focus()
  resizeField(activeField)
})
documentView.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || blockMenu.hidden) return
  closeBlockMenu()
  activeField.focus()
})
document.addEventListener('click', event => {
  if (!blockTools.contains(event.target)) closeBlockMenu()
})
paper.addEventListener('focusin', event => {
  if (event.target.matches('[data-field="block"]')) selectField(event.target)
})
paper.addEventListener('input', event => {
  if (event.target.matches('textarea')) resizeField(event.target)
})
paper.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing && event.target.id === 'page-title-input') {
    event.preventDefault()
    paper.querySelector('[data-field="block"]').focus()
  }
})
edit.addEventListener('click', () => {
  if (documentView.dataset.editing) finishEdit()
  else beginEdit()
})

back.addEventListener('click', () => {
  finishEdit()
  documentView.hidden = true
  homeView.hidden = false
  const target = returnFocus?.dataset.open
  renderHome()
  const matchingButton = target && [...homeView.querySelectorAll('[data-open]')].find(button => button.dataset.open === target)
  const fallback = taskMain.hidden ? homeView.querySelector('.resume-card') : taskSourceTrigger
  const focusTarget = returnFocus?.isConnected ? returnFocus : matchingButton || fallback
  focusTarget.focus()
})

function showPreview(key, trigger) {
  const doc = documents.find(item => item.id === key)
  if (doc) {
    openDocument(doc, trigger)
    return
  }
  if (key === 'tasks' || key === 'home') {
    showHomeTab(key)
    return
  }
  const setting = settingEntries.find(([id]) => id === key)
  const preview = previews[key] ?? { title: setting[2], content: () => `<p>${setting[3]}</p><p class="hint">این بخش در نسخهٔ اصلی نِویس تنظیم می‌شود.</p>` }
  if (key === 'settings') sheetParent = 'workspace'
  else if (setting) sheetParent = 'settings'
  else if (trigger?.closest('.workspace-links') && workspaceLinks.some(([target]) => target === key)) sheetParent = 'workspace'
  else sheetParent = undefined
  document.querySelector('.workspace').setAttribute('aria-expanded', String(key === 'workspace'))
  dialog.classList.toggle('workspace-menu', key === 'workspace')
  dialog.classList.toggle('settings-screen', key === 'settings' || Boolean(setting))
  sheetBack.hidden = !sheetParent
  heading.textContent = translate(preview.title)
  body.innerHTML = preview.content()
  localize(body)
  if (key === 'new') body.querySelector('textarea').value = draft
  if (!dialog.open) {
    opener = trigger
    dialog.showModal()
  }
  const focusTarget = body.querySelector('textarea, input[type="search"]') ?? (key === 'workspace' || key === 'settings' || setting ? heading : sheetClose)
  focusTarget.focus()
}

document.addEventListener('click', (event) => {
  const source = event.target.closest('[data-task-source]')
  if (source) openTaskSource(source.dataset.taskSource)
  const trigger = event.target.closest('[data-open]')
  if (trigger) showPreview(trigger.dataset.open, trigger)
})
sheetBack.addEventListener('click', () => showPreview(sheetParent))
dialog.addEventListener('click', event => {
  if (event.target !== dialog || !dialog.classList.contains('workspace-menu')) return
  const bounds = dialog.getBoundingClientRect()
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close()
})
dialog.addEventListener('close', () => {
  document.querySelector('.workspace').setAttribute('aria-expanded', 'false')
  if (documentView.hidden) opener?.focus()
})
document.addEventListener('change', (event) => {
  if (!event.target.matches('[data-task]')) return
  const index = Number(event.target.dataset.task)
  const checked = event.target.checked
  tasks[index].checked = checked
  renderTasks()
  const details = taskMain.querySelector('.task-completed')
  if (checked && !details.open) details.querySelector('summary').focus()
  else taskMain.querySelector(`#task-${index}`).focus()
})
body.addEventListener('input', (event) => {
  if (event.target.id === 'draft') draft = event.target.value
  if (event.target.id === 'search') {
    const query = event.target.value.trim().replaceAll('ي', 'ی').replaceAll('ك', 'ک')
    const matches = documents.filter(doc => pageDetails(doc).title.toLowerCase().includes(query.toLowerCase()))
    const results = body.querySelector('#results')
    results.innerHTML = matches.length ? documentsList(matches) : '<p>صفحه‌ای پیدا نشد.</p>'
    localize(results)
  }
})

function resizeEditorViewport() {
  const viewport = window.visualViewport
  if (!viewport || viewport.scale !== 1) {
    document.documentElement.style.removeProperty('--editor-height')
    document.documentElement.style.removeProperty('--editor-menu-height')
    return
  }
  document.documentElement.style.setProperty('--editor-height', `${viewport.height}px`)
  document.documentElement.style.setProperty('--editor-menu-height', `${Math.round(viewport.height * 0.55)}px`)
}

window.visualViewport?.addEventListener('resize', resizeEditorViewport)
resizeEditorViewport()

const initialDocument = documents.find(doc => doc.id === new URLSearchParams(location.search).get('page'))
if (initialDocument) {
  openDocument(initialDocument)
  const mode = new URLSearchParams(location.search).get('mode')
  if (mode === 'edit' || mode === 'blocks') beginEdit({ focusText: false })
  if (mode === 'blocks') toggleBlockMenu('convert', blockType)
}

const initialMenu = new URLSearchParams(location.search).get('menu')
if (!initialDocument && (initialMenu === 'workspace' || initialMenu === 'settings')) {
  showPreview(initialMenu, document.querySelector('.workspace'))
}

if (!initialDocument && new URLSearchParams(location.search).get('screen') === 'tasks') showHomeTab('tasks')
