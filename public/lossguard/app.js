'use strict';

const TYPES = {
  duplicate: ['Duplicate payment', '#007f73'],
  price: ['Unusual purchase price', '#32927e'],
  discount: ['Excess discount', '#417d9d'],
  stock: ['Stock mismatch', '#69568e'],
  overpayment: ['Payment over approval', '#a46a36'],
  credit: ['Unclaimed supplier credit', '#8a7e39'],
};
const STATUSES = ['Review', 'Assigned', 'Tracking', 'Recovered', 'Dismissed'];
const PAGE_SIZE = 8;
const $ = (selector) => document.querySelector(selector);
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const when = new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' });
const money = (value) => `৳${number.format(value / 100)}`;
const formatDate = (value) => when.format(new Date(value));
const state = { demo: true, sandbox: false, data: null, example: null, page: 0 };
const SANDBOX_KEY = 'lossguard-demo-cases';
let noticeTimer;

function node(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key === 'class') element.className = value;
    else if (key === 'click') element.addEventListener('click', value);
    else element.setAttribute(key, value);
  }
  element.append(...children);
  return element;
}

async function api(path, method = 'GET', body) {
  const headers = body !== undefined ? { 'Content-Type': 'application/json' } : {};
  const response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Request failed (${response.status}).`), { status: response.status });
  return data;
}

function notify(message, isError = false) {
  const notice = $('#notice');
  notice.textContent = message;
  notice.classList.toggle('error', isError);
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, isError ? 9500 : 5500);
}

function severityText(level) {
  return level === 'Clear' ? 'No open exposure' : `${level} open exposure`;
}

function showOverview() {
  const { totals, cases } = state.data;
  const tiles = [
    ['Potential exposure', money(totals.exposure), 'Across all active and verified cases', 'exposure'],
    ['Leak types flagged', `${totals.types} of ${Object.keys(TYPES).length}`, 'Detection categories', 'types'],
    ['Open cases', String(totals.open), `${money(totals.outstanding)} outstanding`, 'open'],
    ['Recovered', money(totals.recovered), 'Recorded across case activity', 'recovered'],
  ];
  $('#metrics').replaceChildren(...tiles.map(([label, value, caption, kind]) => node('article', { class: `metric ${kind}` },
    node('span', { class: 'metric-label' }, label), node('strong', {}, value), node('span', { class: 'metric-caption' }, caption))));
  const severity = $('#severity');
  severity.textContent = severityText(totals.level);
  severity.className = `severity ${totals.level.toLowerCase()}`;

  const amounts = Object.entries(TYPES).map(([key, [label, color]]) => {
    const value = cases.filter((item) => item.type === key && item.status !== 'Dismissed')
      .reduce((sum, item) => sum + item.exposure, 0);
    return { key, label, color, value };
  });
  const largest = Math.max(1, ...amounts.map(({ value }) => value));
  $('#breakdown').replaceChildren(...amounts.map(({ key, label, color, value }) => {
    const track = node('span', { class: 'bar-track', 'aria-hidden': 'true' });
    const bar = node('span', { class: 'bar-fill' });
    bar.style.backgroundColor = color;
    bar.style.width = `${(100 * value) / largest}%`;
    track.append(bar);
    return node('button', { type: 'button', class: 'breakdown-row', click: () => {
      $('#type').value = key;
      $('#status').value = '';
      $('#query').value = '';
      state.page = 0;
      showCases();
      location.hash = 'cases';
      $('#type').focus({ preventScroll: true });
    } }, node('span', { class: 'category' }, label), track, node('strong', {}, money(value)));
  }));
}

function pill(status) {
  return node('span', { class: `status ${status.toLowerCase()}` }, status);
}

function showCases() {
  if (!state.data) return;
  const query = $('#query').value.trim().toLowerCase();
  const type = $('#type').value;
  const status = $('#status').value;
  const filtered = state.data.cases.filter((item) =>
    (!type || item.type === type) && (!status || item.status === status) &&
    (!query || `${item.code} ${item.title} ${item.owner}`.toLowerCase().includes(query)));
  state.page = Math.min(state.page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const offset = state.page * PAGE_SIZE;
  $('#case-rows').replaceChildren(...filtered.slice(offset, offset + PAGE_SIZE).map((item) => {
    const [label, color] = TYPES[item.type];
    const dot = node('span', { class: 'type-dot', 'aria-hidden': 'true' });
    dot.style.backgroundColor = color;
    const title = node('button', { type: 'button', class: 'case-link', click: () => openCase(item.id) },
      item.title, node('small', {}, item.sample ? `${item.code} · Sample` : item.code));
    return node('tr', {}, node('th', { scope: 'row' }, title), node('td', {}, dot, label),
      node('td', { class: 'numeric' }, money(item.exposure)),
      node('td', { class: 'numeric' }, money(item.recovered)),
      node('td', {}, `${item.evidenceCount} ${item.evidenceCount === 1 ? 'row' : 'rows'}`),
      node('td', {}, item.owner), node('td', {}, pill(item.status)));
  }));
  if (!filtered.length) {
    const message = state.data.cases.length ? 'No cases match these filters.' : 'No cases flagged yet. Import a spreadsheet to run your first scan.';
    $('#case-rows').append(node('tr', {}, node('td', { colspan: '7', class: 'empty' }, message)));
  }
  const previous = node('button', { type: 'button', class: 'button secondary', click: () => { state.page--; showCases(); $('#previous').focus(); }, id: 'previous' }, 'Previous');
  const next = node('button', { type: 'button', class: 'button secondary', click: () => { state.page++; showCases(); $('#next').focus(); }, id: 'next' }, 'Next');
  previous.disabled = offset === 0;
  next.disabled = offset + PAGE_SIZE >= filtered.length;
  $('#pagination').replaceChildren(
    node('span', {}, filtered.length ? `Showing ${offset + 1}–${Math.min(offset + PAGE_SIZE, filtered.length)} of ${filtered.length} cases` : '0 cases'),
    node('div', { class: 'page-actions' }, previous, next)
  );
}

function showImports() {
  $('#scan').hidden = state.demo || !state.data.imports.length;
  const list = $('#import-list');
  if (!state.data.imports.length) {
    list.replaceChildren(node('p', { class: 'empty' }, 'No files imported yet.'));
    return;
  }
  list.replaceChildren(...state.data.imports.map((entry) => node('div', { class: 'import-entry' },
    node('div', {}, node('strong', {}, entry.filename), node('small', {}, formatDate(entry.imported_at))),
    node('span', {}, `${entry.added} added · ${entry.skipped} skipped · ${entry.flagged} cases flagged`))));
}

function render(data, demo) {
  state.data = data;
  state.demo = demo;
  $('#mode').textContent = state.sandbox ? 'Fictional sample data · demo session' : 'Fictional sample data';
  $('#mode').hidden = !demo;
  $('#sample-workspace').hidden = demo || !data.cases.some((item) => item.sample);
  $('#switch').textContent = demo ? 'Open workspace' : 'View demo';
  $('#switch').disabled = false;
  const demoButton = $('#demo-sign-in');
  demoButton.hidden = !demo || !state.example.demoEnabled;
  demoButton.textContent = state.sandbox ? 'End demo' : 'Sign in to demo';
  showOverview();
  showCases();
  showImports();
}

function resetFilters() {
  $('.filters').reset();
  state.page = 0;
}

async function openWorkspace() {
  const button = $('#switch');
  button.disabled = true;
  try {
    const session = await api('/api/session');
    if (session.mode === 'locked') throw new Error('Workspace sign-in is unavailable. Ask your administrator to configure access.');
    if (session.authenticated) {
      const data = await api('/api/lossguard');
      resetFilters();
      render(data, false);
      if (state.importAfterLogin) openImport();
      state.importAfterLogin = false;
      return;
    }
    $('#login-form').reset();
    $('#username-label').hidden = !session.usernameRequired;
    $('#username').required = session.usernameRequired;
    $('#login-error').textContent = '';
    $('#login-dialog').showModal();
  } catch (error) {
    state.importAfterLogin = false;
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function openImport() {
  $('#import-error').textContent = '';
  $('#import-form').reset();
  $('#import-form').hidden = state.demo;
  $('#import-auth').hidden = !state.demo;
  $('#import-dialog').showModal();
}

const EVIDENCE_LABELS = {
  date: 'Date', vendor: 'Supplier', invoice: 'Invoice / credit reference', item: 'Item', location: 'Location',
  amount: 'Amount', approved: 'Approved amount', unitPrice: 'Unit price', benchmark: 'Benchmark unit price',
  quantity: 'Quantity', discount: 'Discount', approvedDiscount: 'Approved discount', expected: 'Expected quantity',
  counted: 'Counted quantity', unitCost: 'Unit cost', claimed: 'Claimed amount', due: 'Due date',
};
const AMOUNTS = ['amount', 'approved', 'unitPrice', 'benchmark', 'unitCost', 'claimed'];
const PERCENTAGES = ['discount', 'approvedDiscount'];
const QUANTITIES = ['quantity', 'expected', 'counted'];

function evidenceDetails(entry) {
  const { row, source } = entry;
  const values = node('dl', { class: 'evidence-values' });
  for (const [key, label] of Object.entries(EVIDENCE_LABELS)) {
    const value = row[key];
    if (value == null) continue;
    let display = String(value);
    if (AMOUNTS.includes(key)) display = money(value);
    if (PERCENTAGES.includes(key)) display = `${number.format(value / 100)}%`;
    if (QUANTITIES.includes(key)) display = String(value / 1000);
    values.append(node('div', {}, node('dt', {}, label), node('dd', {}, display)));
  }
  return node('details', { class: 'evidence-row' }, node('summary', {}, row.recordId,
    node('small', {}, `${source.filename} · row ${source.line}`)), values);
}

function sandboxData(cases) {
  const included = cases.filter(({ status }) => status !== 'Dismissed');
  const active = included.filter(({ status }) => status !== 'Recovered');
  const exposure = included.reduce((sum, item) => sum + item.exposure, 0);
  const recovered = included.reduce((sum, item) => sum + item.recovered, 0);
  const outstanding = active.reduce((sum, item) => sum + item.exposure - item.recovered, 0);
  const level = outstanding >= 100_000_000 ? 'High' : outstanding >= 10_000_000 ? 'Elevated' : outstanding > 0 ? 'Low' : 'Clear';
  return {
    ...state.example, cases,
    totals: { exposure, recovered, outstanding, open: active.length, level, types: new Set(included.map(({ type }) => type)).size },
  };
}

function showDemo() {
  let cases = state.example.cases;
  if (state.sandbox) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SANDBOX_KEY));
      if (Array.isArray(saved)) cases = saved;
    } catch {
      // The demo also works in browsers that disable session storage.
    }
  }
  render(sandboxData(cases), true);
}

function saveDemoCase(item, fields) {
  const owner = fields.owner.trim();
  const note = fields.note.trim();
  const status = fields.status;
  const recovered = Math.round(Number(fields.recovered) * 100);
  if (!owner || !STATUSES.includes(status) || !Number.isSafeInteger(recovered) || recovered < 0 ||
      recovered > item.exposure || (status === 'Dismissed' && recovered) || (status === 'Recovered' && !recovered)) {
    throw new Error('Enter an owner and a valid recovery amount for the selected status.');
  }
  const updated = { owner, status, recovered };
  const changes = Object.entries(updated).filter(([field, value]) => item[field] !== value)
    .map(([field, value]) => ({ field, from: item[field], to: value }));
  if (!changes.length && !note) return item;
  if (!note && (recovered !== item.recovered || (status !== item.status && ['Recovered', 'Dismissed'].includes(status)))) {
    throw new Error('Add a note when recording recovery or closing the case.');
  }
  const event = { kind: changes.length ? 'Case updated' : 'Note added', note, actor: 'Demo user', at: new Date().toISOString(), changes };
  const saved = { ...item, ...updated, history: [...item.history, event] };
  const cases = state.data.cases.map((entry) => entry.id === item.id ? saved : entry);
  try { sessionStorage.setItem(SANDBOX_KEY, JSON.stringify(cases)); } catch { /* Keep changes in memory. */ }
  render(sandboxData(cases), true);
  return saved;
}

function caseForm(item) {
  const form = node('form', { class: 'case-form' });
  const owner = node('input', { name: 'owner', required: '', maxlength: '120', value: item.owner });
  const status = node('select', { name: 'status' }, ...STATUSES.map((label) => node('option', { value: label }, label)));
  status.value = item.status;
  const recovered = node('input', { name: 'recovered', type: 'number', min: '0', max: item.exposure / 100, step: '0.01', required: '', value: item.recovered / 100 });
  const note = node('textarea', { name: 'note', rows: '3', maxlength: '1000', placeholder: 'Add an evidence or recovery note' });
  const message = node('p', { class: 'form-error', role: 'alert' });
  const submit = node('button', { class: 'button primary', type: 'submit' }, 'Save case');
  form.append(node('div', { class: 'case-fields' },
    node('label', {}, 'Owner', owner), node('label', {}, 'Status', status), node('label', {}, 'Recovered amount (BDT)', recovered)),
    node('label', {}, 'Activity note', note), message, submit);
  form.addEventListener('submit', async (evt) => {
    evt.preventDefault();
    submit.disabled = true;
    message.textContent = '';
    try {
      const updates = Object.fromEntries(new FormData(form));
      if (state.demo && state.sandbox) {
        renderCase(saveDemoCase(item, updates));
        notify('Demo case saved in this tab.');
        return;
      }
      const saved = await api(`/api/lossguard/cases/${item.id}`, 'PATCH', { ...updates, revision: item.revision });
      renderCase(saved);
      notify('Case saved.');
      await refreshWorkspace();
    } catch (error) {
      message.textContent = error.status === 409 ? 'This case changed. Close and reopen it before saving.' : error.message;
      if (!message.isConnected) notify(error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

function renderCase(item) {
  const timeline = item.history.slice().reverse().map((entry) => {
    const details = entry.changes.map(({ field, from, to }) => field === 'recovered'
      ? `Recovered: ${money(from)} → ${money(to)}`
      : `${field[0].toUpperCase() + field.slice(1)}: ${from} → ${to}`);
    const activity = node('li', {}, node('strong', {}, entry.kind),
      node('small', {}, `${entry.actor} · ${formatDate(entry.at)}`));
    for (const change of details) activity.append(node('p', {}, change));
    if (entry.note) activity.append(node('p', {}, entry.note));
    return activity;
  });
  const close = node('button', { class: 'button icon close', type: 'button', 'aria-label': 'Close case', click: () => $('#case-dialog').close() }, '×');
  $('#case-detail').replaceChildren(
    node('header', { class: 'drawer-header' }, node('div', {}, node('p', { class: 'case-meta' },
      `${item.code} · ${TYPES[item.type][0]}${item.evidence.some(({ source }) => source.sample) ? ' · Sample' : ''}`),
      node('h2', { id: 'case-title' }, item.title)), close),
    node('div', { class: 'drawer-content' },
      node('div', { class: 'case-overview' }, pill(item.status), node('span', {}, `Owner · ${item.owner}`)),
      node('div', { class: 'case-amounts' }, node('div', {}, node('small', {}, 'Potential exposure'), node('strong', {}, money(item.exposure))),
        node('div', {}, node('small', {}, 'Recovered'), node('strong', {}, money(item.recovered)))),
      node('section', { class: 'drawer-section' }, node('h3', {}, 'Why this was flagged'), node('p', {}, item.explanation)),
      node('section', { class: 'drawer-section' }, node('h3', {}, 'Source evidence'), ...item.evidence.map(evidenceDetails)),
      state.demo && !state.sandbox ? node('p', { class: 'demo-note' }, 'Sign in to the demo to assign cases, record recovery and add notes.') :
        node('section', { class: 'drawer-section' }, node('h3', {}, 'Update case'), caseForm(item)),
      node('section', { class: 'drawer-section' }, node('h3', {}, 'Activity trail'), node('ol', { class: 'timeline' }, ...timeline))
    )
  );
}

async function openCase(id) {
  try {
    const item = state.demo ? state.data.cases.find((entry) => entry.id === id) : await api(`/api/lossguard/cases/${id}`);
    renderCase(item);
    if (!$('#case-dialog').open) $('#case-dialog').showModal();
  } catch (error) {
    notify(error.message, true);
  }
}

async function refreshWorkspace() {
  render(await api('/api/lossguard'), false);
}

function download(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  node('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('#type').append(...Object.entries(TYPES).map(([value, [label]]) => node('option', { value }, label)));
$('#status').append(...STATUSES.map((label) => node('option', { value: label }, label)));
$('.filters').addEventListener('submit', (event) => event.preventDefault());
$('.filters').addEventListener('input', () => { state.page = 0; showCases(); });
window.addEventListener('hashchange', () => {
  const active = location.hash.slice(1) || 'overview';
  for (const link of document.querySelectorAll('[data-section]')) {
    if (link.dataset.section === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
});
for (const button of document.querySelectorAll('[data-import]')) button.addEventListener('click', openImport);
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
$('#template').addEventListener('click', () => download(state.example.template, 'lossguard-template.csv'));
$('#sample').addEventListener('click', () => download(state.example.csv, 'lossguard-sample.csv'));
const workspaceMenu = $('#workspace-menu');
const workspaceSummary = workspaceMenu.querySelector('summary');
workspaceMenu.addEventListener('click', (event) => {
  if (event.target.closest('.workspace-menu-panel button')) {
    workspaceMenu.open = false;
    workspaceSummary.focus({ preventScroll: true });
  }
});
document.addEventListener('click', (event) => {
  if (workspaceMenu.open && !workspaceMenu.contains(event.target)) workspaceMenu.open = false;
});
workspaceMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && workspaceMenu.open) {
    workspaceMenu.open = false;
    workspaceSummary.focus({ preventScroll: true });
  }
});
$('#switch').addEventListener('click', () => {
  if (state.demo) {
    void openWorkspace();
  } else {
    resetFilters();
    showDemo();
  }
});
$('#demo-sign-in').addEventListener('click', async (evt) => {
  if (!state.sandbox) {
    $('#demo-login-form').reset();
    $('#demo-login-error').textContent = '';
    $('#demo-login-dialog').showModal();
    return;
  }
  const button = evt.currentTarget;
  button.disabled = true;
  try {
    await api('/api/lossguard/demo/logout', 'POST', {});
    state.sandbox = false;
    try { sessionStorage.removeItem(SANDBOX_KEY); } catch { /* No saved changes to clear. */ }
    resetFilters();
    showDemo();
  } catch (error) {
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
});
$('#demo-login-form').addEventListener('submit', async (evt) => {
  evt.preventDefault();
  const button = evt.submitter;
  button.disabled = true;
  $('#demo-login-error').textContent = '';
  try {
    await api('/api/lossguard/demo/login', 'POST', Object.fromEntries(new FormData(evt.currentTarget)));
    state.sandbox = true;
    $('#demo-login-dialog').close();
    showDemo();
  } catch (error) {
    $('#demo-login-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
$('#import-sign-in').addEventListener('click', () => {
  $('#import-dialog').close();
  state.importAfterLogin = true;
  void openWorkspace();
});
$('#login-dialog').addEventListener('close', () => { state.importAfterLogin = false; });
$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  $('#login-error').textContent = '';
  try {
    await api('/api/login', 'POST', Object.fromEntries(new FormData(event.currentTarget)));
    const data = await api('/api/lossguard');
    const openUpload = state.importAfterLogin;
    $('#login-dialog').close();
    resetFilters();
    render(data, false);
    if (openUpload) openImport();
  } catch (error) {
    $('#login-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
$('#import-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#upload-submit');
  const file = event.currentTarget.elements.file.files[0];
  if (!file) return;
  $('#import-error').textContent = '';
  if (file.size > 700000) {
    $('#import-error').textContent = 'Choose a file up to 700 KB.';
    return;
  }
  button.disabled = true;
  button.textContent = 'Scanning…';
  try {
    const content = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(new Error('Could not read the selected file.'));
      reader.readAsDataURL(file);
    });
    const result = await api('/api/lossguard/import', 'POST', { filename: file.name, content });
    $('#import-dialog').close();
    resetFilters();
    notify(`Scan complete. ${result.added} rows added, ${result.skipped} skipped and ${result.flagged} new cases flagged.`);
    await refreshWorkspace();
    location.hash = result.flagged ? 'cases' : 'imports';
  } catch (error) {
    if ($('#import-dialog').open) $('#import-error').textContent = error.message;
    else notify(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'Upload and scan';
  }
});
$('#scan').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const result = await api('/api/lossguard/scan', 'POST', {});
    await refreshWorkspace();
    notify(`Scan complete. ${result.flagged} new cases flagged.`);
  } catch (error) {
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
});

async function start() {
  try {
    state.example = await api('/api/lossguard/demo');
    state.sandbox = state.example.demoAuthenticated;
    showDemo();
    window.dispatchEvent(new Event('hashchange'));
  } catch (error) {
    notify(error.message, true);
  }
}
void start();
