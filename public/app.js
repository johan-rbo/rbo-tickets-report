/* =========================================================
   RBO IT Ticket Dashboard — Frontend Logic
   ========================================================= */

'use strict';

// ─── State ────────────────────────────────────────────────
const state = {
  tasks:      [],
  filtered:   [],
  sortCol:    'created',
  sortDir:    'desc',
  page:       0,
  pageSize:   25,
  charts:     {},
  cardFilter: null,   // quick-filter set by metric card clicks
  activeCard: null,   // id of the currently active metric card
  dateFrom:   null,
  dateTo:     null,
};

// Metric card → filter function mapping
const CARD_FILTERS = {
  'mc-total':      null,
  'mc-open':       t => t.status === 'to do',
  'mc-inprogress': t => ['in progress', 'next in line', 'backlog'].includes(t.status),
  'mc-review':     t => t.status === 'awaiting review',
  'mc-complete':   t => t.statusType === 'closed',
  'mc-unassigned': t => !t.assignees?.length,
};

// ─── Colour helpers ────────────────────────────────────────
const STATUS_BG = {
  'to do':          { bg: 'rgba(211,61,68,0.18)',   text: '#f87171', dot: '#f87171'  },
  'backlog':        { bg: 'rgba(68,102,255,0.18)',  text: '#7b9ef8', dot: '#7b9ef8'  },
  'next in line':   { bg: 'rgba(225,107,22,0.18)',  text: '#f0883e', dot: '#f0883e'  },
  'in progress':    { bg: 'rgba(16,144,224,0.18)',  text: '#58b4f8', dot: '#58b4f8'  },
  'awaiting review':{ bg: 'rgba(0,136,68,0.2)',     text: '#3fb950', dot: '#3fb950'  },
  'complete':       { bg: 'rgba(0,136,68,0.15)',    text: '#3fb950', dot: '#3fb950'  },
};

const PRIORITY_META = {
  'urgent': { color: '#f85149', icon: '⬆⬆', label: 'Urgent' },
  'high':   { color: '#f0883e', icon: '⬆',   label: 'High'   },
  'normal': { color: '#58a6ff', icon: '➡',   label: 'Normal' },
  'low':    { color: '#6e7681', icon: '⬇',   label: 'Low'    },
  'none':   { color: '#6e7681', icon: '—',   label: 'None'   },
};

// Keyword map used to auto-classify tickets when ClickUp tags are absent
const CATEGORY_KEYWORDS = [
  { name: 'Virtual Machines',   kw: ['virtual machine', 'vm', 'vmware', 'hyper-v', 'virtualbox', 'vps'] },
  { name: 'Google Workspace',   kw: ['google sheets', 'spreadsheet', 'google docs', 'google drive', 'google meet', 'gmail', 'google workspace', 'google'] },
  { name: 'Access / Login',     kw: ['login', 'password', 'contraseña', 'credential', "can't log", 'cant log', 'no puedo entrar', 'ingresar', 'sign in', '2fa', 'mfa', 'acceso'] },
  { name: 'Email',              kw: ['email', 'correo', 'outlook', 'inbox', 'spam'] },
  { name: 'Printers',           kw: ['printer', 'printing', 'impresora', 'scanner', 'imprimir'] },
  { name: 'Network / Internet', kw: ['network', 'internet', 'vpn', 'wifi', 'wi-fi', 'connection', 'conectar', 'red', 'dns', 'conexion'] },
  { name: 'Software / Apps',    kw: ['install', 'software', 'application', 'update', 'upgrade', 'instalar', 'programa'] },
  { name: 'Hardware',           kw: ['computer', 'laptop', 'keyboard', 'mouse', 'monitor', 'screen', 'hardware', 'computadora', 'teclado'] },
  { name: 'Permissions',        kw: ['permission', 'permiso', 'permisos', 'role', 'authorization', 'rights', 'access request'] },
  { name: 'Data / Reports',     kw: ['data', 'report', 'reporte', 'export', 'import', 'database', 'datos'] },
];

function categorizeTicket(task) {
  const text = ((task.rawName || '') + ' ' + (task.name || '')).toLowerCase();
  for (const cat of CATEGORY_KEYWORDS) {
    if (cat.kw.some(kw => text.includes(kw))) return cat.name;
  }
  return 'Other';
}

// ─── DOM helpers ─────────────────────────────────────────
const $  = id  => document.getElementById(id);
const $$ = sel => document.querySelector(sel);

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === 'class')   e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v);
  });
  children.forEach(c => {
    if (typeof c === 'string') e.appendChild(document.createTextNode(c));
    else if (c) e.appendChild(c);
  });
  return e;
}

// ─── Date helpers ─────────────────────────────────────────
function relativeTime(ts) {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  if (diff < 60_000)       return 'just now';
  if (diff < 3_600_000)    return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000)   return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  const d = new Date(ts);
  const now = new Date();
  const opts = { month: 'short', day: 'numeric' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-US', opts);
}

function fullDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric'
  });
}

function dueClass(ts, statusType) {
  if (!ts || statusType === 'closed') return 'date-none';
  const diff = ts - Date.now();
  if (diff < 0)               return 'date-overdue';
  if (diff < 2 * 86_400_000)  return 'date-soon';
  return '';
}

// ─── Render helpers ───────────────────────────────────────
function statusBadge(status, color) {
  const meta = STATUS_BG[status?.toLowerCase()] || { bg: 'rgba(139,148,158,0.2)', text: color || '#8b949e', dot: color || '#8b949e' };
  return `<span class="badge" style="background:${meta.bg};color:${meta.text}">
    <span class="badge-dot" style="background:${meta.dot}"></span>${status || 'unknown'}
  </span>`;
}

function priorityBadge(priority) {
  const meta = PRIORITY_META[priority?.toLowerCase()] || PRIORITY_META['none'];
  return `<span class="priority-badge" style="color:${meta.color}">
    <span class="priority-icon">${meta.icon}</span>${meta.label}
  </span>`;
}

function assigneeAvatars(assignees) {
  if (!assignees?.length) return `<span class="assignees-none">Unassigned</span>`;
  const avatarsHtml = assignees.slice(0, 4).map(a =>
    `<span class="avatar" title="${a.name}" style="background:${a.color || '#58a6ff'}">${a.initials}</span>`
  ).join('');
  const extra = assignees.length > 4 ? `<span class="avatar" style="background:#30363d;color:#8b949e">+${assignees.length - 4}</span>` : '';
  return `<div class="assignees">${avatarsHtml}${extra}</div>`;
}

// ─── Fetch data (manual / initial load) ───────────────────
async function fetchTickets(force = false) {
  setLoading(true);
  setError(null);
  try {
    const url = force ? '/api/tickets?force=true' : '/api/tickets';
    const res  = await fetch(url);
    if (!res.ok) throw new Error(`Server error: ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Unknown error');
    ingestData(data);
  } catch (err) {
    setError(err.message);
  } finally {
    setLoading(false);
  }
}

function ingestData(data) {
  state.tasks = data.tasks || [];
  state.page  = 0;
  updateLastUpdated(data.fetchedAt || Date.now());
  populateFilters();
  applyFilters();   // calls renderMetrics + renderCharts internally
}

// ─── Real-time stream ──────────────────────────────────────
function connectStream() {
  const indicator = $('streamIndicator');
  const es = new EventSource('/api/stream');

  es.onopen = () => {
    indicator?.classList.remove('error');
    indicator?.classList.add('connected');
  };

  es.onmessage = e => {
    try {
      const data = JSON.parse(e.data);
      if (data.success) ingestData(data);
    } catch {}
  };

  es.onerror = () => {
    indicator?.classList.remove('connected');
    indicator?.classList.add('error');
    es.close();
    setTimeout(connectStream, 5_000);
  };
}

// ─── Loading / error ──────────────────────────────────────
function setLoading(on) {
  $('loadingOverlay').classList.toggle('hidden', !on);
  const btn = $('btnRefresh');
  btn.classList.toggle('spinning', on);
  btn.disabled = on;
}

function setError(msg) {
  const banner = $('errorBanner');
  if (msg) {
    $('errorText').textContent = msg;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
}

function updateLastUpdated(ts) {
  $('lastUpdated').textContent = `Updated ${relativeTime(ts)}`;
}

// ─── Filters ──────────────────────────────────────────────
function applyFilters() {
  const q       = $('searchInput').value.toLowerCase().trim();
  const status  = $('statusFilter').value;
  const prio    = $('priorityFilter').value;
  const assinee = $('assigneeFilter').value;
  const msFrom  = state.dateFrom ? new Date(state.dateFrom + 'T00:00:00').getTime() : null;
  const msTo    = state.dateTo   ? new Date(state.dateTo   + 'T23:59:59').getTime() : null;

  state.filtered = state.tasks.filter(t => {
    // Quick-filter from metric card click
    if (state.cardFilter && !state.cardFilter(t)) return false;
    if (status && t.status !== status) return false;
    if (prio   && t.priority !== prio)  return false;
    if (assinee === '__unassigned__' && t.assignees.length) return false;
    if (assinee && assinee !== '__unassigned__') {
      if (!t.assignees.some(a => a.name === assinee)) return false;
    }
    if (msFrom && (!t.created || t.created < msFrom)) return false;
    if (msTo   && (!t.created || t.created > msTo))   return false;
    if (q) {
      const haystack = [t.name, t.requester, t.actualRequester, t.status, t.priority,
        ...t.assignees.map(a => a.name), ...t.tags].join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  // Update date filter badge
  const badge    = $('dateResultBadge');
  const clearBtn = $('btnClearDates');
  const card     = $('dateFilterCard');
  if (msFrom || msTo) {
    const n = state.filtered.length;
    badge.textContent = `${n} ticket${n !== 1 ? 's' : ''} found`;
    badge.hidden  = false;
    clearBtn.hidden = false;
    card.classList.add('date-active');
  } else {
    badge.hidden  = true;
    clearBtn.hidden = true;
    card.classList.remove('date-active');
  }

  state.page = 0;
  sortTasks();
  renderTable();
  renderCharts();
  renderMetrics();
}

function setActiveCard(cardId) {
  // Toggle: clicking the same card again clears the filter
  if (state.activeCard === cardId || cardId === 'mc-total') {
    state.cardFilter = null;
    state.activeCard = null;
  } else {
    state.cardFilter = CARD_FILTERS[cardId] || null;
    state.activeCard = cardId;
  }

  // Update highlight on all cards
  Object.keys(CARD_FILTERS).forEach(id => {
    $$(`.metric-card#${id}`)?.classList.toggle('card-active', id === state.activeCard);
  });

  // Clear the sidebar filters when using a card filter
  $('searchInput').value = '';
  $('statusFilter').value = '';
  $('priorityFilter').value = '';
  $('assigneeFilter').value = '';

  state.page = 0;
  applyFilters();

  // Scroll to the tickets table
  document.querySelector('.tickets-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function populateFilters() {
  // Status options
  const statusSel = $('statusFilter');
  const currentStatus = statusSel.value;
  const statuses = [...new Set(state.tasks.map(t => t.status))].sort();
  statusSel.innerHTML = '<option value="">All Statuses</option>';
  statuses.forEach(s => {
    const o = document.createElement('option');
    o.value = s; o.textContent = s;
    if (s === currentStatus) o.selected = true;
    statusSel.appendChild(o);
  });

  // Assignee options
  const assSel = $('assigneeFilter');
  const currentAss = assSel.value;
  const names = [...new Set(state.tasks.flatMap(t => t.assignees.map(a => a.name)))].sort();
  assSel.innerHTML = '<option value="">All Assignees</option><option value="__unassigned__">Unassigned</option>';
  names.forEach(n => {
    const o = document.createElement('option');
    o.value = n; o.textContent = n;
    if (n === currentAss) o.selected = true;
    assSel.appendChild(o);
  });
}

// ─── Sorting ──────────────────────────────────────────────
function sortTasks() {
  const { sortCol, sortDir } = state;
  const dir = sortDir === 'asc' ? 1 : -1;

  state.filtered.sort((a, b) => {
    let va, vb;
    if (sortCol === 'created')  { va = a.created  || 0; vb = b.created  || 0; }
    else if (sortCol === 'due') { va = a.due       || 0; vb = b.due       || 0; }
    else if (sortCol === 'status')   { va = a.status;   vb = b.status;   }
    else if (sortCol === 'priority') { va = a.priorityOrder || 99; vb = b.priorityOrder || 99; }
    else { va = 0; vb = 0; }

    if (typeof va === 'string') return va.localeCompare(vb) * dir;
    return (va - vb) * dir;
  });
}

// ─── Render metrics ───────────────────────────────────────
function renderMetrics() {
  const t = state.filtered;   // always reflects active filters
  $('stat-total').textContent      = t.length;
  $('stat-open').textContent       = t.filter(x => x.status === 'to do').length;
  $('stat-inprogress').textContent = t.filter(x => ['in progress','next in line','backlog'].includes(x.status)).length;
  $('stat-review').textContent     = t.filter(x => x.status === 'awaiting review').length;
  $('stat-complete').textContent   = t.filter(x => x.statusType === 'closed').length;
  $('stat-unassigned').textContent = t.filter(x => !x.assignees?.length).length;
}

// ─── Render charts ────────────────────────────────────────
function renderCharts() {
  renderStatusChart();
  renderPriorityChart();
  renderTimelineChart();
  renderTagChart();
  renderRequesterChart();
}

function destroyChart(key) {
  if (state.charts[key]) { state.charts[key].destroy(); delete state.charts[key]; }
}

function renderStatusChart() {
  destroyChart('status');
  const counts = {};
  state.filtered.forEach(t => { counts[t.status] = (counts[t.status] || 0) + 1; });
  const labels = Object.keys(counts);
  const data   = labels.map(k => counts[k]);
  const colors = labels.map(k => {
    const m = STATUS_BG[k?.toLowerCase()];
    return m ? m.dot : '#8b949e';
  });

  state.charts.status = new Chart($('statusChart'), {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 2, borderColor: '#161b22', hoverOffset: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '65%',
      plugins: {
        legend: { position: 'right', labels: { color: '#8b949e', font: { size: 11 }, boxWidth: 12, padding: 10 } },
        tooltip: { callbacks: {
          label: ctx => ` ${ctx.label}: ${ctx.parsed} ticket${ctx.parsed !== 1 ? 's' : ''}`
        }}
      }
    }
  });
}

function renderPriorityChart() {
  destroyChart('priority');
  const order  = ['urgent', 'high', 'normal', 'low', 'none'];
  const counts = {};
  order.forEach(p => { counts[p] = 0; });
  state.filtered.forEach(t => {
    const p = t.priority?.toLowerCase() || 'none';
    if (p in counts) counts[p]++;
  });
  const labels = order.filter(p => counts[p] > 0).map(p => PRIORITY_META[p].label);
  const data   = order.filter(p => counts[p] > 0).map(p => counts[p]);
  const colors = order.filter(p => counts[p] > 0).map(p => PRIORITY_META[p].color);

  state.charts.priority = new Chart($('priorityChart'), {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Tickets', data, backgroundColor: colors.map(c => c + '55'), borderColor: colors, borderWidth: 2, borderRadius: 6 }] },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => ` ${ctx.parsed.x} ticket${ctx.parsed.x !== 1 ? 's' : ''}` } }
      },
      scales: {
        x: { grid: { color: '#21262d' }, ticks: { color: '#8b949e', font: { size: 11 } } },
        y: { grid: { display: false }, ticks: { color: '#8b949e', font: { size: 11 } } }
      }
    }
  });
}

function renderTimelineChart() {
  destroyChart('timeline');
  const DAY = 86_400_000;
  const now  = Date.now();

  // Adapt window to active date filter, else default to last 30 days
  const msFrom = state.dateFrom ? new Date(state.dateFrom + 'T00:00:00').getTime() : null;
  const msTo   = state.dateTo   ? new Date(state.dateTo   + 'T23:59:59').getTime() : null;
  const winStart = msFrom || (now - 30 * DAY);
  const winEnd   = msTo   || now;
  const days = Math.max(1, Math.ceil((winEnd - winStart) / DAY) + 1);

  // Update chart title dynamically
  const titleEl = $('timelineTitle');
  if (titleEl) {
    if (msFrom || msTo) {
      const fmt = ts => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      titleEl.textContent = `Tickets Activity — ${fmt(winStart)} to ${fmt(winEnd)}`;
    } else {
      titleEl.textContent = 'Tickets Activity — Last 30 Days';
    }
  }

  const buckets = {};
  for (let i = 0; i < days; i++) {
    const d = new Date(winStart + i * DAY);
    const key = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    buckets[key] = { created: 0, closed: 0 };
  }

  state.filtered.forEach(t => {
    if (t.created && t.created >= winStart && t.created <= winEnd) {
      const d = new Date(t.created);
      const k = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      if (k in buckets) buckets[k].created++;
    }
    if (t.closed && t.closed >= winStart && t.closed <= winEnd) {
      const d = new Date(t.closed);
      const k = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      if (k in buckets) buckets[k].closed++;
    }
  });

  const labels   = Object.keys(buckets);
  const created  = labels.map(k => buckets[k].created);
  const closed   = labels.map(k => buckets[k].closed);

  // Show only every 5th label to avoid crowding
  const sparseLabels = labels.map((l, i) => i % 5 === 0 ? l : '');

  state.charts.timeline = new Chart($('timelineChart'), {
    type: 'line',
    data: {
      labels: sparseLabels,
      datasets: [
        {
          label: 'Created', data: created,
          borderColor: '#58a6ff', backgroundColor: 'rgba(88,166,255,0.1)',
          pointRadius: 3, pointBackgroundColor: '#58a6ff', borderWidth: 2,
          fill: true, tension: 0.4
        },
        {
          label: 'Completed', data: closed,
          borderColor: '#3fb950', backgroundColor: 'rgba(63,185,80,0.1)',
          pointRadius: 3, pointBackgroundColor: '#3fb950', borderWidth: 2,
          fill: true, tension: 0.4
        }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: '#8b949e', font: { size: 11 }, boxWidth: 12 } },
        tooltip: {
          callbacks: {
            title: (items) => {
              // Use actual label from the full labels array
              return labels[items[0].dataIndex] || items[0].label;
            }
          }
        }
      },
      scales: {
        x: { grid: { color: '#21262d' }, ticks: { color: '#8b949e', font: { size: 10 }, maxRotation: 0 } },
        y: { grid: { color: '#21262d' }, ticks: { color: '#8b949e', font: { size: 11 }, stepSize: 1, precision: 0 }, beginAtZero: true }
      }
    }
  });
}

function renderTagChart() {
  destroyChart('tags');

  const emptyEl  = $('tagChartEmpty');
  const canvasEl = $('tagChart');
  const insight  = $('trainingInsight');
  const counts   = {};

  // Use ClickUp tags when available; otherwise classify by keyword
  const hasTags = state.filtered.some(t => t.tags && t.tags.length > 0);
  if (hasTags) {
    state.filtered.forEach(t => {
      (t.tags || []).forEach(tag => { counts[tag] = (counts[tag] || 0) + 1; });
    });
  } else {
    state.filtered.forEach(t => {
      const cat = categorizeTicket(t);
      counts[cat] = (counts[cat] || 0) + 1;
    });
  }

  // Named categories sorted by count; "Other" always last
  const named = Object.entries(counts)
    .filter(([k]) => k !== 'Other')
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  if (counts['Other']) named.push(['Other', counts['Other']]);
  const sorted = named;

  // Empty state: nothing to show, or every ticket fell into "Other"
  const allOther = sorted.length === 1 && sorted[0][0] === 'Other';
  if (!sorted.length || allOther) {
    if (insight)  { insight.hidden = true; }
    if (emptyEl)  { emptyEl.hidden = false; }
    if (canvasEl) { canvasEl.hidden = true; }
    return;
  }

  if (emptyEl)  emptyEl.hidden = true;
  if (canvasEl) canvasEl.hidden = false;

  if (insight) {
    const topTwo = sorted.filter(([k]) => k !== 'Other').slice(0, 2);
    if (topTwo.length >= 2) {
      insight.textContent = `Top: ${topTwo.map(([k]) => k).join(', ')}`;
      insight.hidden = false;
    } else {
      insight.hidden = true;
    }
  }

  const labels = sorted.map(([k]) => k);
  const data   = sorted.map(([, v]) => v);

  state.charts.tags = new Chart(canvasEl, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Tickets', data,
        backgroundColor: 'rgba(165,160,255,0.25)',
        borderColor: '#a5a0ff', borderWidth: 2, borderRadius: 6
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => ` ${ctx.parsed.x} ticket${ctx.parsed.x !== 1 ? 's' : ''}` } }
      },
      scales: {
        x: { grid: { color: '#21262d' }, ticks: { color: '#8b949e', font: { size: 11 }, stepSize: 1, precision: 0 }, beginAtZero: true },
        y: { grid: { display: false }, ticks: { color: '#8b949e', font: { size: 11 } } }
      }
    }
  });
}

// The person who actually asked for the ticket (parsed from the text by the
// server), falling back to the submitter email.
function requesterOf(t) {
  const r = t.actualRequester && t.actualRequester !== 'Unknown' ? t.actualRequester : t.requester;
  return r || '—';
}

// Submitter email, only when it differs from the real requester.
function loggedBy(t) {
  if (!t.requester || t.requester === 'Unknown') return null;
  return requesterOf(t) === t.requester ? null : t.requester;
}

function requesterTitle(t) {
  const by = loggedBy(t);
  return by ? `${requesterOf(t)} (logged by ${by})` : requesterOf(t);
}

function renderRequesterChart() {
  destroyChart('requesters');
  const counts = {};
  state.filtered.forEach(t => {
    const r = t.actualRequester || t.requester;
    if (r && r !== 'Unknown') counts[r] = (counts[r] || 0) + 1;
  });

  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (!sorted.length) return;

  const labels = sorted.map(([k]) => k);
  const data   = sorted.map(([, v]) => v);
  const colors = data.map((v, i) => {
    if (i === 0 && v > (data[1] || 0) * 2) return '#f0883e'; // standout requester
    return '#58a6ff';
  });

  state.charts.requesters = new Chart($('requesterChart'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Tickets', data,
        backgroundColor: colors.map(c => c + '40'),
        borderColor: colors, borderWidth: 2, borderRadius: 6
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => ` ${ctx.parsed.x} ticket${ctx.parsed.x !== 1 ? 's' : ''}` } }
      },
      scales: {
        x: { grid: { color: '#21262d' }, ticks: { color: '#8b949e', font: { size: 11 }, stepSize: 1, precision: 0 }, beginAtZero: true },
        y: { grid: { display: false }, ticks: { color: '#8b949e', font: { size: 11 } } }
      }
    }
  });
}

// ─── Export helpers (shared by PDF + CSV) ─────────────────

function _reportMeta() {
  const t      = state.filtered;
  const now    = new Date();
  const msFrom = state.dateFrom ? new Date(state.dateFrom + 'T00:00:00').getTime() : null;
  const msTo   = state.dateTo   ? new Date(state.dateTo   + 'T23:59:59').getTime() : null;
  const fmtL   = ts => new Date(ts).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  let period   = 'All Tickets';
  if (msFrom && msTo) period = `${fmtL(msFrom)} – ${fmtL(msTo)}`;
  else if (msFrom)    period = `From ${fmtL(msFrom)}`;
  else if (msTo)      period = `Through ${fmtL(msTo)}`;

  const total      = t.length;
  const todo       = t.filter(x => x.status === 'to do').length;
  const inProgress = t.filter(x => ['in progress','next in line','backlog'].includes(x.status)).length;
  const review     = t.filter(x => x.status === 'awaiting review').length;
  const completed  = t.filter(x => x.statusType === 'closed').length;
  const unassigned = t.filter(x => !x.assignees?.length).length;
  const resRate    = total ? Math.round(completed / total * 100) : 0;
  const pct        = n   => total ? Math.round(n / total * 100) : 0;

  const hasTags = t.some(x => x.tags && x.tags.length > 0);

  const statusCounts = {};
  t.forEach(x => { statusCounts[x.status] = (statusCounts[x.status] || 0) + 1; });
  const statusRows = Object.entries(statusCounts).sort((a, b) => b[1] - a[1]);

  const prioOrder  = ['urgent', 'high', 'normal', 'low', 'none'];
  const prioCounts = {};
  t.forEach(x => { prioCounts[x.priority || 'none'] = (prioCounts[x.priority || 'none'] || 0) + 1; });
  const prioRows = prioOrder.filter(p => prioCounts[p]).map(p => [p, prioCounts[p]]);

  const catCounts = {};
  if (hasTags) {
    t.forEach(x => (x.tags || []).forEach(tag => { catCounts[tag] = (catCounts[tag] || 0) + 1; }));
  } else {
    t.forEach(x => { const c = categorizeTicket(x); catCounts[c] = (catCounts[c] || 0) + 1; });
  }
  const catRows = Object.entries(catCounts).filter(([k]) => k !== 'Other').sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (catCounts['Other']) catRows.push(['Other', catCounts['Other']]);

  const reqCounts = {};
  // Count by the person who actually asked (parsed from ticket text), not the IT member who logged it
  t.forEach(x => {
    const r = x.actualRequester || x.requester;
    if (r && r !== 'Unknown') reqCounts[r] = (reqCounts[r] || 0) + 1;
  });
  const reqRows = Object.entries(reqCounts).sort((a, b) => b[1] - a[1]).slice(0, 8);

  return { t, now, period, total, todo, inProgress, review, completed, unassigned, resRate, pct,
           hasTags, statusRows, prioRows, catRows, reqRows };
}

// ─── Export PDF ────────────────────────────────────────────
function exportPDF() {
  const { t, now, period, total, todo, inProgress, review, completed, unassigned, resRate, pct,
          hasTags, statusRows, prioRows, catRows, reqRows } = _reportMeta();

  const maxOf = rows => Math.max(...rows.map(([, n]) => n), 1);

  // ── HTML helpers ──────────────────────────────────────────
  const esc  = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const trunc = (s, n) => s.length > n ? s.slice(0, n) + '…' : s;

  const statusPill = status => {
    const s = (status || '').toLowerCase();
    const cls = s === 'to do' ? 's-todo'
      : ['in progress','next in line','backlog'].includes(s) ? 's-progress'
      : s === 'awaiting review' ? 's-review'
      : s === 'complete' ? 's-complete' : 's-default';
    return `<span class="pill ${cls}">${esc(status || '—')}</span>`;
  };

  const prioPill = priority => {
    const p = (priority || 'none').toLowerCase();
    const label = PRIORITY_META[p]?.label || priority || '—';
    const cls   = ['urgent','high','normal','low','none'].includes(p) ? `p-${p}` : 'p-none';
    return `<span class="pill ${cls}">${esc(label)}</span>`;
  };

  const bdRows = (rows, maxVal, labelFn = k => k) => !rows.length
    ? '<tr><td colspan="4" class="no-data">No data available</td></tr>'
    : rows.map(([k, n]) => `
      <tr>
        <td class="bd-label">${esc(String(labelFn(k)))}</td>
        <td class="bd-bar-cell"><div class="bd-bar-wrap"><div class="bd-bar" style="width:${Math.round(n / maxVal * 100)}%"></div></div></td>
        <td class="bd-count">${n}</td>
        <td class="bd-pct">${pct(n)}%</td>
      </tr>`).join('');

  const ticketRows = t.map((task, i) => `
    <tr>
      <td class="n">${i + 1}</td>
      <td>${statusPill(task.status)}</td>
      <td>${prioPill(task.priority)}</td>
      <td class="req">${esc(trunc(task.name || '—', 90))}</td>
      <td class="nowrap">${esc(requesterOf(task))}</td>
      <td class="nowrap">${task.assignees?.length ? esc(task.assignees.map(a => a.name).join(', ')) : '<span class="muted">Unassigned</span>'}</td>
      <td class="cat">${hasTags ? esc(task.tags?.[0] || '—') : esc(categorizeTicket(task))}</td>
      <td class="nowrap">${task.created ? new Date(task.created).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }) : '—'}</td>
    </tr>`).join('');

  const generatedOn = now.toLocaleDateString('en-US', { weekday:'long', year:'numeric', month:'long', day:'numeric' });
  const generatedShort = now.toLocaleDateString('en-US', { year:'numeric', month:'short', day:'numeric' });

  // ── Full report HTML ──────────────────────────────────────
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>RBO IT Report — ${esc(period)}</title>
<style>
@page { size: Letter landscape; margin: 14mm 12mm; }
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: 'Segoe UI', -apple-system, Arial, sans-serif; font-size: 8.5pt; color: #1a1a2e; background: #fff; line-height: 1.45; }

/* HEADER */
.rpt-hdr { background: #0a1628; color: #fff; padding: 14px 18px; display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; border-radius: 6px; }
.rpt-brand { display: flex; align-items: center; gap: 12px; }
.rpt-logo { width: 36px; height: 36px; background: #40BC86; border-radius: 7px; display: flex; align-items: center; justify-content: center; font-size: 11pt; font-weight: 800; color: #0a1628; flex-shrink: 0; }
.rpt-name { font-size: 12pt; font-weight: 700; letter-spacing: -0.3px; }
.rpt-sub  { font-size: 7pt; color: rgba(255,255,255,0.5); margin-top: 2px; }
.rpt-right { text-align: right; }
.rpt-title    { font-size: 14pt; font-weight: 700; letter-spacing: -0.4px; }
.rpt-period   { font-size: 8.5pt; color: #40BC86; font-weight: 600; margin-top: 3px; }
.rpt-gen      { font-size: 7pt; color: rgba(255,255,255,0.4); margin-top: 4px; }

/* SECTION */
.sec { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: #40BC86; margin-bottom: 8px; padding-bottom: 5px; border-bottom: 1.5px solid #e9ecef; }

/* KPI ROW */
.kpi-row { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-bottom: 16px; break-inside: avoid; }
.kpi { background: #f8f9fa; border: 1px solid #e9ecef; border-top: 3px solid #dee2e6; border-radius: 8px; padding: 11px 10px 9px; text-align: center; }
.kpi.t{border-top-color:#58a6ff} .kpi.r{border-top-color:#f85149} .kpi.b{border-top-color:#1090e0}
.kpi.o{border-top-color:#f0883e} .kpi.g{border-top-color:#3fb950} .kpi.p{border-top-color:#a5a0ff}
.kpi-n { font-size: 22pt; font-weight: 700; line-height: 1; color: #0a1628; }
.kpi-l { font-size: 6.5pt; text-transform: uppercase; letter-spacing: 0.07em; color: #6c757d; margin-top: 5px; }
.kpi-s { font-size: 7pt; color: #adb5bd; margin-top: 3px; }

/* BREAKDOWN */
.bd-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; break-inside: avoid; }
.bd-card { background: #f8f9fa; border: 1px solid #e9ecef; border-radius: 8px; padding: 11px; }
.bd-ttl  { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: #6c757d; margin-bottom: 8px; }
.bd-tbl  { width: 100%; border-collapse: collapse; }
.bd-tbl td { padding: 3.5px 0; font-size: 8pt; border-bottom: 1px solid #f0f0f0; vertical-align: middle; }
.bd-tbl tr:last-child td { border-bottom: none; }
.bd-label    { color: #495057; max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bd-bar-cell { padding-left: 6px !important; width: 65px; }
.bd-bar-wrap { background: #e9ecef; border-radius: 3px; height: 5px; }
.bd-bar      { height: 5px; border-radius: 3px; background: #40BC86; }
.bd-count    { text-align: right; font-weight: 600; color: #0a1628; padding-left: 4px; min-width: 18px; }
.bd-pct      { text-align: right; color: #adb5bd; font-size: 7pt; padding-left: 4px; min-width: 30px; }
.no-data     { color: #adb5bd; font-size: 7.5pt; padding: 8px 0 !important; }

/* TICKET TABLE */
.tkt-section { break-before: page; }
.tkt-tbl { width: 100%; border-collapse: collapse; font-size: 7.5pt; }
.tkt-tbl thead tr { background: #0a1628; color: #fff; }
.tkt-tbl thead th { padding: 7px 8px; text-align: left; font-size: 6.5pt; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600; white-space: nowrap; }
.tkt-tbl tbody tr:nth-child(even) { background: #f8f9fa; }
.tkt-tbl tbody td { padding: 5px 8px; border-bottom: 1px solid #e9ecef; vertical-align: top; }
.n      { color: #adb5bd; font-size: 7pt; }
.muted  { color: #adb5bd; font-style: italic; }
.req    { max-width: 210px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nowrap { white-space: nowrap; }
.cat    { color: #6c757d; font-size: 7pt; white-space: nowrap; }

/* PILLS */
.pill { display: inline-block; padding: 1.5px 7px; border-radius: 20px; font-size: 6.5pt; font-weight: 600; white-space: nowrap; }
.s-todo     { background: #fde8e8; color: #c0392b; }
.s-progress { background: #e3f0fb; color: #1565c0; }
.s-review   { background: #fff3e0; color: #e65100; }
.s-complete { background: #e8f5e9; color: #2e7d32; }
.s-default  { background: #f0f0f0; color: #555; }
.p-urgent   { background: #fde8e8; color: #c0392b; }
.p-high     { background: #fef0e8; color: #d35400; }
.p-normal   { background: #e3f0fb; color: #1565c0; }
.p-low      { background: #f0f0f0; color: #666; }
.p-none     { background: #f0f0f0; color: #aaa; }

/* FOOTER */
.rpt-ftr { margin-top: 14px; padding-top: 8px; border-top: 1px solid #e9ecef; display: flex; justify-content: space-between; font-size: 7pt; color: #adb5bd; }
.rpt-ftr strong { color: #40BC86; }

/* TOOLBAR (not captured in PDF) */
#rpt-toolbar { position: sticky; top: 0; z-index: 999; background: #0a1628; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; box-shadow: 0 2px 8px rgba(0,0,0,0.35); margin-bottom: 0; }
.tb-label { color: #40BC86; font-weight: 700; font-size: 9pt; letter-spacing: -0.2px; }
.tb-hint  { color: rgba(255,255,255,0.35); font-size: 7.5pt; margin-left: 10px; }
.tb-actions { display: flex; gap: 8px; }
.tb-btn-save { background: #40BC86; color: #0a1628; border: none; padding: 8px 20px; border-radius: 6px; font-weight: 700; font-size: 9pt; cursor: pointer; }
.tb-btn-save:hover:not(:disabled) { background: #36a875; }
.tb-btn-save:disabled { opacity: 0.55; cursor: not-allowed; }
.tb-btn-close { background: transparent; color: rgba(255,255,255,0.5); border: 1px solid rgba(255,255,255,0.2); padding: 8px 14px; border-radius: 6px; font-size: 9pt; cursor: pointer; }
.tb-btn-close:hover { color: #fff; border-color: rgba(255,255,255,0.5); }
#report-body { background: #fff; }
</style>
</head>
<body>

<div id="rpt-toolbar">
  <div>
    <span class="tb-label">RBO IT Report</span>
    <span class="tb-hint">${esc(period)}</span>
  </div>
  <div class="tb-actions">
    <button class="tb-btn-save" id="btn-save" onclick="savePDF()">&#8595; Save PDF</button>
    <button class="tb-btn-close" onclick="window.close()">Close</button>
  </div>
</div>

<div id="report-body">

<div class="rpt-hdr">
  <div class="rpt-brand">
    <div class="rpt-logo">RBO</div>
    <div>
      <div class="rpt-name">Recruiter Back Office</div>
      <div class="rpt-sub">IT &amp; Data Space &mdash; Internal Operations</div>
    </div>
  </div>
  <div class="rpt-right">
    <div class="rpt-title">IT Ticket Report</div>
    <div class="rpt-period">${esc(period)}</div>
    <div class="rpt-gen">Generated on ${generatedOn}</div>
  </div>
</div>

<div class="sec">Executive Summary</div>
<div class="kpi-row">
  <div class="kpi t"><div class="kpi-n">${total}</div><div class="kpi-l">Total Tickets</div></div>
  <div class="kpi r"><div class="kpi-n">${todo}</div><div class="kpi-l">To Do</div><div class="kpi-s">${pct(todo)}% of total</div></div>
  <div class="kpi b"><div class="kpi-n">${inProgress}</div><div class="kpi-l">In Progress</div><div class="kpi-s">${pct(inProgress)}% of total</div></div>
  <div class="kpi o"><div class="kpi-n">${review}</div><div class="kpi-l">Awaiting Review</div><div class="kpi-s">${pct(review)}% of total</div></div>
  <div class="kpi g"><div class="kpi-n">${completed}</div><div class="kpi-l">Completed</div><div class="kpi-s">${resRate}% resolution rate</div></div>
  <div class="kpi p"><div class="kpi-n">${unassigned}</div><div class="kpi-l">Unassigned</div><div class="kpi-s">${pct(unassigned)}% of total</div></div>
</div>

<div class="sec">Breakdown</div>
<div class="bd-row">
  <div class="bd-card">
    <div class="bd-ttl">By Status</div>
    <table class="bd-tbl">${bdRows(statusRows, maxOf(statusRows))}</table>
  </div>
  <div class="bd-card">
    <div class="bd-ttl">By Priority</div>
    <table class="bd-tbl">${bdRows(prioRows, maxOf(prioRows), k => PRIORITY_META[k]?.label || k)}</table>
  </div>
  <div class="bd-card">
    <div class="bd-ttl">Top Categories</div>
    <table class="bd-tbl">${bdRows(catRows, maxOf(catRows))}</table>
  </div>
  <div class="bd-card">
    <div class="bd-ttl">Top Requesters</div>
    <table class="bd-tbl">${bdRows(reqRows, maxOf(reqRows))}</table>
  </div>
</div>

<div class="tkt-section">
  <div class="sec">Ticket Detail &mdash; ${total} ticket${total !== 1 ? 's' : ''}</div>
  <table class="tkt-tbl">
    <thead>
      <tr>
        <th>#</th><th>Status</th><th>Priority</th><th>Request</th>
        <th>Requester</th><th>Assignee</th><th>Category</th><th>Created</th>
      </tr>
    </thead>
    <tbody>${ticketRows}</tbody>
  </table>
</div>

<div class="rpt-ftr">
  <span><strong>RBO</strong> &mdash; Recruiter Back Office &middot; IT &amp; Data Space</span>
  <span>Confidential &mdash; Internal Use Only</span>
  <span>Generated ${generatedShort} &middot; RBO IT Dashboard</span>
</div>

</div><!-- #report-body -->

<script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"><\/script>
<script>
var PDF_FILENAME = 'rbo-it-report-${now.toISOString().slice(0, 10)}.pdf';
var PDF_OPT = {
  margin:      [14, 12, 14, 12],
  filename:    PDF_FILENAME,
  image:       { type: 'jpeg', quality: 0.98 },
  html2canvas: { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff' },
  jsPDF:       { unit: 'mm', format: 'letter', orientation: 'landscape' },
  pagebreak:   { before: '.tkt-section', mode: ['avoid-all'] }
};

function fallbackDownload(blob) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = PDF_FILENAME;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function savePDF() {
  var btn = document.getElementById('btn-save');
  btn.textContent = 'Generating…';
  btn.disabled = true;
  try {
    var blob = await html2pdf().set(PDF_OPT).from(document.getElementById('report-body')).toPdf().output('blob');
    if (window.showSaveFilePicker) {
      try {
        var handle = await window.showSaveFilePicker({
          suggestedName: PDF_FILENAME,
          types: [{ description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } }]
        });
        var w = await handle.createWritable();
        await w.write(blob);
        await w.close();
      } catch (e) {
        if (e.name !== 'AbortError') fallbackDownload(blob);
      }
    } else {
      fallbackDownload(blob);
    }
  } catch (e) { console.error('PDF error:', e); }
  btn.textContent = '↓ Save PDF';
  btn.disabled = false;
}
<\/script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=1200,height=860,scrollbars=yes,resizable=yes');
  if (!win) { alert('Please allow pop-ups for this site to export the PDF report.'); return; }
  win.document.write(html);
  win.document.close();
}

// ─── Export CSV ───────────────────────────────────────────
function exportCSV() {
  const { t, now, period, total, todo, inProgress, review, completed, unassigned, resRate, pct,
          hasTags, statusRows, prioRows, catRows, reqRows } = _reportMeta();

  const q    = s => `"${String(s || '').replace(/"/g, '""')}"`;
  const fmtD = ts => ts ? new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

  const lines = [
    [q('RBO — IT Ticket Report')],
    [],
    ['Report Period:', q(period)],
    ['Generated:',    q(now.toLocaleDateString('en-US', { weekday:'long', year:'numeric', month:'long', day:'numeric' }))],
    [],
    ['EXECUTIVE SUMMARY'],
    ['Metric',          'Count', 'Share of Total'],
    ['Total Tickets',   total,   '100%'],
    ['To Do',           todo,        `${pct(todo)}%`],
    ['In Progress',     inProgress,  `${pct(inProgress)}%`],
    ['Awaiting Review', review,      `${pct(review)}%`],
    ['Completed',       completed,   `${pct(completed)}%`],
    ['Unassigned',      unassigned,  `${pct(unassigned)}%`],
    ['Resolution Rate', `${resRate}%`, ''],
    [],
    ['STATUS BREAKDOWN'],
    ['Status', 'Count', 'Share'],
    ...statusRows.map(([s, n]) => [q(s), n, `${pct(n)}%`]),
    [],
    ['PRIORITY BREAKDOWN'],
    ['Priority', 'Count', 'Share'],
    ...prioRows.map(([p, n]) => [q(PRIORITY_META[p]?.label || p), n, `${pct(n)}%`]),
    [],
    ['TOP CATEGORIES'],
    ['Category', 'Count', 'Share'],
    ...(catRows.length ? catRows.map(([c, n]) => [q(c), n, `${pct(n)}%`]) : [['No category data', '', '']]),
    [],
    ['TOP REQUESTERS'],
    ['Requester', 'Count', 'Share'],
    ...(reqRows.length ? reqRows.map(([r, n]) => [q(r), n, `${pct(n)}%`]) : [['No data', '', '']]),
    [],
    [],
    ['TICKET DETAIL'],
    ['#', 'Status', 'Priority', 'Request', 'Requester', 'Logged By', 'Assignees', 'Category', 'Created', 'Due', 'Source', 'URL'],
    ...t.map((task, i) => [
      i + 1,
      q(task.status),
      q(task.priority),
      q(task.name),
      q(requesterOf(task)),
      q(task.requester || ''),
      q((task.assignees || []).map(a => a.name).join(', ')),
      q(hasTags ? (task.tags?.[0] || '') : categorizeTicket(task)),
      q(fmtD(task.created)),
      q(fmtD(task.due)),
      q(task.source || ''),
      q(task.url    || '')
    ])
  ];

  const csv  = lines.map(row => row.join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }); // BOM for Excel
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `rbo-it-report-${now.toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Render table ─────────────────────────────────────────
function renderTable() {
  const { filtered, page, pageSize } = state;
  const start = page * pageSize;
  const end   = Math.min(start + pageSize, filtered.length);
  const rows  = filtered.slice(start, end);

  $('ticketsCount').textContent = filtered.length;

  const tbody = $('ticketsBody');

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="table-empty">${
      state.tasks.length ? 'No tickets match your filters.' : 'No tickets found.'
    }</td></tr>`;
    renderPagination();
    return;
  }

  tbody.innerHTML = rows.map((t, i) => {
    const due       = t.due ? fullDate(t.due) : '—';
    const dueC      = t.due ? dueClass(t.due, t.statusType) : 'date-none';
    const dueLabel  = dueC === 'date-overdue' ? `⚠ ${due}` : due;

    return `
      <tr>
        <td>${statusBadge(t.status, t.statusColor)}</td>
        <td>${priorityBadge(t.priority)}</td>
        <td class="request-cell">
          <div class="request-text" onclick="openModal(${start + i})" title="Click to view full description">
            ${escapeHtml(truncate(t.name, 120))}
          </div>
          <div class="request-source">via ${t.source}</div>
        </td>
        <td class="requester-cell" title="${escapeHtml(requesterTitle(t))}">
          <div class="requester-name">${escapeHtml(requesterOf(t))}</div>
          ${loggedBy(t) ? `<div class="requester-sub">logged by ${escapeHtml(loggedBy(t))}</div>` : ''}
        </td>
        <td>${assigneeAvatars(t.assignees)}</td>
        <td class="date-cell" title="${fullDate(t.created)}">${relativeTime(t.created)}</td>
        <td class="date-cell ${dueC}">${dueLabel}</td>
        <td>
          <a href="${t.url}" target="_blank" rel="noopener noreferrer" class="btn-link" title="Open in ClickUp">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </a>
        </td>
      </tr>`;
  }).join('');

  renderPagination();
}

function renderPagination() {
  const { filtered, page, pageSize } = state;
  const total = filtered.length;
  const totalPages = Math.ceil(total / pageSize);
  const start = page * pageSize + 1;
  const end   = Math.min((page + 1) * pageSize, total);

  $('pageInfo').textContent  = total ? `${start}–${end} of ${total}` : '0 results';
  $('btnPrev').disabled = page === 0;
  $('btnNext').disabled = page >= totalPages - 1;
}

// ─── Sort headers ─────────────────────────────────────────
function initSortHeaders() {
  document.querySelectorAll('.th-sortable').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (state.sortCol === col) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortCol = col;
        state.sortDir = 'desc';
      }
      document.querySelectorAll('.th-sortable').forEach(t => {
        t.classList.remove('sort-asc', 'sort-desc');
      });
      th.classList.add(`sort-${state.sortDir}`);
      sortTasks();
      renderTable();
    });
  });
}

// ─── Modal ────────────────────────────────────────────────
function openModal(idx) {
  const task = state.filtered[idx];
  if (!task) return;

  let backdrop = $('modalBackdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'modalBackdrop';
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal">
        <div class="modal-header">
          <span class="modal-title" id="modalTitle">Ticket Details</span>
          <button class="modal-close" onclick="closeModal()">✕</button>
        </div>
        <div class="modal-body" id="modalBody"></div>
      </div>`;
    backdrop.addEventListener('click', e => { if (e.target === backdrop) closeModal(); });
    document.body.appendChild(backdrop);
  }

  $('modalTitle').textContent = requesterTitle(task);
  $('modalBody').textContent  = task.name;
  backdrop.classList.remove('hidden');
}

function closeModal() {
  const b = $('modalBackdrop');
  if (b) b.classList.add('hidden');
}

// ─── Utilities ────────────────────────────────────────────
function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function truncate(str, len) {
  if (!str) return '';
  return str.length > len ? str.slice(0, len) + '…' : str;
}

// ─── Keyboard ─────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
});

// ─── Boot ─────────────────────────────────────────────────
function init() {
  // Wire up controls
  $('btnRefresh').addEventListener('click', () => fetchTickets(true));

  $('searchInput').addEventListener('input', () => { state.page = 0; applyFilters(); });
  $('statusFilter').addEventListener('change', () => { state.page = 0; applyFilters(); });
  $('priorityFilter').addEventListener('change', () => { state.page = 0; applyFilters(); });
  $('assigneeFilter').addEventListener('change', () => { state.page = 0; applyFilters(); });

  $('btnClearFilters').addEventListener('click', () => {
    $('searchInput').value = '';
    $('statusFilter').value = '';
    $('priorityFilter').value = '';
    $('assigneeFilter').value = '';
    $('dateFrom').value = '';
    $('dateTo').value   = '';
    state.cardFilter = null;
    state.activeCard = null;
    state.dateFrom   = null;
    state.dateTo     = null;
    Object.keys(CARD_FILTERS).forEach(id => {
      $$(`.metric-card#${id}`)?.classList.remove('card-active');
    });
    state.page = 0;
    applyFilters();
  });

  $('dateFrom').addEventListener('change', function () {
    state.dateFrom = this.value || null;
    state.page = 0;
    applyFilters();
  });
  $('dateTo').addEventListener('change', function () {
    state.dateTo = this.value || null;
    state.page = 0;
    applyFilters();
  });
  $('btnClearDates').addEventListener('click', () => {
    $('dateFrom').value = '';
    $('dateTo').value   = '';
    state.dateFrom = null;
    state.dateTo   = null;
    state.page = 0;
    applyFilters();
  });

  // Metric card click handlers
  Object.keys(CARD_FILTERS).forEach(id => {
    $(id)?.addEventListener('click', () => setActiveCard(id));
  });

  $('btnPrev').addEventListener('click', () => {
    if (state.page > 0) { state.page--; renderTable(); }
  });
  $('btnNext').addEventListener('click', () => {
    const total = state.filtered.length;
    if ((state.page + 1) * state.pageSize < total) { state.page++; renderTable(); }
  });

  $('btnExport').addEventListener('click', exportCSV);
  $('btnExportPDF').addEventListener('click', exportPDF);

  initSortHeaders();

  // Initial load + real-time stream
  fetchTickets().then(() => connectStream());
}

// Set default sort header indicator
document.addEventListener('DOMContentLoaded', () => {
  const defaultTh = document.querySelector('[data-col="created"]');
  if (defaultTh) defaultTh.classList.add('sort-desc');
  init();
});
