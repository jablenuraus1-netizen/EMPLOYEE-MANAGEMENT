/* TempoDesk Frontend Utilities: HTML escaping, formatters, toasts, modals */
(function () {
  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtHours(minutes) {
    const m = Number(minutes) || 0;
    const h = Math.floor(m / 60);
    const rem = Math.round(m % 60);
    if (h === 0) return `${rem}m`;
    if (rem === 0) return `${h}h`;
    return `${h}h ${rem}m`;
  }

  function fmtDecHours(minutes) {
    return `${((Number(minutes) || 0) / 60).toFixed(1)}h`;
  }

  function fmtHMS(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  function fmtMoney(amount, currency = 'USD') {
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency || 'USD',
        maximumFractionDigits: 0,
      }).format(Number(amount) || 0);
    } catch (_) {
      return `$${(Number(amount) || 0).toFixed(0)}`;
    }
  }

  function fmtMoneyExact(amount, currency = 'USD') {
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency || 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Number(amount) || 0);
    } catch (_) {
      return `$${(Number(amount) || 0).toFixed(2)}`;
    }
  }

  function fmtDateShort(isoDate) {
    if (!isoDate) return '—';
    const dt = new Date(isoDate.length === 10 ? isoDate + 'T00:00:00Z' : isoDate);
    if (Number.isNaN(dt.getTime())) return isoDate;
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  function relTime(iso) {
    const diffMs = Date.now() - new Date(iso).getTime();
    const min = Math.floor(diffMs / 60000);
    if (min < 1) return 'Just now';
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    return `${Math.floor(hr / 24)}d ago`;
  }

  function daysUntil(isoDate) {
    if (!isoDate) return null;
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const target = new Date(isoDate + 'T00:00:00Z').getTime();
    return Math.round((target - today) / 86400000);
  }

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  function addDaysISO(dateStr, days) {
    const dt = new Date(dateStr + 'T00:00:00Z');
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  }

  function getMondayISO(dateStr) {
    const dt = new Date((dateStr || todayISO()) + 'T00:00:00Z');
    const day = dt.getUTCDay();
    dt.setUTCDate(dt.getUTCDate() + (day === 0 ? -6 : 1 - day));
    return dt.toISOString().slice(0, 10);
  }

  function statusBadge(status) {
    const s = String(status || '').toLowerCase();
    const map = {
      active: 'badge-emerald',
      approved: 'badge-emerald',
      paid: 'badge-emerald',
      online: 'badge-emerald',
      submitted: 'badge-indigo',
      sent: 'badge-indigo',
      remote: 'badge-teal',
      pending: 'badge-amber',
      paused: 'badge-amber',
      away: 'badge-amber',
      vacation: 'badge-indigo',
      sick: 'badge-rose',
      parental: 'badge-teal',
      rejected: 'badge-rose',
      declined: 'badge-rose',
      overdue: 'badge-rose',
      draft: 'badge-neutral',
      completed: 'badge-teal',
      archived: 'badge-neutral',
      off: 'badge-neutral',
    };
    const cls = map[s] || 'badge-neutral';
    return `<span class="badge ${cls}"><span class="badge-dot"></span>${esc(s)}</span>`;
  }

  function toast(message, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    region.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 200ms ease';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  let lastFocusedEl = null;
  function openModal(title, htmlContent, onBind) {
    lastFocusedEl = document.activeElement;
    const overlay = document.getElementById('modal-overlay');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    titleEl.textContent = title;
    bodyEl.innerHTML = htmlContent;
    overlay.classList.remove('hidden');
    if (typeof onBind === 'function') onBind(bodyEl);
    const firstInput = bodyEl.querySelector('input, select, textarea, button');
    if (firstInput) firstInput.focus();
  }

  function closeModal() {
    const overlay = document.getElementById('modal-overlay');
    overlay.classList.add('hidden');
    document.getElementById('modal-body').innerHTML = '';
    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      lastFocusedEl.focus();
    }
  }

  function confirmAction({ title, message, confirmLabel = 'Confirm', danger = true, onConfirm }) {
    openModal(
      title,
      `<p style="color:var(--text-secondary);font-size:14px;">${esc(message)}</p>
       <div class="modal-footer">
         <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
         <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-modal-ok">${esc(confirmLabel)}</button>
       </div>`,
      (body) => {
        body.querySelector('[data-close-modal]').addEventListener('click', closeModal);
        body.querySelector('#confirm-modal-ok').addEventListener('click', async () => {
          closeModal();
          await onConfirm();
        });
      }
    );
  }

  window.TD_UTILS = {
    esc,
    fmtHours,
    fmtDecHours,
    fmtHMS,
    fmtMoney,
    fmtMoneyExact,
    fmtDateShort,
    relTime,
    daysUntil,
    todayISO,
    addDaysISO,
    getMondayISO,
    statusBadge,
    toast,
    openModal,
    closeModal,
    confirmAction,
  };
})();
