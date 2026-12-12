'use strict';

const BASE = '/api/lossguard/enterprise';
const STATUSES = { new: 'New', investigating: 'Investigating', confirmed: 'Confirmed', pending: 'Awaiting approval',
  partial: 'Partially recovered', recovered: 'Recovered', dismissed: 'Dismissed' };
const CATEGORIES = { invoice: 'Supplier invoice', bank: 'Bank reconciliation', credit: 'Supplier credit' };
const ACTIONS = {
  assign: 'Assign or update owner', confirm: 'Confirm loss', submit_recovery: 'Request recovery approval',
  submit_dismissal: 'Request dismissal', approve: 'Approve decision', reject: 'Reject request',
};
const number = new Intl.NumberFormat('en-IN');
const dayTime = new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' });
const $ = (query) => document.querySelector(query);
const state = { session: null, sample: null, companies: [], offset: 0, filters: {}, data: null, loading: 0 };
let noticeTimer;

function el(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'click') element.addEventListener('click', value);
    else element.setAttribute(key, value);
  }
  element.append(...children);
  return element;
}

async function api(path, body) {
  const resp = await fetch(BASE + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const response = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(response.error || `Request failed (${resp.status}).`);
  return response;
}

function message(text, error = false) {
  const notice = $('#notice');
  notice.textContent = text;
  notice.classList.toggle('error', error);
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, error ? 9000 : 5000);
}

function money(amount, currency) {
  const units = state.session?.currencies?.[currency] ?? state.sample?.currencies?.[currency] ?? 2;
  const divisor = 10n ** BigInt(units);
  const value = BigInt(amount);
  const remainder = value % divisor;
  const prefix = currency === 'BDT' ? '৳' : currency + ' ';
  return prefix + number.format(value / divisor) + (remainder ? '.' + String(remainder).padStart(units, '0') : '');
}

const time = (date) => date ? dayTime.format(new Date(date)) : 'No sync yet';
const companyName = (id) => state.companies.find((item) => item.id === id)?.name || id;
const roles = (id) => state.companies.find((item) => item.id === id)?.roles || [];
const companyPath = (company) => '/company/' + encodeURIComponent(company);
const casePath = (company, id) => companyPath(company) + '/case/' + encodeURIComponent(id);

function groups(rows, groupedBy) {
  const totals = new Map();
  for (const item of rows) {
    const key = groupedBy(item);
    const sum = totals.get(key) || { currency: item.currency, exposure: 0n, confirmed: 0n, recovered: 0n, open: 0, cases: 0 };
    for (const field of ['exposure', 'confirmed', 'recovered']) sum[field] += BigInt(item[field]);
    sum.open += item.open;
    sum.cases += item.cases;
    totals.set(key, sum);
  }
  return [...totals.values()];
}

function sampleReport() {
  const { company, category, status, from, to } = state.filters;
  const cases = state.sample.cases.filter((item) => (!company || item.company === company) &&
    (!category || item.category === category) && (!status || item.status === status) &&
    (!from || item.detectedOn >= from) && (!to || item.detectedOn <= to));
  const counts = [];
  for (const business of state.companies) {
    const rows = cases.filter((item) => item.company === business.id);
    if (!rows.length) continue;
    const exposure = rows.reduce((amount, item) => amount + BigInt(item.exposure), 0n);
    counts.push({ company: business.id, currency: 'BDT', exposure: String(exposure), confirmed: '0', recovered: '0', open: rows.length, cases: rows.length });
  }
  return { counts, cases };
}

function chart(counts) {
  const totals = groups(counts, (item) => item.currency);
  const overdue = counts.reduce((sum, row) => sum + (row.overdue || 0), 0);
  const tiles = [
    ['Potential exposure', 'exposure', 'Open findings with reviewable evidence'],
    ['Confirmed loss', 'confirmed', 'Reviewed case amounts'],
    ['Verified recovery', 'recovered', 'Approved, evidence-linked recovery'],
    ['Open cases', null, overdue ? `${overdue} past their due date` : 'Cases awaiting work or approval'],
  ];
  $('#group-metrics').replaceChildren(...tiles.map(([label, field, note]) => {
    const amounts = field ? totals.map((sum) => money(sum[field], sum.currency)) : [String(totals.reduce((sum, row) => sum + row.open, 0))];
    return el('article', { class: 'metric' + (field === 'exposure' ? ' exposure' : '') },
      el('span', { class: 'metric-label' }, label),
      ...((amounts.length ? amounts : ['—']).map((amount) => el('strong', {}, amount))),
      el('span', { class: 'metric-caption' }, note));
  }));
  $('#group-rows').replaceChildren(...counts.map((item) => el('tr', {},
    el('th', { scope: 'row' }, companyName(item.company)), el('td', { class: 'numeric' }, money(item.exposure, item.currency)),
    el('td', { class: 'numeric' }, money(item.confirmed, item.currency)), el('td', { class: 'numeric' }, money(item.recovered, item.currency)),
    el('td', {}, String(item.open)))));
  if (!counts.length) empty('#group-rows', 5, 'No transactions match these filters.');
}

function empty(selector, cols, text) {
  $(selector).append(el('tr', {}, el('td', { colspan: String(cols), class: 'empty' }, text)));
}

function queue(cases, counts) {
  $('#case-rows').replaceChildren(...cases.map((item) => el('tr', {},
    el('th', { scope: 'row' }, el('button', { type: 'button', class: 'case-link', click: () => openCase(item.company, item.id) },
      item.title, el('small', {}, item.needsReview ? 'Evidence changed · review needed' : item.ruleVersion))),
    el('td', {}, companyName(item.company)), el('td', {}, CATEGORIES[item.category]), el('td', { class: 'numeric' }, money(item.exposure, item.currency)),
    el('td', {}, item.owner || 'Unassigned'), el('td', {}, badge(item.status)))));
  if (!cases.length) empty('#case-rows', 6, 'No cases match these filters.');
  const count = counts.reduce((amount, row) => amount + row.cases, 0);
  $('#group-pagination').hidden = !state.session.authenticated || count <= 100;
  $('#previous').disabled = !state.offset;
  $('#next').disabled = state.offset + 100 >= count;
  $('#page-range').textContent = `Showing ${state.offset + 1}–${Math.min(count, state.offset + 100)} of ${count}`;
}

function badge(status) {
  return el('span', { class: 'status ' + status }, STATUSES[status]);
}

async function refresh() {
  const serial = ++state.loading;
  try {
    const query = new URLSearchParams({ ...state.filters, offset: String(state.offset) });
    const data = state.session.authenticated ? await api('/report?' + query) : sampleReport();
    if (serial !== state.loading) return;
    state.data = data;
    chart(data.counts);
    queue(data.cases, data.counts);
    await sources(serial);
  } catch (error) {
    if (serial === state.loading) message(error.message, true);
  }
}

function download(name, csv) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function actionButton(label, call, success) {
  const button = el('button', { type: 'button', class: 'button secondary', click: async () => {
    button.disabled = true;
    try {
      const result = await call();
      if (success) message(success(result));
      await refresh();
    } catch (error) { message(error.message, true); }
    finally { button.disabled = false; }
  } }, label);
  return button;
}

function sampleSources(container) {
  const company = state.filters.company;
  const companies = state.companies.filter((item) => !company || item.id === company);
  container.replaceChildren(...companies.map((item) => el('div', { class: 'import-entry' },
    el('div', {}, el('strong', {}, item.name), el('small', {}, `${state.sample.records[item.id].length} fictional source records`)),
    el('button', { type: 'button', class: 'button secondary', click: () => download(item.id + '.csv', state.sample.downloads[item.id]) }, 'Download sample feed'))));
}

async function showRejections(details, company, job) {
  try {
    const rows = await api(companyPath(company) + '/job/' + encodeURIComponent(job.id) + '/rejected');
    details.replaceChildren(el('summary', {}, 'Validation issues'),
      el('ul', {}, ...rows.map((row) => el('li', {}, `Row ${row.row_no} · ${row.reason}`))));
  } catch (error) { message(error.message, true); }
}

function feedJob(company, job, canInvestigate) {
  const summary = job.result?.error || (job.result?.controlTotals ?
    `${job.result.accepted} accepted · ${job.result.repeated} repeated · ${job.result.rejected} rejected` :
    job.result?.evaluated !== undefined ? `${job.result.evaluated} checked · ${job.result.matched} matches · ${job.result.added} new cases · ${job.result.revised} refreshed` : `${job.attempts} attempts`);
  const row = el('div', { class: 'import-entry' },
    el('div', {}, el('strong', {}, `${job.source} · ${job.kind} · ${job.state}`), el('small', {}, time(job.finished_at || job.created_at))),
    el('span', { class: job.result?.error ? 'feed-error' : '' }, summary));
  if (job.result?.rejected && canInvestigate) {
    const details = el('details', { class: 'job-detail' }, el('summary', {}, 'Validation issues'));
    details.addEventListener('toggle', () => { if (details.open && details.children.length === 1) void showRejections(details, company, job); });
    row.append(details);
  }
  if (job.result?.controlTotals?.length) {
    row.append(el('details', { class: 'job-detail' }, el('summary', {}, 'Accepted revision totals'),
      el('ul', {}, ...job.result.controlTotals.map((total) => el('li', {},
        `${total.month} · ${total.kind} · ${total.rows} records · ${money(total.amount, total.currency)}`)))));
  }
  if (job.state === 'failed' && roles(company).includes('admin')) {
    row.append(actionButton('Retry job', () => api(companyPath(company) + '/job/' + encodeURIComponent(job.id) + '/retry', {}),
      () => 'Job requeued.'));
  }
  return row;
}

function uploadForm(company) {
  const file = el('input', { type: 'file', accept: '.csv,.xlsx', required: '', 'aria-label': 'Select a CSV or Excel file' });
  const submit = el('button', { type: 'submit', class: 'button secondary' }, 'Queue import');
  const form = el('form', {}, file, submit);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const sheet = file.files[0];
    if (!sheet) return;
    if (sheet.size > 700000) { message('Choose a file up to 700 KB.', true); return; }
    submit.disabled = true;
    try {
      const content = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Could not read the spreadsheet.'));
        reader.readAsDataURL(sheet);
      });
      const result = await api(companyPath(company) + '/import', { filename: sheet.name, content });
      message(result.queued ? 'Import queued.' : 'This file is already in the queue history.');
      await refresh();
    } catch (error) { message(error.message, true); }
    finally { submit.disabled = false; }
  });
  return form;
}

async function sources(serial) {
  const container = $('#feed-content');
  if (!state.session.authenticated) { sampleSources(container); return; }
  const company = state.filters.company;
  if (!company) {
    container.replaceChildren(el('p', { class: 'empty' }, 'Choose a company in the case filters to see its feeds and sync history.'));
    return;
  }
  const data = await api(companyPath(company) + '/sources');
  if (serial !== state.loading) return;
  const scope = roles(company);
  const admin = scope.includes('admin');
  const actions = [];
  if (admin || scope.includes('finance')) actions.push(uploadForm(company));
  if (admin) actions.push(actionButton('Process next job', () => api(companyPath(company) + '/work', {}),
    ({ result }) => result ? result.failed ? 'Job failed. See sync history for details.' : 'Job processed.' : 'No job is ready.'));
  container.replaceChildren(...data.feeds.map((feed) => {
    const health = feed.failure || (feed.stale ? 'Needs attention' : feed.success_at ? 'Up to date' : 'Waiting for data');
    const row = el('div', { class: 'import-entry' },
      el('div', {}, el('strong', {}, feed.name), el('small', {}, `${feed.format.toUpperCase()} · ${time(feed.success_at)}`)),
      el('span', { class: feed.failure || feed.stale ? 'feed-error' : 'feed-state' }, health));
    if (admin && ['json', 'csv'].includes(feed.format)) row.append(actionButton('Queue sync',
      () => api(companyPath(company) + '/source/' + encodeURIComponent(feed.id) + '/sync', {}),
      ({ queued }) => queued ? 'Source sync queued.' : 'A sync is already queued.'));
    return row;
  }));
  if (actions.length) container.append(el('div', { class: 'feed-actions' }, ...actions));
  const inspect = scope.some((role) => ['admin', 'finance', 'reviewer'].includes(role));
  if (data.jobs.length) container.append(el('div', { class: 'section-header' }, el('h3', {}, 'Recent jobs')),
    ...data.jobs.map((job) => feedJob(company, job, inspect)));
}

function input(name, caption, options) {
  return el('label', {}, caption, el('input', { name, ...options }));
}

function caseActions(item) {
  const scope = roles(item.company);
  const edit = scope.some((role) => ['finance', 'reviewer'].includes(role));
  const choices = [];
  if (edit) choices.push('assign');
  if (scope.includes('reviewer') && item.active && !item.pending) choices.push('confirm');
  if (edit && !item.pending && !['dismissed', 'recovered'].includes(item.status)) {
    if (item.confirmed > item.recovered && !item.needsReview && item.settlements.length) choices.push('submit_recovery');
    if (!item.recovered) choices.push('submit_dismissal');
  }
  if (scope.includes('approver') && item.pending) choices.push('approve', 'reject');
  if (!choices.length) return null;
  const form = el('form', { class: 'case-form' });
  const action = el('select', { name: 'action', 'aria-label': 'Action' }, ...choices.map((value) => el('option', { value }, ACTIONS[value])));
  const fields = el('div', { class: 'case-fields' });
  const note = el('textarea', { name: 'note', maxlength: '1500', rows: '3' });
  const feedback = el('p', { class: 'form-error', role: 'alert' });
  const submit = el('button', { type: 'submit', class: 'button primary' }, 'Save action');
  function showFields() {
    const type = action.value;
    fields.replaceChildren();
    note.required = type !== 'assign';
    if (type === 'assign') fields.append(input('owner', 'Owner', { type: 'text', value: item.owner, maxlength: 120, required: '' }),
      input('due', 'Due date', { type: 'date', value: item.due }));
    if (['confirm', 'submit_recovery'].includes(type)) {
      const decimals = state.session.currencies[item.currency] ?? 2;
      const step = 10 ** -decimals;
      fields.append(input('amount', `Amount (${item.currency})`, { type: 'number', min: step, step, required: '' }));
    }
    if (type === 'submit_recovery') {
      fields.append(el('label', {}, 'Settlement evidence', el('select', { name: 'evidence', 'aria-label': 'Settlement evidence', required: '' },
        ...item.settlements.map((row, idx) => el('option', { value: String(idx) }, `${row.reference} · ${money(row.available, item.currency)} available`)))));
    }
  }
  action.addEventListener('change', showFields);
  showFields();
  form.append(el('label', {}, 'Action', action), fields, el('label', {}, 'Decision note', note), feedback, submit);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    feedback.textContent = '';
    const request = Object.fromEntries(new FormData(form));
    if (request.evidence !== undefined) request.evidence = item.settlements[Number(request.evidence)];
    try {
      await api(casePath(item.company, item.id), { ...request, revision: item.revision });
      await openCase(item.company, item.id);
      await refresh();
      message('Case updated.');
    } catch (error) { feedback.textContent = error.message; }
    finally { submit.disabled = false; }
  });
  return form;
}

function evidence(item, reference, index) {
  const details = el('details', { class: 'evidence-row' },
    el('summary', {}, `${reference.kind.toUpperCase()} · ${reference.reference}`,
      el('small', {}, `${reference.date} · ${money(reference.amount, reference.currency)} · v${reference.version}`)));
  details.addEventListener('toggle', async () => {
    if (!details.open || details.children.length > 1) return;
    try {
      const raw = state.session.authenticated
        ? (await api(casePath(item.company, item.id) + '/evidence/' + index)).raw
        : state.sample.records[item.company].find((row) => row.id === reference.id);
      details.append(el('pre', {}, JSON.stringify(raw, null, 2)));
    } catch (error) { details.append(el('p', { class: 'form-error' }, error.message)); }
  });
  return details;
}

function renderCase(item) {
  const close = el('button', { type: 'button', class: 'button icon close', 'aria-label': 'Close case', click: () => $('#case-dialog').close() }, '×');
  const caseAmounts = [['Exposure', item.exposure], ['Confirmed loss', item.confirmed], ['Verified recovery', item.recoveryEvidenceChanged ? 0 : item.recovered]];
  const content = el('div', { class: 'drawer-content' },
    el('div', { class: 'case-overview' }, badge(item.status), el('span', {}, item.owner ? `Owner · ${item.owner}` : 'Unassigned')),
    el('div', { class: 'case-amounts' }, ...caseAmounts.map(([caption, value]) => el('div', {},
      el('small', {}, caption), el('strong', {}, money(value, item.currency))))),
    el('section', { class: 'drawer-section' }, el('h3', {}, 'Why this was flagged'), el('p', {}, `${item.confidence} · Rule ${item.ruleVersion}`),
      el('ul', {}, ...item.issueCodes.map((code) => el('li', {}, code))),
      el('dl', { class: 'evidence-values' }, ...(item.calculations || []).filter(({ amount }) => amount > 0).map(({ label, amount }) =>
        el('div', {}, el('dt', {}, label), el('dd', {}, money(amount, item.currency)))))),
    el('section', { class: 'drawer-section' }, el('h3', {}, 'Source evidence'), ...item.evidence.map((row, idx) => evidence(item, row, idx))));
  if (item.needsReview) content.append(el('p', { class: 'demo-note' }, 'Source evidence changed. Review this case again before approving recovery.'));
  if (item.recoveryEvidenceChanged) content.append(el('p', { class: 'demo-note' },
    `Previously approved recovery of ${money(item.recovered, item.currency)} is on hold because settlement evidence changed.`));
  if (item.pending) {
    const proposal = item.pending;
    content.append(el('div', { class: 'demo-note' },
      proposal.kind === 'recovery' ? `Pending recovery · ${money(proposal.amount, item.currency)}` : 'Pending dismissal',
      el('p', {}, proposal.note)));
  }
  if (state.session.authenticated) {
    const form = caseActions(item);
    if (form) content.append(el('section', { class: 'drawer-section' }, el('h3', {}, 'Case decisions'), form));
    content.append(el('section', { class: 'drawer-section' }, el('h3', {}, 'Activity trail'), el('ol', { class: 'timeline' },
      ...item.history.map((event) => {
        const item = el('li', {}, el('strong', {}, event.verb.replaceAll('.', ' ').replaceAll('_', ' ')),
          el('small', {}, `${event.actor} · ${time(event.at)}`));
        if (event.detail.note) item.append(el('p', {}, event.detail.note));
        return item;
      }))));
  }
  $('#case-detail').replaceChildren(el('header', { class: 'drawer-header' },
    el('div', {}, el('p', { class: 'case-meta' }, companyName(item.company)), el('h2', { id: 'case-title' }, item.title)), close), content);
}

async function openCase(company, id) {
  try {
    const item = state.session.authenticated ? await api(casePath(company, id)) :
      state.sample.cases.find((entry) => entry.company === company && entry.id === id);
    if (!item) throw new Error('Case not found.');
    renderCase(item);
    if (!$('#case-dialog').open) $('#case-dialog').showModal();
  } catch (error) { message(error.message, true); }
}

function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

$('#group-filters').addEventListener('submit', (event) => {
  event.preventDefault();
  state.filters = Object.fromEntries(new FormData(event.currentTarget));
  state.offset = 0;
  void refresh();
});
for (const [target, change] of [['#previous', -100], ['#next', 100]]) {
  $(target).addEventListener('click', () => { state.offset += change; void refresh(); });
}
$('#template').addEventListener('click', () => download('lossguard-group-template.csv', state.session?.template || state.sample?.template || ''));
$('#export').addEventListener('click', async () => {
  try {
    const { counts } = await api('/export', state.filters);
    const headers = ['Company', 'Currency', 'Exposure minor units', 'Confirmed minor units', 'Recovered minor units', 'Open cases'];
    const csv = [headers, ...counts.map((row) => [companyName(row.company), row.currency, row.exposure, row.confirmed, row.recovered, row.open])]
      .map((row) => row.map(csvCell).join(',')).join('\r\n');
    download('lossguard-group-report.csv', csv);
  } catch (error) { message(error.message, true); }
});
$('#sign-out').addEventListener('click', async () => {
  try { await api('/logout', {}); location.reload(); } catch (error) { message(error.message, true); }
});

async function start() {
  try {
    state.session = await api('/session');
    if (!state.session.authenticated) state.sample = await api('/sample');
    state.companies = state.session.authenticated ? state.session.companies : state.sample.companies;
    $('#workspace-mode').textContent = state.session.authenticated ? state.session.name || 'Company workspace' : 'Sample group';
    $('#sample-note').hidden = state.session.authenticated;
    $('#corporate-sign-in').hidden = !state.session.enabled || state.session.authenticated;
    $('#export').hidden = !state.session.authenticated;
    $('#sign-out').hidden = !state.session.authenticated;
    $('#group-filters').elements.company.append(...state.companies.map((company) => el('option', { value: company.id }, company.name)));
    $('#status-filter').append(...Object.entries(STATUSES).map(([id, label]) => el('option', { value: id }, label)));
    await refresh();
  } catch (error) { message(error.message, true); }
}
void start();
