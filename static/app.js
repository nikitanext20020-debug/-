/* ===============================================================
   NEURO.CORE dashboard — vanilla JS
   =============================================================== */

const API = {
  base: '',
  token: localStorage.getItem('dashboard_token') || '',
  setToken(t) {
    this.token = t || '';
    if (t) localStorage.setItem('dashboard_token', t);
    else   localStorage.removeItem('dashboard_token');
  },
  async req(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.token) headers['Authorization'] = `Bearer ${this.token}`;
    const opts = { method, headers };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const r = await fetch(this.base + path, opts);
    if (r.status === 401) {
      // протух — заставляем перелогиниться
      Login.show('Сессия не авторизована. Введите токен заново.');
      throw new Error('Unauthorized');
    }
    const text = await r.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!r.ok) {
      const msg = (data && data.detail) ? data.detail : `HTTP ${r.status}`;
      throw new Error(msg);
    }
    return data;
  },
  get(p)         { return this.req('GET',    p); },
  post(p, b)     { return this.req('POST',   p, b); },
  patch(p, b)     { return this.req('PATCH',  p, b); },
  put(p, b)      { return this.req('PUT',    p, b); },
  del(p)         { return this.req('DELETE', p); },
  async upload(path, formData) {
    const headers = {};
    if (this.token) headers['Authorization'] = `Bearer ${this.token}`;
    const r = await fetch(this.base + path, { method: 'POST', headers, body: formData });
    if (r.status === 401) { Login.show(); throw new Error('Unauthorized'); }
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error((data && data.detail) || `HTTP ${r.status}`);
    return data;
  },
};

// ============ TOAST ============
const toastEl = document.getElementById('toast');
function toast(msg, kind = '') {
  if (!toastEl) return;
  toastEl.className = 'toast';
  toastEl.classList.add('show');
  if (kind) toastEl.classList.add(`toast-${kind}`);
  toastEl.textContent = msg;
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', kind === 'error' ? 'assertive' : 'polite');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove('show'), 3200);
}

// ============ LOGIN ============
const Login = {
  el: document.getElementById('login-overlay'),
  form: document.getElementById('login-form'),
  input: document.getElementById('login-token'),
  error: document.getElementById('login-error'),
  show(msg = '') {
    this.error.textContent = msg;
    this.el.classList.remove('hidden');
  },
  hide() { this.el.classList.add('hidden'); },
  async check() {
    let status;
    try {
      const r = await fetch('/auth-status');
      status = await r.json();
    } catch {
      status = { auth_required: false };
    }
    if (!status.auth_required) {
      this.hide();
      return true;
    }
    if (API.token) {
      // пробуем
      try {
        await API.get('/health');
        this.hide();
        return true;
      } catch {
        API.setToken('');
      }
    }
    this.show();
    return false;
  },
};
Login.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = Login.input.value.trim();
  if (!t) return;
  API.setToken(t);
  try {
    await API.get('/health');
    Login.hide();
    boot();
  } catch (err) {
    Login.show('Неверный токен');
    API.setToken('');
  }
});

const searchBox = document.getElementById('account-search');
const menuToggle = document.querySelector('.menu-toggle');
const moreActions = document.querySelector('.more-actions');
function setMenu(open) {
  document.body.classList.toggle('nav-open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
}
menuToggle.onclick = () => setMenu(!document.body.classList.contains('nav-open'));
document.querySelector('.nav-shade').onclick = () => setMenu(false);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    moreActions.open = false;
    setMenu(false);
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey &&
      !e.target.matches('input,textarea,select,[contenteditable]') &&
      !document.querySelector('.login-overlay:not(.hidden),.modal:not(.hidden)')) {
    e.preventDefault();
    searchBox.focus();
  }
});
document.addEventListener('click', e => {
  if (!moreActions.contains(e.target) || e.target.closest('.action-menu button')) moreActions.open = false;
});
function accountName(a) {
  return a.first_name || (a.display_name && a.display_name !== 'Unknown' && a.display_name !== a.phone
    ? a.display_name : a.username || a.session_name || a.phone || 'Аккаунт');
}
function applySearch() {
  const q = searchBox.value.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const visible = new Set(Accounts.data.filter(a =>
    [a.display_name, a.first_name, a.username, a.session_name, a.phone].some(v => String(v || '').toLowerCase().includes(q)) ||
    (digits && /^[\d +()-]+$/.test(q) && String(a.phone || '').replace(/\D/g, '').includes(digits))
  ).map(a => a.id));
  document.querySelectorAll('.account-card[data-account-id]').forEach(card => {
    card.classList.toggle('hidden', !visible.has(+card.dataset.accountId));
  });
  const result = document.getElementById('account-filter-summary');
  result.classList.toggle('hidden', !q || !Accounts.data.length);
  result.textContent = visible.size ? 'Найдено: ' + visible.size : 'Ничего не найдено. Попробуйте другое имя или номер.';
}
searchBox.addEventListener('input', () => {
  if (!document.getElementById('tab-accounts').classList.contains('active')) gotoTab('accounts');
  applySearch();
});

// Never put the dashboard token or Telegram photos in a public URL.
const Avatars = {
  entries: new Map(),
  html(a) {
    const name = accountName(a);
    const initials = name.trim().split(/\s+/).slice(0, 2).map(w => [...w][0]).join('').toUpperCase();
    return `<span class="avatar tone-${a.id % 5}" data-avatar="${a.id}" aria-hidden="true">${escape(initials || '?')}</span>`;
  },
  paint(id, source) {
    if (!source) return;
    document.querySelectorAll(`[data-avatar="${id}"]`).forEach(el => {
      if (el.querySelector('img')?.src === source) return;
      const img = new Image();
      img.alt = '';
      img.onerror = () => img.remove();
      img.onload = () => {
        if (el.isConnected && this.entries.get(id)?.src === source) {
          el.querySelector('img')?.remove();
          el.append(img);
        }
      };
      img.src = source;
    });
  },
  refresh(accounts) {
    const ids = new Set(accounts.map(a => a.id));
    for (const id of this.entries.keys()) if (!ids.has(id)) this.entries.delete(id);
    for (const a of accounts) {
      const old = this.entries.get(a.id);
      this.paint(a.id, old?.src);
      if (old && (old.loading || (old.running === a.is_running && Date.now() < old.until))) continue;
      const entry = { loading: true, running: a.is_running, src: old?.src };
      this.entries.set(a.id, entry);
      API.get(`/accounts/${a.id}/avatar`).then(({ avatar }) => {
        if (this.entries.get(a.id) !== entry) return;
        entry.src = avatar;
        entry.until = Date.now() + 300000;
        if (avatar) this.paint(a.id, avatar);
        else document.querySelectorAll(`[data-avatar="${a.id}"] img`).forEach(img => img.remove());
      }).catch(() => { entry.until = Date.now() + 30000; })
        .finally(() => { entry.loading = false; });
    }
  },
};
function showProfiles(accounts) {
  const quick = document.getElementById('quick-profile');
  const a = accounts.find(x => x.is_running) || accounts[0];
  quick.setAttribute('aria-label', a?.is_running ? 'Открыть профиль: ' + accountName(a) : 'Все аккаунты');
  quick.innerHTML = a ? `${Avatars.html(a)}<span><b>${escape(accountName(a))}</b><small>${escape(a.username ? '@' + a.username : a.phone)}</small></span>` : 'Аккаунты';
  quick.title = a?.is_running ? 'Открыть профиль: ' + accountName(a) : 'Все аккаунты';
  quick.onclick = () => a?.is_running ? Accounts.action('profile', a.id) : gotoTab('accounts');
  Avatars.refresh(accounts);
}

const Activity = {
  hours: 24,
  data: null,
  render() {
    const chart = document.getElementById('activity-chart');
    const total = document.getElementById('dash-comments-24h');
    const s = this.data;
    const values = s?.hourly?.slice(-this.hours);
    if (!values?.length) {
      total.textContent = this.hours === 24 && s ? s.comments_24h ?? '—' : '—';
      chart.textContent = 'График недоступен';
      return;
    }
    const sum = values.reduce((n, count) => n + count, 0);
    total.textContent = sum.toLocaleString('ru-RU');
    const start = new Date(s.hourly_start.replace(' ', 'T') + 'Z').getTime() + (24 - this.hours) * 3600000;
    const time = i => new Date(start + i * 3600000).toISOString().slice(11, 16);
    const peak = Math.max(...values);
    const top = Math.max(4, Math.ceil(peak / 4) * 4);
    chart.innerHTML = `<div class="y-axis">${[4,3,2,1,0].map(i => `<span>${i * top / 4}</span>`).join('')}</div>
      <div class="plot">${values.map((n, i) => {
        const label = `${time(i)}–${time(i + 1)} МСК · ${n}`;
        return `<div class="bar-slot" title="${label}" aria-label="${label}" role="img">
          <i class="${n && n === peak ? 'peak' : ''}" style="height:${n / top * 100}%"></i>
          ${i % (this.hours / 6) === 0 ? `<span>${time(i)}</span>` : ''}
        </div>`;
      }).join('')}${sum ? '' : '<span class="no-activity">Пока нет активности</span>'}</div>`;
  },
};
document.querySelectorAll('[data-hours]').forEach(btn => btn.onclick = () => {
  Activity.hours = Number(btn.dataset.hours);
  document.querySelectorAll('[data-hours]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  Activity.render();
});
const criticalStates = { banned: 'Заблокирован', deactivated: 'Деактивирован', frozen: 'Заморожен', spamblock: 'Антиспам' };
function restricted(a) {
  return Object.hasOwn(criticalStates, a.status) || a.comment_blocked || a.comment_status === 'restricted';
}
function updateBalance(accounts) {
  const total = accounts.length;
  const blocked = accounts.filter(restricted).length;
  const active = accounts.filter(a => a.is_running && !restricted(a)).length;
  const stopped = total - active - blocked;
  document.getElementById('dash-accounts').textContent = total;
  document.getElementById('dash-running').textContent = active;
  document.getElementById('dash-stopped').textContent = stopped;
  document.getElementById('dash-blocked').textContent = blocked;
  const ring = document.querySelector('.ring');
  ring.classList.toggle('no-accounts', !total);
  ring.style.setProperty('--running', 100 * active / (total || 1) + '%');
  ring.style.setProperty('--available', total ? 100 * (active + stopped) / total + '%' : '100%');
}

// ============ TABS ============
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    setMenu(false);
    window.scrollTo(0, 0);
    if (btn.dataset.tab !== 'accounts') searchBox.value = '';
    const id = 'tab-' + btn.dataset.tab;
    document.getElementById(id).classList.add('active');
    if (btn.dataset.tab === 'dashboard') Dashboard.refresh();
    if (btn.dataset.tab === 'channels') { Channels.refresh(); Pending.refresh(); }
    if (btn.dataset.tab === 'logs') Logs.refresh();
    if (btn.dataset.tab === 'accounts') Accounts.refresh();
    if (btn.dataset.tab === 'proxies') Proxies.refresh();
    if (btn.dataset.tab === 'stats') Stats.refresh();
    if (btn.dataset.tab === 'comments') { accSelectFill('cm-acc-select', { includeAll: true }); Comments.refresh(); }
    if (btn.dataset.tab === 'inviter') Inviter.refresh();
    if (btn.dataset.tab === 'masssend') MassSend.refresh();
    if (btn.dataset.tab === 'ownchannels') OwnChannels.refresh();
  });
});

// ============ ACCOUNTS ============
const Accounts = {
  data: [],
  proxies: [],
  _profileSyncAt: 0,
  async refresh() {
    const grid = document.getElementById('accounts-grid');
    try {
      // ✅ Сначала синхронизируем профили из Telegram (для running аккаунтов)
      if (Date.now() - this._profileSyncAt >= 60000) {
        this._profileSyncAt = Date.now();
        try {
          await API.post('/accounts/sync-profiles');
        } catch (e) {
          // Молча игнорируем ошибку - это не критично
        }
      }
      
      this.data = await API.get('/accounts');
    } catch (e) {
      grid.innerHTML = `<div class="empty">Ошибка: ${escape(e.message)}</div>`;
      return;
    }
    try { this.proxies = await API.get('/proxies'); } catch { this.proxies = []; }
    document.getElementById('m-accounts').textContent = this.data.length;
    document.getElementById('m-running').textContent =
      this.data.filter(a => a.is_running).length;
    document.getElementById('m-restricted').textContent = this.data.filter(restricted).length;

    if (!this.data.length) {
      showProfiles([]);
      applySearch();
      grid.innerHTML = `<div class="empty">Нет аккаунтов. Импортируйте .session-файл.</div>`;
      return;
    }
    grid.innerHTML = this.data.map(a => this.renderCard(a)).join('');
    applySearch();
    showProfiles(this.data);
    grid.querySelectorAll('[data-act]').forEach(b => {
      b.addEventListener('click', () => this.action(b.dataset.act, +b.dataset.id));
    });
    grid.querySelectorAll('[data-proxy-for]').forEach(sel => {
      sel.addEventListener('change', () => this.assignProxy(+sel.dataset.proxyFor, sel.value));
    });
    grid.querySelectorAll('[data-acc-mode-for]').forEach(sel => {
      sel.addEventListener('change', async () => {
        const accId = +sel.dataset.accModeFor;
        sel.disabled = true;
        try {
          await API.patch(`/accounts/${accId}/mode`, { mode: sel.value });
          toast(`Режим аккаунта: ${sel.value === 'inherit' ? 'общий из настроек' : sel.value}`, 'ok');
          this.refresh();
        } catch (e) {
          toast(e.message, 'error');
          sel.disabled = false;
        }
      });
    });
  },
  proxyOptions(currentId) {
    const opts = ['<option value="">Без прокси</option>'];
    for (const p of this.proxies) {
      const sel = String(p.id) === String(currentId) ? ' selected' : '';
      const label = `${(p.type || 'http').toUpperCase()} ${p.ip}:${p.port}`;
      opts.push(`<option value="${p.id}"${sel}>${escape(label)}</option>`);
    }
    return opts.join('');
  },
  async assignProxy(accId, proxyId) {
    try {
      await API.post(`/accounts/${accId}/proxy`, { proxy_id: proxyId ? Number(proxyId) : null });
      toast(proxyId ? 'Прокси привязан' : 'Прокси отвязан', 'ok');
    } catch (e) {
      toast(e.message, 'error');
      this.refresh();
    }
  },
  renderCard(a) {
    const isCriticalStatus = ['banned', 'deactivated', 'frozen', 'spamblock'].includes(a.status);
    const commentsBlocked = Boolean(a.comment_blocked || a.comment_status === 'restricted');
    const criticalLabel = {
      banned: 'Аккаунт заблокирован',
      deactivated: 'Аккаунт деактивирован',
      frozen: 'Аккаунт заморожен',
      spamblock: 'Антиспам-ограничение',
    };
    const status = isCriticalStatus
      ? a.status
      : (commentsBlocked ? 'comments-blocked' : (a.is_running ? 'running' : (a.status || 'stopped')));
    const statusLabel = isCriticalStatus
      ? (criticalLabel[a.status] || a.status)
      : (commentsBlocked ? 'Комментарии ограничены' : (a.is_running ? 'Работает' : 'Остановлен'));
    const health = { healthy: 'В норме', paused: 'Пауза', rate_limited: 'Лимит', unknown: 'Нет данных' };
    const stats = a.stats || {};
    const comments = stats.comments || 0;
    const banned = a.banned_channels_count || 0;
    
    // ✅ display_name с fallback на session_name или phone
    const displayName = (a.display_name && a.display_name !== 'Unknown') 
      ? a.display_name 
      : (a.session_name || a.phone || '—');
    const remainingSeconds = a.remaining_seconds || 0;
    const joinedChannels = a.joined_channels_count || 0;
    
    // DEBUG: логируем rate_limited_until
    if (a.rate_limited_until) {
      console.log(`[Account ${a.id}] rate_limited_until=${a.rate_limited_until}, remaining=${remainingSeconds}s`);
    }
    
    const statusBadge = isCriticalStatus
      ? `<span class="pill bad" style="margin-left: 6px;">${escape(criticalLabel[a.status] || a.status)}</span>`
      : (commentsBlocked
        ? `<span class="pill bad" style="margin-left: 6px;">Комментарии ограничены</span>`
        : '');
    const restrictionNotice = commentsBlocked
      ? `<div class="restriction-note">
          ⛔ Комментарии приостановлены
          ${a.spambot_checked_at ? `· проверено ${escape(a.spambot_checked_at)}` : ''}
          ${a.spambot_message ? `<div class="muted small">${escape(a.spambot_message)}</div>` : ''}
        </div>`
      : '';
    
    // Форматирование таймаута
    const timeoutChip = remainingSeconds > 0 
      ? `<span class="badge badge-warning timeout-badge" data-remaining="${remainingSeconds}">⏸ ${this.formatTime(remainingSeconds)}</span>`
      : '';
    
    return `
      <div class="account-card ${a.is_running ? 'running' : ''}" data-account-id="${a.id}">
        <div class="account-card-head">
          <button class="avatar-button" data-act="profile" data-id="${a.id}" aria-label="Профиль: ${escape(displayName)}">${Avatars.html(a)}</button>
          <div class="account-identity">
            <div class="account-name">${escape(accountName(a))} ${statusBadge}</div>
            <div class="account-phone">${escape(a.phone || '—')}</div>
            <div class="muted small">${escape([a.username && '@' + a.username, a.session_name].filter(Boolean).join(' · '))}</div>
            ${restrictionNotice}
            ${timeoutChip}
          </div>
          <span class="account-status-dot ${escape(status)}" title="${escape(statusLabel)}"></span>
        </div>
        <div class="account-meta">
          <span>Комментариев</span><span>${comments}</span>
        </div>
        <div class="account-meta">
          <span>Блокировки в каналах</span><span>${banned}</span>
        </div>
        <div class="account-meta">
          <span>Вступления в каналы</span><span>${joinedChannels}</span>
        </div>
        <div class="account-meta">
          <span>Состояние</span><span>${escape(health[a.health_status] || a.health_status || '—')}</span>
        </div>
        <div class="account-proxy">
          <span class="muted">Режим</span>
          <select data-acc-mode-for="${a.id}">
            <option value="inherit" ${(!a.work_mode_override || a.work_mode_override === 'inherit') ? 'selected' : ''}>Общий (из настроек)</option>
            <option value="powerful" ${a.work_mode_override === 'powerful' ? 'selected' : ''}>powerful (активный)</option>
            <option value="neutral" ${a.work_mode_override === 'neutral' ? 'selected' : ''}>neutral (обычный)</option>
            <option value="chill" ${a.work_mode_override === 'chill' ? 'selected' : ''}>chill (тихий 45–90с)</option>
          </select>
        </div>
        <div class="account-proxy">
          <span class="muted">Прокси</span>
          <select data-proxy-for="${a.id}">${this.proxyOptions(a.proxy_id)}</select>
        </div>
        <div class="account-actions">
          <div class="action-row">
            ${a.is_running
              ? `<button class="btn btn-ghost btn-sm" data-act="stop"   data-id="${a.id}">Стоп</button>`
              : `<button class="btn btn-primary btn-sm" data-act="start" data-id="${a.id}">Старт</button>`}
            <button class="btn btn-ghost btn-sm" data-act="profile" data-id="${a.id}">Профиль</button>
            <button class="btn btn-ghost btn-sm" data-act="reset-bans" data-id="${a.id}">Сбросить</button>
            <button class="btn btn-danger btn-sm" data-act="delete"    data-id="${a.id}">Удалить</button>
          </div>
          <div class="action-row">
            <button class="btn btn-info btn-sm" data-act="stats" data-id="${a.id}">Статистика</button>
            <button class="btn btn-info btn-sm" data-act="channels" data-id="${a.id}">Каналы (${joinedChannels})</button>
            <button class="btn btn-warning btn-sm" data-act="rate-history" data-id="${a.id}">Лимиты</button>
          </div>
        </div>
      </div>`;
  },
  
  formatTime(seconds) {
    if (seconds <= 0) return '0:00';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${m}:${String(s).padStart(2, '0')}`;
  },
  async action(act, id) {
    try {
      if (act === 'start') {
        await API.post(`/accounts/${id}/start`);
        toast('Воркер запущен', 'ok');
      } else if (act === 'stop') {
        await API.post(`/accounts/${id}/stop`);
        toast('Воркер остановлен', 'ok');
      } else if (act === 'delete') {
        if (!confirm('Удалить аккаунт?')) return;
        await API.del(`/accounts/${id}`);
        toast('Удалён', 'ok');
      } else if (act === 'reset-bans') {
        await API.post(`/accounts/${id}/reset-bans`);
        toast('Баны сброшены', 'ok');
      } else if (act === 'profile') {
        const acc = this.data.find(x => x.id === id);
        if (!acc || !acc.is_running) {
          toast('Запустите аккаунт, чтобы редактировать профиль', 'error');
          return;
        }
        Profile.open(id, acc);
        return;
      } else if (act === 'stats') {
        // ✅ NEW: Открыть модалку со статистикой
        await this.showStats(id);
        return;
      } else if (act === 'channels') {
        // ✅ NEW: Открыть модалку с каналами
        await this.showChannels(id);
        return;
      } else if (act === 'rate-history') {
        // ✅ NEW: Открыть модалку с историей rate limit'ов
        await this.showRateLimitHistory(id);
        return;
      }
      this.refresh();
    } catch (e) {
      toast(e.message, 'error');
    }
  },
  
  async showStats(id) {
    try {
      const stats = await API.get(`/accounts/${id}/stats-full`);
      const html = `
        <div class="modal-overlay" id="modal-stats-overlay">
          <div class="modal" id="modal-stats">
            <div class="modal-header">
              <h3>📊 Статистика: ${escape(stats.display_name)}</h3>
              <button class="modal-close" onclick="document.getElementById('modal-stats-overlay').remove()">×</button>
            </div>
            <div class="modal-body">
              <div class="stats-grid">
                <div class="stat-card">
                  <div class="stat-label">💬 Комментарии</div>
                  <div class="stat-value">${stats.comments || 0}</div>
                </div>
                <div class="stat-card">
                  <div class="stat-label">📨 Инвайты</div>
                  <div class="stat-value">${stats.invites || 0}</div>
                </div>
                <div class="stat-card">
                  <div class="stat-label">📥 Вступления</div>
                  <div class="stat-value">${stats.joined_channels || 0}</div>
                </div>
                <div class="stat-card">
                  <div class="stat-label">🚫 Забаны</div>
                  <div class="stat-value">${stats.banned_count || 0}</div>
                </div>
                <div class="stat-card">
                  <div class="stat-label">❤️ Статус</div>
                  <div class="stat-value">${escape(stats.health_status || 'unknown')}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      document.body.insertAdjacentHTML('beforeend', html);
    } catch (e) {
      toast('Ошибка: ' + e.message, 'error');
    }
  },
  
  async showChannels(id) {
    try {
      const data = await API.get(`/accounts/${id}/joined-channels`);
      const channels = data.channels || [];
      const html = `
        <div class="modal-overlay" id="modal-channels-overlay">
          <div class="modal" id="modal-channels">
            <div class="modal-header">
              <h3>📥 Каналы (${channels.length})</h3>
              <button class="modal-close" onclick="document.getElementById('modal-channels-overlay').remove()">×</button>
            </div>
            <div class="modal-body">
              ${channels.length === 0 
                ? '<p class="muted">Нет вступлений</p>' 
                : `<table class="channels-table">
                    <thead>
                      <tr>
                        <th>Канал</th>
                        <th>Название</th>
                        <th>Дата</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${channels.map(ch => `
                        <tr>
                          <td><code>${escape(ch.channel)}</code></td>
                          <td>${escape(ch.title || '—')}</td>
                          <td>${ch.joined_at ? new Date(ch.joined_at).toLocaleDateString('ru-RU') : '—'}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>`
              }
            </div>
          </div>
        </div>
      `;
      document.body.insertAdjacentHTML('beforeend', html);
    } catch (e) {
      toast('Ошибка: ' + e.message, 'error');
    }
  },
  
  async showRateLimitHistory(id) {
    try {
      const data = await API.get(`/accounts/${id}/rate-limit-history`);
      const history = data.history || [];
      const stats = data.stats || {};
      
      const html = `
        <div class="modal-overlay" id="modal-rate-history-overlay">
          <div class="modal" id="modal-rate-history">
            <div class="modal-header">
              <h3>⏱️ История rate limit'ов</h3>
              <button class="modal-close" onclick="document.getElementById('modal-rate-history-overlay').remove()">×</button>
            </div>
            <div class="modal-body">
              <div class="stats-grid">
                <div class="stat-card">
                  <div class="stat-label">📊 Всего лимитов</div>
                  <div class="stat-value">${stats.total_limits || 0}</div>
                </div>
                ${Object.entries(stats.by_action || {}).map(([action, count]) => `
                  <div class="stat-card">
                    <div class="stat-label">${action || '—'}</div>
                    <div class="stat-value">${count}</div>
                  </div>
                `).join('')}
              </div>
              
              <hr style="margin: 16px 0; border: none; border-top: 1px solid var(--line);" />
              
              ${history.length === 0 
                ? '<p class="muted">Нет событий rate limit</p>' 
                : `<table class="channels-table">
                    <thead>
                      <tr>
                        <th>Дата</th>
                        <th>Действие</th>
                        <th>Длительность</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${history.map(h => `
                        <tr>
                          <td>${h.triggered_at ? new Date(h.triggered_at).toLocaleString('ru-RU') : '—'}</td>
                          <td>${escape(h.action || '—')}</td>
                          <td>${h.duration_seconds ? (h.duration_seconds / 3600).toFixed(1) + 'ч' : '—'}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>`
              }
            </div>
          </div>
        </div>
      `;
      document.body.insertAdjacentHTML('beforeend', html);
    } catch (e) {
      toast('Ошибка: ' + e.message, 'error');
    }
  },
};
document.getElementById('btn-refresh-accounts').addEventListener('click', () => {
  Accounts.refresh();
  Dashboard.refresh();
});

// ============ PROFILE EDITING ============
const Profile = {
  id: null,
  newAvatar: null, // base64 data URL, если пользователь выбрал новую
  modal: document.getElementById('modal-profile'),
  form: document.getElementById('form-profile'),
  loading: document.getElementById('profile-loading'),

  async open(id, acc) {
    this.id = id;
    this.newAvatar = null;
    document.getElementById('profile-avatar-input').value = '';
    this.form.classList.add('hidden');
    this.loading.classList.remove('hidden');
    this.loading.textContent = 'Загрузка профиля…';
    this.modal.classList.remove('hidden');

    // Базовые данные из карточки
    document.getElementById('profile-phone').textContent = acc.phone || '—';
    const badge = document.getElementById('profile-status');
    badge.textContent = 'активен';
    badge.className = 'profile-status-badge running';

    try {
      const p = await API.get(`/accounts/${id}/profile`);
      if (this.id !== id) return;
      this.form.first_name.value = p.first_name || '';
      this.form.last_name.value = p.last_name || '';
      this.form.username.value = p.username || '';
      this.form.bio.value = p.bio || '';
      this.form.owned_channel.value = p.owned_channel || '';
      if (p.phone) document.getElementById('profile-phone').textContent = '+' + String(p.phone).replace(/^\+/, '');
      this.setAvatar(p.avatar, p.first_name || p.username || '?');
      this.form.classList.remove('hidden');
      this.loading.classList.add('hidden');
    } catch (e) {
      this.loading.textContent = 'Не удалось получить профиль: ' + e.message;
    }
  },

  setAvatar(src, nameForFallback) {
    const img = document.getElementById('profile-avatar-img');
    const fb = document.getElementById('profile-avatar-fallback');
    if (src) {
      img.src = src;
      img.style.display = 'block';
      fb.style.display = 'none';
    } else {
      img.style.display = 'none';
      fb.style.display = 'grid';
      fb.textContent = (nameForFallback || '?').trim().charAt(0).toUpperCase() || '?';
    }
  },

  close() { this.modal.classList.add('hidden'); },

  async save(e) {
    e.preventDefault();
    const payload = {
      first_name: this.form.first_name.value.trim(),
      last_name: this.form.last_name.value.trim(),
      username: this.form.username.value.trim().replace(/^@/, ''),
      bio: this.form.bio.value.trim(),
    };
    if (this.newAvatar) payload.avatar_base64 = this.newAvatar;
    const btn = this.form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Сохранение…';
    try {
      // ✅ Сохраняем данные в Telegram (профиль)
      const result = await API.put(`/accounts/${this.id}/profile`, payload);
      if (this.newAvatar && result.results?.avatar?.startsWith('❌')) throw new Error(result.results.avatar);
      Avatars.entries.delete(this.id);
      Accounts._profileSyncAt = 0;
      Accounts.refresh().then(() => Dashboard.refresh());
      
      // ✅ Сохраняем owned_channel в БД
      const ownedChannel = this.form.owned_channel.value.trim();
      if (ownedChannel) {
        await API.post(`/accounts/${this.id}/set-owned-channel`, {channel: ownedChannel});
      }
      
      toast('Профиль обновлён', 'ok');
      this.close();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Сохранить в Telegram';
    }
  },
};
Profile.modal.querySelector('.modal-close').addEventListener('click', () => Profile.close());
Profile.modal.addEventListener('click', (e) => { if (e.target === Profile.modal) Profile.close(); });
Profile.form.addEventListener('submit', (e) => Profile.save(e));
document.getElementById('profile-avatar-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) { toast('Файл больше 5 МБ', 'error'); return; }
  const reader = new FileReader();
  reader.onload = () => {
    Profile.newAvatar = reader.result;
    Profile.setAvatar(reader.result, '');
  };
  reader.readAsDataURL(file);
});

// Add account modal
const modal = document.getElementById('modal-add-account');
document.getElementById('btn-add-account').addEventListener('click', () => modal.classList.remove('hidden'));
modal.querySelector('.modal-close').addEventListener('click', () => modal.classList.add('hidden'));
modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });

// Если API ID/Hash заданы глобально в .env — прячем ручные поля, показываем подсказку
(async () => {
  try {
    const cfg = await API.get('/config-status');
    if (cfg && cfg.api_configured) {
      document.getElementById('api-fields')?.classList.add('hidden');
      document.getElementById('api-fields-note')?.classList.remove('hidden');
    }
  } catch (_) { /* необязательно */ }
})();

document.getElementById('form-import-session').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  // Убираем пустые API-поля, чтобы сработал fallback на 1.envv
  if (!fd.get('api_id')) fd.delete('api_id');
  if (!(fd.get('api_hash') || '').trim()) fd.delete('api_hash');
  const fileCount = (fd.getAll('files') || []).filter((f) => f && f.name).length;
  if (!fileCount) { toast('Выберите хотя бы один .session файл', 'error'); return; }
  try {
    const res = await API.upload('/import-sessions-bulk', fd);
    const ok = res.success || 0;
    const skipped = (res.results || []).filter((r) => r.status === 'skip').length;
    const failed = (res.results || []).filter((r) => r.status === 'error').length;
    let msg = `Импортировано: ${ok} из ${res.total || fileCount}`;
    if (skipped) msg += `, пропущено: ${skipped}`;
    if (failed) msg += `, ошибок: ${failed}`;
    toast(msg, failed && !ok ? 'error' : 'ok');
    if (ok) {
      modal.classList.add('hidden');
      e.target.reset();
      Accounts.refresh();
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

// ---- Переключение режимов добавления: .session / номер ----
const PhoneAuth = {
  phone: '',
  reset() {
    document.getElementById('form-phone-step1')?.classList.remove('hidden');
    document.getElementById('form-phone-step2')?.classList.add('hidden');
    document.getElementById('form-phone-step3')?.classList.add('hidden');
    document.getElementById('form-phone-step1')?.reset();
    document.getElementById('form-phone-step2')?.reset();
    document.getElementById('form-phone-step3')?.reset();
  },
  show(step) {
    document.getElementById('form-phone-step1').classList.toggle('hidden', step !== 1);
    document.getElementById('form-phone-step2').classList.toggle('hidden', step !== 2);
    document.getElementById('form-phone-step3').classList.toggle('hidden', step !== 3);
  },
  async fillProxies() {
    const sel = document.getElementById('phone-proxy-select');
    if (!sel) return;
    try {
      const proxies = await API.get('/proxies');
      sel.innerHTML = '<option value="">Без прокси</option>' +
        proxies.map(p => `<option value="${p.id}">${escape((p.type || 'http').toUpperCase())} ${escape(p.ip)}:${escape(String(p.port))}</option>`).join('');
    } catch { /* необязательно */ }
  },
};

document.querySelectorAll('.modal-switch-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.modal-switch-btn').forEach(b => b.classList.toggle('active', b === btn));
    const mode = btn.dataset.mode;
    document.getElementById('mode-session').classList.toggle('hidden', mode !== 'session');
    document.getElementById('mode-phone').classList.toggle('hidden', mode !== 'phone');
    if (mode === 'phone') { PhoneAuth.reset(); PhoneAuth.fillProxies(); }
  });
});

// Прячем ручные API-поля в режиме номера, если ключи уже заданы
(async () => {
  try {
    const cfg = await API.get('/config-status');
    if (cfg && cfg.api_configured) {
      document.getElementById('phone-api-fields')?.classList.add('hidden');
      document.getElementById('phone-api-note')?.classList.remove('hidden');
    }
  } catch (_) { /* необязательно */ }
})();

// Шаг 1 — отправка кода
document.getElementById('form-phone-step1').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const phone = (f.phone.value || '').trim();
  if (!phone) { toast('Укажите номер', 'error'); return; }
  const body = { phone };
  const proxyId = f.proxy_id.value;
  if (proxyId) body.proxy_id = Number(proxyId);
  if (f.api_id.value) body.api_id = Number(f.api_id.value);
  if ((f.api_hash.value || '').trim()) body.api_hash = f.api_hash.value.trim();

  const submitBtn = f.querySelector('button[type="submit"]');
  submitBtn.disabled = true; submitBtn.textContent = 'Отправка…';
  try {
    const r = await API.post('/auth/send-code', body);
    PhoneAuth.phone = phone;
    PhoneAuth.hash = r.phone_code_hash;
    document.getElementById('phone-display').textContent = phone;
    toast('Код отправлен в Telegram', 'ok');
    PhoneAuth.show(2);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    submitBtn.disabled = false; submitBtn.textContent = 'Отправить код';
  }
});

document.getElementById('phone-back-1').addEventListener('click', () => PhoneAuth.show(1));

// Шаг 2 — проверка кода
document.getElementById('form-phone-step2').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = (e.target.code.value || '').trim();
  if (!code) { toast('Введите код', 'error'); return; }
  const submitBtn = e.target.querySelector('button[type="submit"]');
  submitBtn.disabled = true; submitBtn.textContent = 'Проверка…';
  try {
    const r = await API.post('/auth/verify-code', {
      phone: PhoneAuth.phone, code, phone_code_hash: PhoneAuth.hash,
    });
    if (r.status === 'password_required') {
      toast('Нужен пароль 2FA', 'ok');
      PhoneAuth.show(3);
    } else {
      await PhoneAuth.finish();
    }
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    submitBtn.disabled = false; submitBtn.textContent = 'Подтвердить';
  }
});

// Шаг 3 — пароль 2FA
document.getElementById('form-phone-step3').addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = e.target.password.value || '';
  if (!password) { toast('Введите пароль', 'error'); return; }
  const submitBtn = e.target.querySelector('button[type="submit"]');
  submitBtn.disabled = true; submitBtn.textContent = 'Вход…';
  try {
    await API.post('/auth/verify-password', { phone: PhoneAuth.phone, password });
    await PhoneAuth.finish();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    submitBtn.disabled = false; submitBtn.textContent = 'Войти';
  }
});

// Завершение: сохраняем сессию как аккаунт
PhoneAuth.finish = async function () {
  try {
    await API.post('/accounts', { phone: this.phone });
    toast('Аккаунт добавлен', 'ok');
    modal.classList.add('hidden');
    this.reset();
    Accounts.refresh();
  } catch (err) {
    toast('Авторизация прошла, но сохранить не удалось: ' + err.message, 'error');
  }
};

// ============ CHANNELS ============
const Channels = {
  data: [],
  async refresh() {
    const tbody = document.getElementById('channels-tbody');
    try {
      this.data = await API.get('/discovery/channels');
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty">Ошибка: ${escape(e.message)}</td></tr>`;
      return;
    }
    document.getElementById('ch-total').textContent = this.data.length;
    document.getElementById('ch-open').textContent  = this.data.filter(c => c.can_comment).length;
    try {
      const excluded = await API.get('/discovery/exclusions?limit=5000');
      document.getElementById('ch-excluded').textContent = Array.isArray(excluded) ? excluded.length : 0;
    } catch {
      document.getElementById('ch-excluded').textContent = '—';
    }
    this.render();
  },
  render() {
    const q = (document.getElementById('channels-search').value || '').toLowerCase().trim();
    const tbody = document.getElementById('channels-tbody');
    let rows = this.data;
    if (q) rows = rows.filter(c =>
      (c.channel || '').toLowerCase().includes(q) ||
      (c.title || '').toLowerCase().includes(q));
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty">Ничего не найдено</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.slice(0, 500).map(c => {
      const bans = c.banned_accounts || [];
      const bansHtml = bans.length === 0
        ? '<span class="muted small">—</span>'
        : bans.map(b => {
            const label = b.phone ? b.phone.slice(-4) : `#${b.account_id}`;
            return `<span class="pill bad" title="Забанен: ${escape(b.phone || String(b.account_id))}">🚫 …${escape(label)}</span>`;
          }).join(' ');
      return `
      <tr>
        <td><a href="https://t.me/${escape((c.channel || '').replace(/^\+/,'+'))}" target="_blank" rel="noopener">@${escape(c.channel || '')}</a></td>
        <td>${escape((c.title || '').slice(0, 60))}</td>
        <td class="muted">${(c.subs_count || 0).toLocaleString('ru-RU')}</td>
        <td>${c.can_comment ? '<span class="pill good">открыты</span>' : '<span class="pill bad">закрыты</span>'}</td>
        <td>${bansHtml}</td>
        <td class="muted small">${escape(c.source || '—')}</td>
        <td class="muted small">${escape((c.last_checked || '').slice(0, 16))}</td>
        <td>
          <button type="button" class="btn btn-ghost btn-sm ${c.is_pinned ? 'pinned' : ''}" data-pin="${escape(c.channel)}" data-pinned="${c.is_pinned ? '1' : '0'}" title="${c.is_pinned ? 'Закреплён (защищён от очистки) — нажмите чтобы открепить' : 'Закрепить (защитить от очистки)'}" aria-label="${c.is_pinned ? 'Открепить канал' : 'Закрепить канал'}">${c.is_pinned ? '🔒' : '🔓'}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-recheck="${escape(c.channel)}" title="Перепроверить" aria-label="Перепроверить канал">↻</button>
          <button type="button" class="btn btn-ghost btn-sm" data-comment="${escape(c.channel)}" title="Комментить сейчас" aria-label="Комментировать сейчас">✎</button>
          <button type="button" class="btn btn-ghost btn-sm" data-del="${escape(c.channel)}" title="Удалить" aria-label="Удалить канал">×</button>
        </td>
      </tr>`;
    }).join('');
    tbody.querySelectorAll('[data-pin]').forEach(b => {
      b.addEventListener('click', async () => {
        const channel = b.dataset.pin;
        const isPinned = b.dataset.pinned === '1';
        b.disabled = true;
        try {
          const path = `/discovery/channels/${encodeURIComponent(channel)}/pin`;
          if (isPinned) {
            await API.del(path);
            toast(`@${channel} откреплён`, 'ok');
          } else {
            await API.post(path);
            toast(`@${channel} закреплён (защищён от очистки)`, 'ok');
          }
          // Обновляем локальные данные и перерисовываем
          const item = this.data.find(c => c.channel === channel);
          if (item) item.is_pinned = isPinned ? 0 : 1;
          this.render();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      });
    });
    tbody.querySelectorAll('[data-del]').forEach(b => {
      b.addEventListener('click', async () => {
        if (!confirm(`Удалить @${b.dataset.del}?`)) return;
        try {
          await API.del(`/discovery/channels/${encodeURIComponent(b.dataset.del)}`);
          this.refresh();
        } catch (e) { toast(e.message, 'error'); }
      });
    });
    tbody.querySelectorAll('[data-recheck]').forEach(b => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          const r = await API.post(`/discovery/channels/${encodeURIComponent(b.dataset.recheck)}/recheck`);
          toast((r && r.message) || 'Перепроверено', 'ok');
          this.refresh();
        } catch (e) { toast(e.message, 'error'); }
        finally { b.disabled = false; }
      });
    });
    tbody.querySelectorAll('[data-comment]').forEach(b => {
      b.addEventListener('click', async () => {
        if (!confirm(`Оставить комментарий в @${b.dataset.comment} сейчас?`)) return;
        b.disabled = true;
        try {
          const r = await API.post(`/discovery/channels/${encodeURIComponent(b.dataset.comment)}/comment-now`);
          toast((r && r.message) || 'Отправлено', 'ok');
        } catch (e) { toast(e.message, 'error'); }
        finally { b.disabled = false; }
      });
    });
  },
};
document.getElementById('btn-refresh-channels').addEventListener('click', () => Channels.refresh());
document.getElementById('btn-cleanup-channels').addEventListener('click', async () => {
  if (!confirm('Удалить все каналы с закрытыми комментариями?')) return;
  try {
    await API.post('/discovery/cleanup');
    toast('Очищено', 'ok');
    Channels.refresh();
  } catch (e) { toast(e.message, 'error'); }
});
document.getElementById('btn-cleanup-unpinned')?.addEventListener('click', async () => {
  const daysEl = document.getElementById('cleanup-unpinned-days');
  const raw = (daysEl?.value || '').trim();
  const days = raw === '' ? null : parseInt(raw, 10);
  const msg = days && days > 0
    ? `Удалить все незакреплённые каналы старше ${days} дн.? Закреплённые (🔒) останутся.`
    : 'Удалить ВСЕ незакреплённые каналы? Закреплённые (🔒) останутся.';
  if (!confirm(msg)) return;
  const btn = document.getElementById('btn-cleanup-unpinned');
  btn.disabled = true;
  try {
    const path = days && days > 0
      ? `/discovery/cleanup-unpinned?older_than_days=${days}`
      : '/discovery/cleanup-unpinned';
    const r = await API.post(path);
    toast(`Удалено незакреплённых каналов: ${r && r.deleted != null ? r.deleted : 0}`, 'ok');
    Channels.refresh();
  } catch (e) { toast(e.message, 'error'); }
  finally { btn.disabled = false; }
});
document.getElementById('channels-search').addEventListener('input', () => Channels.render());

// Ручное добавление канала
document.getElementById('form-add-channel').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('add-channel-input');
  const titleEl = document.getElementById('add-channel-title');
  const channel = (input.value || '').trim();
  if (!channel) { toast('Укажите канал', 'error'); return; }
  try {
    const result = await API.post('/discovery/channels/add', { channel, title: (titleEl.value || '').trim() });
    if (result && result.is_new === false) {
      toast(`@${result.channel || channel} уже есть в базе`, 'warn');
    } else {
      toast('Канал добавлен', 'ok');
    }
    input.value = ''; titleEl.value = '';
    Channels.refresh();
  } catch (err) { toast(err.message, 'error'); }
});

// Обслуживание базы каналов
function bindChannelMaintenance(btnId, path, confirmMsg) {
  const el = document.getElementById(btnId);
  if (!el) return;
  el.addEventListener('click', async () => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    el.disabled = true;
    const label = el.textContent;
    el.textContent = 'Выполняю…';
    try {
      const r = await API.post(path);
      toast((r && r.message) || 'Готово', 'ok');
      Channels.refresh();
    } catch (e) { toast(e.message, 'error'); }
    finally { el.disabled = false; el.textContent = label; }
  });
}
bindChannelMaintenance('btn-recheck-closed', '/discovery/channels/recheck-all-closed', 'Перепроверить все каналы с закрытыми комментариями? Может занять время.');
bindChannelMaintenance('btn-join-private', '/discovery/channels/join-private', 'Отправить заявки на вступление во все приватные каналы?');
bindChannelMaintenance('btn-reset-closed', '/discovery/channels/reset-closed', 'Сбросить статус «закрытые» у каналов?');

// ============ PROXIES ============
const Proxies = {
  data: [],
  async refresh() {
    const tbody = document.getElementById('proxies-tbody');
    try {
      this.data = await API.get('/proxies');
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty">Ошибка: ${escape(e.message)}</td></tr>`;
      return;
    }
    // считаем, сколько аккаунтов привязано к каждому прокси
    let usage = {};
    try {
      const accs = Accounts.data.length ? Accounts.data : await API.get('/accounts');
      for (const a of accs) if (a.proxy_id) usage[a.proxy_id] = (usage[a.proxy_id] || 0) + 1;
    } catch { /* необязательно */ }

    if (!this.data.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty">Нет прокси. Добавьте прокси через форму выше.</td></tr>`;
      return;
    }
    tbody.innerHTML = this.data.map(p => `
      <tr>
        <td><span class="pill">${escape((p.type || 'http').toUpperCase())}</span></td>
        <td class="mono">${escape(p.ip)}:${escape(String(p.port))}</td>
        <td class="muted small">${escape(p.username || '—')}</td>
        <td class="muted">${usage[p.id] || 0}</td>
        <td><button class="btn btn-danger btn-sm" data-del-proxy="${p.id}">Удалить</button></td>
      </tr>
    `).join('');
    tbody.querySelectorAll('[data-del-proxy]').forEach(b => {
      b.addEventListener('click', async () => {
        if (!confirm('Удалить прокси? Он будет отвязан от всех аккаунтов.')) return;
        try {
          await API.del(`/proxies/${b.dataset.delProxy}`);
          toast('Прокси удалён', 'ok');
          this.refresh();
        } catch (e) { toast(e.message, 'error'); }
      });
    });
  },
  readForm() {
    const f = document.getElementById('form-add-proxy');
    const port = Number(f.port.value);
    return {
      type: f.type.value,
      ip: (f.ip.value || '').trim(),
      port: Number.isFinite(port) ? port : 0,
      username: (f.username.value || '').trim() || null,
      password: (f.password.value || '').trim() || null,
    };
  },
};
document.getElementById('btn-refresh-proxies').addEventListener('click', () => Proxies.refresh());

document.getElementById('form-add-proxy').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Proxies.readForm();
  if (!body.ip || !body.port) { toast('Укажите IP и порт', 'error'); return; }
  try {
    await API.post('/proxies', body);
    toast('Прокси добавлен', 'ok');
    e.target.reset();
    Proxies.refresh();
  } catch (err) { toast(err.message, 'error'); }
});

document.getElementById('btn-check-proxy').addEventListener('click', async () => {
  const out = document.getElementById('proxy-check-result');
  const body = Proxies.readForm();
  if (!body.ip || !body.port) { toast('Укажите IP и порт', 'error'); return; }
  out.innerHTML = '<span class="muted">Проверяю…</span>';
  try {
    const r = await API.post('/proxies/check', body);
    out.innerHTML = r.status === 'ok'
      ? `<span class="pill good">${escape(r.message)}</span>`
      : `<span class="pill bad">${escape(r.message)}</span>`;
  } catch (e) {
    out.innerHTML = `<span class="pill bad">Ошибка: ${escape(e.message)}</span>`;
  }
});

// ============ LOGS ============
const Logs = {
  _timer: null,
  _last: [],
  _accountsFilled: false,

  accLabel(l) {
    if (l.account_id == null) return 'sys';
    if (l.phone) return l.phone;
    return 'acc:' + l.account_id;
  },

  fillAccounts() {
    const sel = document.getElementById('logs-account');
    if (!sel) return;
    const prev = sel.value;
    const accs = Accounts.data || [];
    sel.innerHTML = '<option value="">Все аккаунты</option>' +
      accs.map(a => `<option value="${a.id}">${escape(a.phone || ('acc ' + a.id))}</option>`).join('');
    if (prev) sel.value = prev;
    this._accountsFilled = true;
  },

  async refreshSummary() {
    try {
      const counts = await API.get('/logs/summary?hours=24');
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v || 0; };
      set('lb-success', counts.success);
      set('lb-info', counts.info);
      set('lb-warning', counts.warning);
      set('lb-error', counts.error);
    } catch { /* ignore */ }
  },

  async refresh() {
    const c = document.getElementById('logs-container');
    if (!this._accountsFilled) this.fillAccounts();
    const lvl = document.getElementById('logs-level').value;
    const search = (document.getElementById('logs-search').value || '').trim();
    const acc = document.getElementById('logs-account').value;

    // Сохраняем позицию скролла, чтобы автообновление не дёргало чтение
    const atTop = c.scrollTop <= 8;
    const prevScroll = c.scrollTop;

    try {
      const params = new URLSearchParams();
      if (lvl) params.set('level', lvl);
      if (search) params.set('search', search);
      if (acc) params.set('account_id', acc);
      params.set('limit', '400');
      const data = await API.get('/logs?' + params.toString());
      const list = Array.isArray(data) ? data : (data.logs || []);
      this._last = list;
      this.refreshSummary();

      if (!list.length) { c.innerHTML = '<div class="logs-empty">— нет записей по фильтру —</div>'; return; }

      c.innerHTML = list.map((l, i) => {
        const ts = (l.timestamp || '').slice(11, 19) || '--:--:--';
        const date = (l.timestamp || '').slice(0, 10);
        let level = (l.level || 'info').toLowerCase();
        if (!['success', 'info', 'warning', 'error', 'debug', 'critical'].includes(level)) level = 'info';
        const acc = this.accLabel(l);
        const mod = l.module ? `<span class="log-mod">${escape(l.module)}</span>` : '';
        const trace = l.stack_trace
          ? `<details class="log-trace"><summary>stack trace</summary><pre>${escape(l.stack_trace)}</pre></details>`
          : '';
        return `<div class="log-line ${level}">
          <span class="log-time" title="${escape(date + ' ' + ts)}">${escape(ts)}</span>
          <span class="log-level ${level}">${escape(level)}</span>
          <span class="log-acc">${escape(acc)}</span>
          <span class="log-msg">${escape(l.message || '')}${mod}${trace}</span>
        </div>`;
      }).join('');

      // Восстанавливаем скролл: если были вверху (смотрим новые) — остаёмся вверху
      c.scrollTop = atTop ? 0 : prevScroll;
    } catch (e) {
      c.innerHTML = `<div class="logs-empty">Ошибка: ${escape(e.message)}</div>`;
    }
  },

  toText() {
    return (this._last || []).map(l =>
      `[${(l.timestamp || '').slice(0, 19)}] [${(l.level || 'info').toUpperCase()}] [${this.accLabel(l)}] ${l.message || ''}` +
      (l.stack_trace ? `\n${l.stack_trace}` : '')
    ).join('\n');
  },

  async copy() {
    try {
      await navigator.clipboard.writeText(this.toText());
      toast('Логи скопированы', 'ok');
    } catch { toast('Не удалось скопировать', 'error'); }
  },

  download() {
    const blob = new Blob([this.toText()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neurocore-logs-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  },

  startAuto() {
    this.stopAuto();
    this._timer = setInterval(() => this.refresh(), 4000);
  },
  stopAuto() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  },
};
document.getElementById('btn-refresh-logs').addEventListener('click', () => Logs.refresh());
document.getElementById('logs-level').addEventListener('change', () => Logs.refresh());
document.getElementById('logs-account').addEventListener('change', () => Logs.refresh());
document.getElementById('btn-copy-logs').addEventListener('click', () => Logs.copy());
document.getElementById('btn-download-logs').addEventListener('click', () => Logs.download());
document.getElementById('logs-autorefresh').addEventListener('change', (e) => {
  if (e.target.checked) Logs.startAuto(); else Logs.stopAuto();
});
// Дебаунс поиска
let _logsSearchTimer = null;
document.getElementById('logs-search').addEventListener('input', () => {
  clearTimeout(_logsSearchTimer);
  _logsSearchTimer = setTimeout(() => Logs.refresh(), 350);
});
// Клик по бейджу уровня — быстрый фильтр
document.querySelectorAll('#logs-badges .log-badge').forEach(b => {
  b.addEventListener('click', () => {
    const sel = document.getElementById('logs-level');
    sel.value = (sel.value === b.dataset.level) ? '' : b.dataset.level;
    Logs.refresh();
  });
});

// ============ DASHBOARD (ГЛАВНАЯ) ============
function gotoTab(name) {
  const btn = document.querySelector(`.tab[data-tab="${name}"]`);
  if (btn) btn.click();
}

const Dashboard = {
  _timer: null,
  _lastAccounts: [],
  _bulkBusy: false,

  async refresh(automatic = false) {
    const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

    // Аккаунты + статусы воркеров
    try {
      const accounts = await API.get('/accounts');
      this._lastAccounts = Accounts.data = accounts;
      updateBalance(accounts);
      if (!automatic || !document.querySelector('.row-expand[aria-expanded="true"]')) this.renderAccounts(accounts);
      showProfiles(accounts);
    } catch (e) {
      document.getElementById('dash-accounts-list').textContent = 'Ошибка: ' + e.message;
    }
    try {
      Activity.data = await API.get('/stats/24h');
      setText('m-channels', Activity.data.total_channels ?? '—');
      setText('dash-errors-today', (Activity.data.errors_today ?? 0).toLocaleString('ru-RU'));
    } catch {
      Activity.data = null;
      setText('dash-errors-today', '—');
    }
    Activity.render();
    await Promise.allSettled([
      this.renderLogs(),
      this.renderComments(),
      this.renderErrors(),
    ]);
    setText('dash-updated', 'Обновлено в ' + new Date().toLocaleTimeString('ru-RU'));
  },

  renderAccounts(accounts) {
    const box = document.getElementById('dash-accounts-list');
    if (!box) return;
    if (!accounts.length) {
      box.innerHTML = '<div class="empty">Подключите первый аккаунт Telegram<br><button class="btn btn-primary">Добавить аккаунт</button></div>';
      box.querySelector('button').onclick = () => document.getElementById('btn-add-account').click();
      return;
    }
    box.innerHTML = accounts.map(a => {
      const commentsBlocked = Boolean(a.comment_blocked || a.comment_status === 'restricted');
      const comments = (a.stats && a.stats.comments) || 0;
      const mode = a.work_mode_override || 'inherit';
      const joinMode = a.join_mode || 'normal';
      const joinRemaining = Math.max(0, Number(a.join_remaining_seconds || 0));
      const stateText = restricted(a) ? criticalStates[a.status] || 'Ограничен' : (a.is_running ? 'Работает' : 'Остановлен');
      const detail = [a.username && '@' + a.username, a.phone].filter(Boolean).join(' · ');
      return `
        <div class="dash-acc-row">
          <button class="dash-person" data-profile="${a.id}" title="${escape(detail)}">
            ${Avatars.html(a)}
            <span class="dash-acc-main">
              <strong>${escape(accountName(a))}</strong>
              <small>${escape(detail || a.session_name)}</small>
            </span>
          </button>
          <span class="row-status ${restricted(a) ? 'limited' : a.is_running ? 'online' : ''}">${escape(stateText)}</span>
          <span class="comment-count" title="Комментариев">${Number(comments).toLocaleString('ru-RU')} комм.</span>
          <button class="btn btn-sm ${a.is_running ? 'btn-ghost' : 'btn-primary'}"
                  data-dash-act="${a.is_running ? 'stop' : 'start'}" data-id="${a.id}">
            ${a.is_running ? 'Стоп' : 'Старт'}
          </button>
          <button class="btn row-expand" aria-expanded="false" aria-label="Режимы: ${escape(accountName(a))}" title="Режимы и вступления">
            <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="dash-acc-controls hidden">
            <div class="dash-join-countdown" data-join-remaining="${joinRemaining}">
              Вступления: <span>${joinRemaining > 0 ? Accounts.formatTime(joinRemaining) : 'готово к следующему'}</span>
            </div>
            ${commentsBlocked && a.spambot_checked_at
              ? `<div class="muted small">Проверено: ${escape(a.spambot_checked_at)}</div>`
              : ''}
            <select class="dash-mode-select" data-dash-mode data-previous="${mode}" data-id="${a.id}" aria-label="Режим аккаунта">
              <option value="inherit" ${mode === 'inherit' ? 'selected' : ''}>Общий режим</option>
              <option value="powerful" ${mode === 'powerful' ? 'selected' : ''}>powerful</option>
              <option value="neutral" ${mode === 'neutral' ? 'selected' : ''}>neutral</option>
              <option value="chill" ${mode === 'chill' ? 'selected' : ''}>chill</option>
            </select>
            <select class="dash-mode-select dash-join-mode-select" data-dash-join-mode data-previous="${joinMode}" data-id="${a.id}" aria-label="Режим вступления">
              <option value="off" ${joinMode === 'off' ? 'selected' : ''}>Вступления выкл.</option>
              <option value="new" ${joinMode === 'new' ? 'selected' : ''}>Новый · 2–3 мин</option>
              <option value="careful" ${joinMode === 'careful' ? 'selected' : ''}>Осторожный · 1–2 мин</option>
              <option value="normal" ${joinMode === 'normal' ? 'selected' : ''}>Обычный · 30–60 сек</option>
            </select>
          </div>
        </div>`;
    }).join('');
    box.querySelectorAll('[data-profile]').forEach(btn => {
      btn.onclick = () => Accounts.action('profile', +btn.dataset.profile);
    });
    box.querySelectorAll('.row-expand').forEach(btn => {
      btn.onclick = () => {
        const hidden = btn.nextElementSibling.classList.toggle('hidden');
        btn.setAttribute('aria-expanded', String(!hidden));
      };
    });
    box.querySelectorAll('[data-dash-act]').forEach(b => {
      b.addEventListener('click', async () => {
        const id = +b.dataset.id;
        const act = b.dataset.act || b.dataset.dashAct;
        b.disabled = true;
        try {
          await API.post(`/accounts/${id}/${act}`);
          toast(act === 'start' ? 'Воркер запущен' : 'Воркер остановлен', 'ok');
          this.refresh();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      });
    });
    box.querySelectorAll('[data-dash-mode]').forEach(select => {
      select.addEventListener('change', async () => {
        const id = +select.dataset.id;
        const previous = select.dataset.previous || select.value;
        select.disabled = true;
        try {
          const result = await API.patch(`/accounts/${id}/mode`, { mode: select.value });
          select.dataset.previous = result.mode || select.value;
          toast('Режим аккаунта сохранён', 'ok');
        } catch (e) {
          select.value = previous;
          toast(e.message, 'error');
        } finally {
          select.disabled = false;
        }
      });
    });
    box.querySelectorAll('[data-dash-join-mode]').forEach(select => {
      select.addEventListener('change', async () => {
        const id = +select.dataset.id;
        const previous = select.dataset.previous || select.value;
        select.disabled = true;
        try {
          const result = await API.patch(`/accounts/${id}/join-mode`, { mode: select.value });
          select.dataset.previous = result.mode || select.value;
          const badge = select.closest('.dash-acc-row')?.querySelector('[data-join-remaining]');
          if (badge) {
            badge.dataset.joinRemaining = String(result.remaining_seconds || 0);
            const text = badge.querySelector('span');
            if (text) text.textContent = result.remaining_seconds > 0
              ? Accounts.formatTime(result.remaining_seconds)
              : 'готово к следующему';
          }
          toast('Режим вступления сохранён', 'ok');
        } catch (e) {
          select.value = previous;
          toast(e.message, 'error');
        } finally {
          select.disabled = false;
        }
      });
    });
  },

  async renderLogs() {
    const box = document.getElementById('dash-logs');
    if (!box) return;
    try {
      const data = await API.get('/logs?limit=25');
      const list = Array.isArray(data) ? data : (data.logs || []);
      if (!list.length) { box.innerHTML = '<div class="logs-empty">— нет записей —</div>'; return; }
      box.innerHTML = list.map(l => {
        const ts = (l.timestamp || '').slice(11, 19) || '--:--:--';
        let level = (l.level || 'info').toLowerCase();
        if (!['success', 'info', 'warning', 'error', 'debug', 'critical'].includes(level)) level = 'info';
        return `<div class="log-line ${level}">
          <span class="log-time">${escape(ts)}</span>
          <span class="log-level ${level}">${escape(level)}</span>
          <span class="log-msg">${escape(l.message || '')}</span>
        </div>`;
      }).join('');
    } catch (e) {
      box.innerHTML = `<div class="logs-empty">Ошибка: ${escape(e.message)}</div>`;
    }
  },

  async renderComments() {
    const box = document.getElementById('dash-comments-list');
    if (!box) return;
    try {
      const data = await API.get('/comments?limit=10');
      if (!Array.isArray(data) || !data.length) {
        box.innerHTML = '<div class="empty">Комментариев пока нет</div>';
        return;
      }
      box.innerHTML = data.map(c => {
        const channel = escape(c.channel || '—');
        const channelHtml = c.link
          ? `<a href="${escape(c.link)}" target="_blank" rel="noopener">${channel}</a>`
          : channel;
        return `<div class="dash-feed-row">
          <div class="dash-feed-channel">${channelHtml}<div class="dash-feed-account">${escape(c.account_phone || '—')}</div></div>
          <div class="dash-feed-text" title="${escape(c.comment_text || '')}">${escape(c.comment_text || '—')}</div>
          <div class="dash-feed-time">${escape((c.sent_at || '').slice(0, 16))}</div>
        </div>`;
      }).join('');
    } catch (e) {
      box.innerHTML = `<div class="empty">Ошибка: ${escape(e.message)}</div>`;
    }
  },

  async renderErrors() {
    const box = document.getElementById('dash-errors-list');
    if (!box) return;
    try {
      const data = await API.get('/logs?limit=20&level=error,critical');
      const list = Array.isArray(data) ? data : (data.logs || []);
      if (!list.length) {
        box.innerHTML = '<div class="empty">Ошибок нет</div>';
        return;
      }
      box.innerHTML = list.map(l => {
        const level = (l.level || 'error').toLowerCase();
        return `<div class="dash-feed-row dash-error-row">
          <span class="log-level ${escape(level)}">${escape(level)}</span>
          <div class="dash-error-message">${escape(l.message || '—')}</div>
          <div class="dash-error-account">${escape(l.phone || 'система')} · ${escape((l.timestamp || '').slice(0, 16))}</div>
        </div>`;
      }).join('');
    } catch (e) {
      box.innerHTML = `<div class="empty">Ошибка: ${escape(e.message)}</div>`;
    }
  },

  setBulkBusy(busy) {
    ['btn-dashboard-start-all', 'btn-dashboard-stop-all'].forEach(id => {
      const button = document.getElementById(id);
      if (button) button.disabled = busy;
    });
  },

  async runBulk(action) {
    if (this._bulkBusy) return;
    const accounts = this._lastAccounts.length ? this._lastAccounts : (Accounts.data || []);
    const critical = new Set(['banned', 'deactivated', 'frozen']);
    const targets = accounts.filter(a =>
      !critical.has(a.status) && (action === 'start' ? !a.is_running : a.is_running)
    );
    if (!targets.length) {
      toast(action === 'start' ? 'Нет доступных аккаунтов для запуска' : 'Нет работающих аккаунтов', 'info');
      return;
    }
    this._bulkBusy = true;
    this.setBulkBusy(true);
    let ok = 0;
    let failed = 0;
    try {
      for (const account of targets) {
        try {
          await API.post(`/accounts/${account.id}/${action}`);
          ok++;
        } catch (e) {
          failed++;
          console.warn(`[dashboard] ${action} account ${account.id}:`, e.message);
        }
      }
      await this.refresh();
      toast(
        `${action === 'start' ? 'Запущено' : 'Остановлено'}: ${ok}` +
        (failed ? `, ошибок: ${failed}` : ''),
        failed ? 'error' : 'ok'
      );
    } finally {
      this._bulkBusy = false;
      this.setBulkBusy(false);
    }
  },

  startAuto() {
    this.stopAuto();
    this._timer = setInterval(() => {
      const active = document.getElementById('tab-dashboard')?.classList.contains('active');
      if (active) this.refresh(true);
    }, 8000);
  },
  stopAuto() { if (this._timer) clearInterval(this._timer); this._timer = null; },
};
document.getElementById('btn-refresh-dashboard')?.addEventListener('click', () => Dashboard.refresh());
document.querySelectorAll('[data-goto-tab]').forEach(b => {
  b.addEventListener('click', () => gotoTab(b.dataset.gotoTab));
});
document.getElementById('btn-dashboard-start-all')?.addEventListener('click', () => Dashboard.runBulk('start'));
document.getElementById('btn-dashboard-stop-all')?.addEventListener('click', () => Dashboard.runBulk('stop'));
document.getElementById('btn-dashboard-refresh-all')?.addEventListener('click', async () => {
  await Promise.allSettled([Dashboard.refresh(), Accounts.refresh(), refreshStatus()]);
  toast('Главная обновлена', 'ok');
});
document.getElementById('btn-dashboard-pause')?.addEventListener('click', async () => {
  const checkbox = document.getElementById('global-pause-toggle');
  if (!checkbox) return;
  const button = document.getElementById('btn-dashboard-pause');
  const next = !checkbox.checked;
  button.disabled = true;
  try {
    await API.post('/settings', { global_pause: next });
    checkbox.checked = next;
    button.textContent = next ? 'Снять паузу' : 'Пауза';
    toast(next ? 'Глобальная пауза включена' : 'Глобальная пауза выключена', 'ok');
    Dashboard.refresh();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    button.disabled = false;
  }
});
document.getElementById('btn-dashboard-discovery')?.addEventListener('click', async () => {
  const button = document.getElementById('btn-dashboard-discovery');
  button.disabled = true;
  try {
    await API.post('/discovery/start');
    toast('Поиск каналов запущен', 'ok');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    button.disabled = false;
  }
});

// ============ HEADER STATUS ============
async function refreshStatus() {
  try {
    const h = await API.get('/health');
    const watcher = document.getElementById('status-watcher');
    watcher.classList.toggle('ok', !!h.watcher_running);
    watcher.classList.toggle('bad', !h.watcher_running);
    watcher.querySelector('.status-label').textContent =
      h.watcher_running ? 'Мониторинг включён' : 'Мониторинг выключен';

    const w = document.getElementById('status-workers');
    const running = h.workers_running ?? 0;
    const total = h.accounts >= 0 ? h.accounts : (h.workers_total ?? 0);
    w.classList.toggle('ok', running > 0);
    w.querySelector('.status-label').textContent = `Запущено: ${running} из ${total}`;

    const pause = document.getElementById('global-pause-toggle');
    pause.checked = !!h.global_pause;
    document.getElementById('m-pause').textContent = h.global_pause ? 'Включена' : 'Выключена';
    const dashPause = document.getElementById('btn-dashboard-pause');
    if (dashPause) dashPause.textContent = h.global_pause ? 'Снять паузу' : 'Пауза';

    document.getElementById('ch-watcher').textContent =
      h.watcher_running ? '✓' : '✗';
  } catch {
    /* ignore */
  }
}

// ============ HELPERS ============
function escape(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ============ SETTINGS & AI PROVIDER CONFIG ============
const DEFAULT_AI_PROVIDERS = [
  { id: 'openai', name: 'OpenAI (официальный API)', base_url: 'https://api.openai.com/v1', requires_key: true, key_placeholder: 'sk-proj-...', default_model: 'gpt-4.1-mini', models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4.1-nano', 'gpt-4o-mini', 'gpt-4o', 'gpt-5-mini', 'gpt-5', 'o4-mini'], hint: 'Прямой API OpenAI (platform.openai.com). Из РФ может требовать прокси/VPN.' },
  { id: 'openrouter', name: 'OpenRouter (все нейросети)', base_url: 'https://openrouter.ai/api/v1', requires_key: true, key_placeholder: 'sk-or-v1-...', default_model: 'google/gemini-2.5-flash', models: ['google/gemini-2.5-flash', 'google/gemini-2.5-flash-lite', 'openai/gpt-4.1-mini', 'openai/gpt-4o-mini', 'anthropic/claude-3.5-haiku', 'deepseek/deepseek-chat-v3-0324', 'x-ai/grok-3-mini-beta'], hint: 'Единый ключ ко всем моделям (OpenAI, Claude, Gemini, DeepSeek, Grok) на openrouter.ai.' },
  { id: 'routerai', name: 'RouterAI (РФ агрегатор)', base_url: 'https://routerai.ru/api/v1', requires_key: true, key_placeholder: 'sk-...', default_model: 'google/gemini-3-flash-preview', models: ['google/gemini-3-flash-preview', 'google/gemini-2.5-flash', 'google/gemini-2.5-flash-lite', 'openai/gpt-4.1-mini', 'openai/gpt-4o-mini', 'deepseek/deepseek-chat'], hint: 'Работает из РФ без VPN, оплата в рублях (routerai.ru).' },
  { id: 'proxyapi', name: 'ProxyAPI.ru (OpenAI в РФ)', base_url: 'https://openai.api.proxyapi.ru/v1', requires_key: true, key_placeholder: 'sk-...', default_model: 'gpt-4.1-mini', models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o', 'o4-mini'], hint: 'Доступ к OpenAI из РФ без VPN (proxyapi.ru).' },
  { id: 'gemini', name: 'Google Gemini (AI Studio)', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai', requires_key: true, key_placeholder: 'AIzaSy...', default_model: 'gemini-2.5-flash', models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-2.0-flash'], hint: 'Официальный ключ из Google AI Studio (aistudio.google.com).' },
  { id: 'deepseek', name: 'DeepSeek (официальный API)', base_url: 'https://api.deepseek.com/v1', requires_key: true, key_placeholder: 'sk-...', default_model: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'], hint: 'Официальный API platform.deepseek.com.' },
  { id: 'groq', name: 'Groq (сверхбыстрый API)', base_url: 'https://api.groq.com/openai/v1', requires_key: true, key_placeholder: 'gsk_...', default_model: 'llama-3.3-70b-versatile', models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'meta-llama/llama-4-scout-17b-16e-instruct'], hint: 'Мгновенная генерация на console.groq.com.' },
  { id: 'xai', name: 'xAI (Grok)', base_url: 'https://api.x.ai/v1', requires_key: true, key_placeholder: 'xai-...', default_model: 'grok-3-mini', models: ['grok-3-mini', 'grok-3', 'grok-2-latest'], hint: 'Официальный API xAI (console.x.ai).' },
  { id: 'mistral', name: 'Mistral AI', base_url: 'https://api.mistral.ai/v1', requires_key: true, key_placeholder: '...', default_model: 'mistral-small-latest', models: ['mistral-small-latest', 'mistral-medium-latest', 'pixtral-large-latest'], hint: 'Официальный API console.mistral.ai.' },
  { id: 'together', name: 'Together AI', base_url: 'https://api.together.xyz/v1', requires_key: true, key_placeholder: '...', default_model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-72B-Instruct-Turbo', 'deepseek-ai/DeepSeek-V3'], hint: 'Облако открытых моделей api.together.ai.' },
  { id: 'vsegpt', name: 'VseGPT / Polza / РФ-шлюзы', base_url: 'https://api.vsegpt.ru/v1', requires_key: true, key_placeholder: 'sk-or-vv-...', default_model: 'openai/gpt-4o-mini', models: ['openai/gpt-4o-mini', 'google/gemini-2.5-flash', 'deepseek/deepseek-chat'], hint: 'Российские шлюзы VseGPT / Polza / Bothub / AITunnel.' },
  { id: 'ollama', name: 'Ollama / LM Studio (локально)', base_url: 'http://127.0.0.1:11434/v1', requires_key: false, key_placeholder: 'не требуется (можно оставить пустым)', default_model: 'llama3.2', models: ['llama3.2', 'qwen2.5:7b', 'gemma3:12b', 'mistral'], hint: 'Локальная нейросеть на ПК: Ollama (:11434/v1) или LM Studio (:1234/v1).' },
  { id: 'custom', name: 'Свой сервис (Custom OpenAI-compatible URL)', base_url: '', requires_key: false, key_placeholder: 'sk-... (если требуется сервисом)', default_model: '', models: [], hint: 'Любой сервер с поддержкой OpenAI /chat/completions.' },
];

const Settings = {
  providers: DEFAULT_AI_PROVIDERS,
  providerProfiles: {},
  loadedModels: [],
  _currentProviderId: '',

  fields() { return Array.from(document.querySelectorAll('[data-setting]')); },

  getProvider(id) {
    return this.providers.find(p => p.id === id) || this.providers.find(p => p.id === 'custom') || DEFAULT_AI_PROVIDERS[0];
  },

  async ensureProvidersLoaded() {
    try {
      const r = await API.get('/settings/ai-providers');
      if (r && Array.isArray(r.providers) && r.providers.length) {
        this.providers = r.providers;
        const sel = document.getElementById('set-ai-provider');
        if (sel) {
          const cur = sel.value;
          sel.innerHTML = this.providers.map(p => `<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('');
          if (cur) sel.value = cur;
        }
      }
    } catch (_) { /* fallback на встроенный список */ }
  },

  async load() {
    await this.ensureProvidersLoaded();
    let data;
    try {
      data = await API.get('/settings');
    } catch (e) {
      console.log('[v0] Settings load error:', e.message);
      return;
    }
    this.providerProfiles = (data && typeof data.ai_provider_profiles === 'object' && data.ai_provider_profiles) ? { ...data.ai_provider_profiles } : {};
    for (const el of this.fields()) {
      const key = el.dataset.setting;
      if (!(key in data)) continue;
      const val = data[key];
      if (el.type === 'checkbox') {
        el.checked = !!val;
      } else if (val === null || val === undefined) {
        el.value = '';
      } else {
        el.value = val;
      }
    }
    this._currentProviderId = document.getElementById('set-ai-provider')?.value || data.ai_provider || 'routerai';
    // Глобальная пауза
    const pause = document.getElementById('global-pause-toggle');
    if (pause && 'global_pause' in data) pause.checked = !!data.global_pause;
    this.syncAIUI();
    // Включаем автосохранение всех полей
    this.wireAutoSave();
  },

  syncAIUI() {
    const provSel = document.getElementById('set-ai-provider');
    const urlInput = document.getElementById('set-gemini-base-url');
    const keyInput = document.getElementById('set-gemini-api-key');
    const modelInput = document.getElementById('set-gemini-model');
    const hintEl = document.getElementById('ai-provider-hint');
    const badgeEl = document.getElementById('ai-active-badge');
    if (!provSel) return;

    const p = this.getProvider(provSel.value);
    if (hintEl) hintEl.textContent = p.hint || '';
    if (keyInput && p.key_placeholder) keyInput.placeholder = p.key_placeholder;
    if (urlInput && p.base_url) urlInput.placeholder = p.base_url;
    if (modelInput && p.default_model) modelInput.placeholder = p.default_model;

    const activeModel = (modelInput?.value || '').trim() || p.default_model || 'модель не задана';
    if (badgeEl) {
      badgeEl.textContent = `${p.name.split(' (')[0]} · ${activeModel}`;
      badgeEl.className = 'pill good';
    }

    this.renderModelSuggestions(p);
  },

  renderModelSuggestions(provider) {
    const chipsWrap = document.getElementById('ai-preset-chips');
    const datalist = document.getElementById('ai-models-datalist');
    const modelInput = document.getElementById('set-gemini-model');
    const curModel = (modelInput?.value || '').trim();
    const presets = Array.isArray(provider?.models) ? provider.models : [];

    const allModels = Array.from(new Set([...presets, ...this.loadedModels]));
    if (datalist) {
      datalist.innerHTML = allModels.slice(0, 250).map(m => `<option value="${escape(m)}"></option>`).join('');
    }
    if (chipsWrap) {
      const chipModels = presets.length ? presets : this.loadedModels.slice(0, 8);
      if (!chipModels.length) {
        chipsWrap.innerHTML = '<span class="muted small">Введите название модели или нажмите «Загрузить модели с API»</span>';
      } else {
        chipsWrap.innerHTML = chipModels.map(m =>
          `<button type="button" class="ai-chip ${m === curModel ? 'active' : ''}" data-model="${escape(m)}">${escape(m)}</button>`
        ).join('');
        chipsWrap.querySelectorAll('.ai-chip').forEach(btn => {
          btn.addEventListener('click', async () => {
            const chosen = btn.dataset.model;
            if (modelInput) modelInput.value = chosen;
            this.rememberCurrentProviderDraft();
            this.syncAIUI();
            await this.saveAIConfigQuiet('Модель выбрана: ' + chosen);
          });
        });
      }
    }
  },

  rememberCurrentProviderDraft() {
    const pid = this._currentProviderId || document.getElementById('set-ai-provider')?.value;
    if (!pid) return;
    this.providerProfiles[pid] = {
      base_url: (document.getElementById('set-gemini-base-url')?.value || '').trim(),
      api_key: (document.getElementById('set-gemini-api-key')?.value || '').trim(),
      model: (document.getElementById('set-gemini-model')?.value || '').trim(),
    };
  },

  async onProviderChanged() {
    this.rememberCurrentProviderDraft();

    const provSel = document.getElementById('set-ai-provider');
    const urlInput = document.getElementById('set-gemini-base-url');
    const keyInput = document.getElementById('set-gemini-api-key');
    const modelInput = document.getElementById('set-gemini-model');
    if (!provSel) return;

    const newId = provSel.value;
    this._currentProviderId = newId;
    const p = this.getProvider(newId);
    const saved = this.providerProfiles[newId] || {};

    if (urlInput) {
      urlInput.value = saved.base_url || p.base_url || (newId === 'custom' ? urlInput.value : '');
    }
    if (keyInput) {
      keyInput.value = saved.api_key || '';
    }
    if (modelInput) {
      modelInput.value = saved.model || p.default_model || '';
    }

    this.loadedModels = [];
    document.getElementById('ai-loaded-models-wrap')?.classList.add('hidden');
    this.syncAIUI();
    await this.saveAIConfigQuiet(`Сервис переключён на «${p.name}»`);
  },

  async saveAIConfigQuiet(toastMsg) {
    const payload = {
      ai_provider: document.getElementById('set-ai-provider')?.value || 'custom',
      gemini_base_url: (document.getElementById('set-gemini-base-url')?.value || '').trim(),
      gemini_api_key: (document.getElementById('set-gemini-api-key')?.value || '').trim(),
      gemini_model: (document.getElementById('set-gemini-model')?.value || '').trim(),
    };
    try {
      await API.post('/settings', payload);
      this.rememberCurrentProviderDraft();
      if (toastMsg) toast(toastMsg, 'ok');
    } catch (e) {
      toast(e.message, 'error');
    }
  },

  async loadModelsFromAPI() {
    const btn = document.getElementById('btn-load-ai-models');
    const wrap = document.getElementById('ai-loaded-models-wrap');
    const sel = document.getElementById('ai-loaded-models-select');
    const cnt = document.getElementById('ai-loaded-models-count');
    const filterInput = document.getElementById('ai-loaded-models-filter');
    if (btn) { btn.disabled = true; btn.textContent = 'Загрузка…'; }
    try {
      const body = {
        ai_provider: document.getElementById('set-ai-provider')?.value || '',
        gemini_base_url: (document.getElementById('set-gemini-base-url')?.value || '').trim(),
        gemini_api_key: (document.getElementById('set-gemini-api-key')?.value || '').trim(),
      };
      const r = await API.post('/settings/ai-models', body);
      const models = Array.isArray(r.models) ? r.models : [];
      this.loadedModels = models;
      this.syncAIUI();

      if (models.length && wrap && sel) {
        wrap.classList.remove('hidden');
        if (filterInput) filterInput.value = '';
        this.fillLoadedModelsSelect('');
        if (cnt) cnt.textContent = `(${models.length})`;
      }

      if (r.status === 'ok') {
        toast(`Загружено моделей с API: ${models.length}`, 'ok');
      } else {
        toast(r.message || 'Не удалось загрузить модели с сервера', 'error');
      }
    } catch (e) {
      toast(`Ошибка загрузки моделей: ${e.message}`, 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Загрузить модели с API'; }
    }
  },

  fillLoadedModelsSelect(query) {
    const sel = document.getElementById('ai-loaded-models-select');
    const curModel = (document.getElementById('set-gemini-model')?.value || '').trim();
    if (!sel) return;
    const q = (query || '').trim().toLowerCase();
    const filtered = q ? this.loadedModels.filter(m => m.toLowerCase().includes(q)) : this.loadedModels;
    if (!filtered.length) {
      sel.innerHTML = '<option value="">— ничего не найдено —</option>';
      return;
    }
    sel.innerHTML = '<option value="">— выберите модель из списка (' + filtered.length + ') —</option>' +
      filtered.slice(0, 400).map(m => `<option value="${escape(m)}" ${m === curModel ? 'selected' : ''}>${escape(m)}</option>`).join('');
  },

  collect() {
    const payload = {};
    for (const el of this.fields()) {
      const key = el.dataset.setting;
      if (el.type === 'checkbox') {
        payload[key] = el.checked;
      } else if (el.type === 'number') {
        const raw = el.value.trim();
        if (raw === '') continue;            // пустое число не отправляем
        const num = Number(raw);
        if (!Number.isNaN(num)) payload[key] = num;
      } else {
        payload[key] = el.value;
      }
    }
    return payload;
  },

  async save() {
    const btn = document.getElementById('btn-save-settings');
    const payload = this.collect();
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Сохранение…';
    try {
      await API.post('/settings', payload);
      this.rememberCurrentProviderDraft();
      this.syncAIUI();
      toast('Все настройки сохранены', 'ok');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  },

  // Человекочитаемое название поля для уведомлений
  fieldLabel(el) {
    const row = el.closest('.toggle-row, .form-row');
    if (row) {
      const t = row.querySelector('.toggle-title, label');
      if (t) return t.textContent.trim().replace(/\s+/g, ' ');
    }
    return el.dataset.setting;
  },

  // Автосохранение одного поля при изменении
  async autoSave(el) {
    const key = el.dataset.setting;
    if (key === 'ai_provider') {
      await this.onProviderChanged();
      return;
    }
    let value;
    if (el.type === 'checkbox') {
      value = el.checked;
    } else if (el.type === 'number') {
      const raw = el.value.trim();
      if (raw === '') return;                 // пустое число не трогаем
      const num = Number(raw);
      if (Number.isNaN(num)) { toast('Некорректное число', 'error'); return; }
      value = num;
    } else {
      value = el.value;
    }
    const name = this.fieldLabel(el);
    try {
      if (['gemini_base_url', 'gemini_api_key', 'gemini_model'].includes(key)) {
        await this.saveAIConfigQuiet(`«${name}» сохранено`);
        this.syncAIUI();
        return;
      }
      await API.post('/settings', { [key]: value });
      if (el.type === 'checkbox') {
        toast(`«${name}» — ${value ? 'включено' : 'выключено'}`, 'ok');
      } else {
        toast(`«${name}» сохранено`, 'ok');
      }
    } catch (e) {
      toast(`Не удалось сохранить «${name}»: ${e.message}`, 'error');
      // Откатываем визуальное состояние переключателя
      if (el.type === 'checkbox') el.checked = !el.checked;
    }
  },

  // Навешивает автосохранение на все поля с data-setting
  wireAutoSave() {
    for (const el of this.fields()) {
      if (el.dataset.autosaveWired) continue;
      el.dataset.autosaveWired = '1';
      el.addEventListener('change', () => this.autoSave(el));
    }
  },

  async testAI() {
    const out = document.getElementById('settings-test-result');
    const btns = [
      document.getElementById('btn-test-ai'),
      document.getElementById('btn-test-ai-card'),
      document.getElementById('btn-run-ai-test'),
    ].filter(Boolean);
    btns.forEach(b => { b.disabled = true; });
    if (out) {
      out.innerHTML = '<div class="ai-test-card"><span class="muted">⏳ Отправляю тестовый запрос к нейросети…</span></div>';
    }
    try {
      // Сохраняем текущие настройки перед проверкой
      const currentPayload = this.collect();
      await API.post('/settings', currentPayload);
      this.rememberCurrentProviderDraft();
      this.syncAIUI();

      const promptVal = (document.getElementById('ai-test-prompt')?.value || '').trim();
      const r = await API.post('/settings/test-ai', {
        ai_provider: currentPayload.ai_provider,
        gemini_base_url: currentPayload.gemini_base_url,
        gemini_api_key: currentPayload.gemini_api_key,
        gemini_model: currentPayload.gemini_model,
        prompt: promptVal,
      });
      const ok = r.status === 'ok' || r.status === 'success';
      if (out) {
        const meta = [
          `<span class="pill ${ok ? 'good' : 'bad'}">${ok ? '✓ Подключено' : '✕ Ошибка'}</span>`,
          r.latency_ms !== undefined ? `<span class="pill">${escape(String(r.latency_ms))} мс</span>` : '',
          r.provider ? `<span class="pill">${escape(r.provider)}</span>` : '',
          r.model ? `<span class="pill">${escape(r.model)}</span>` : '',
        ].filter(Boolean).join('');
        const endpointLine = r.base_url ? `<div class="muted small">Endpoint: <code>${escape(r.base_url)}/chat/completions</code></div>` : '';
        const bodyBlock = ok
          ? `<div class="ai-test-reply">${escape(r.reply || r.message || 'OK')}</div>`
          : `<div class="ai-test-reply" style="color:var(--bad)">${escape(r.message || 'Ошибка проверки')}</div>`;
        out.innerHTML = `<div class="ai-test-card ${ok ? 'ok' : 'err'}"><div class="ai-test-meta">${meta}</div>${endpointLine}${bodyBlock}</div>`;
      }
      toast(r.message || (ok ? 'Нейросеть отвечает' : 'Ошибка нейросети'), ok ? 'ok' : 'error');
    } catch (e) {
      if (out) {
        out.innerHTML = `<div class="ai-test-card err"><span class="pill bad">Ошибка</span> <span style="margin-left:8px">${escape(e.message)}</span></div>`;
      }
      toast(e.message, 'error');
    } finally {
      btns.forEach(b => { b.disabled = false; });
    }
  },
};

document.getElementById('btn-save-settings')?.addEventListener('click', () => Settings.save());
document.getElementById('btn-save-behavior')?.addEventListener('click', () => Settings.save());
document.getElementById('btn-test-ai')?.addEventListener('click', () => Settings.testAI());
document.getElementById('btn-test-ai-card')?.addEventListener('click', () => Settings.testAI());
document.getElementById('btn-run-ai-test')?.addEventListener('click', () => Settings.testAI());
document.getElementById('btn-load-ai-models')?.addEventListener('click', () => Settings.loadModelsFromAPI());
document.getElementById('btn-reset-ai-url')?.addEventListener('click', async () => {
  const provId = document.getElementById('set-ai-provider')?.value || 'routerai';
  const p = Settings.getProvider(provId);
  const urlInput = document.getElementById('set-gemini-base-url');
  if (urlInput && p.base_url) {
    urlInput.value = p.base_url;
    await Settings.saveAIConfigQuiet('Восстановлен стандартный URL: ' + p.base_url);
    Settings.syncAIUI();
  }
});
document.getElementById('btn-toggle-ai-key')?.addEventListener('click', (e) => {
  const inp = document.getElementById('set-gemini-api-key');
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  e.currentTarget.textContent = show ? 'Скрыть' : 'Показать';
});
document.getElementById('ai-loaded-models-filter')?.addEventListener('input', (e) => {
  Settings.fillLoadedModelsSelect(e.target.value);
});
document.getElementById('ai-loaded-models-select')?.addEventListener('change', async (e) => {
  const chosen = e.target.value;
  if (!chosen) return;
  const modelInput = document.getElementById('set-gemini-model');
  if (modelInput) modelInput.value = chosen;
  Settings.syncAIUI();
  await Settings.saveAIConfigQuiet('Модель выбрана: ' + chosen);
});
document.getElementById('set-gemini-model')?.addEventListener('input', () => {
  Settings.syncAIUI();
});
document.getElementById('btn-apply-mode-all')?.addEventListener('click', async () => {
  const modeSel = document.getElementById('set-work-mode');
  const chosen = modeSel ? modeSel.value : 'neutral';
  try {
    await API.post('/settings', { work_mode: chosen });
    const accs = await API.get('/accounts');
    for (const a of (accs || [])) {
      if (a.work_mode_override) {
        await API.patch(`/accounts/${a.id}/mode`, { mode: 'inherit' });
      }
    }
    toast(`Режим «${chosen}» применён ко всем аккаунтам`, 'ok');
    Accounts.refresh();
  } catch (e) {
    toast(e.message, 'error');
  }
});
document.getElementById('global-pause-toggle')?.addEventListener('change', async (e) => {
  try {
    await API.post('/settings', { global_pause: e.target.checked });
    toast(e.target.checked ? 'Глобальная пауза включена' : 'Глобальная пауза выключена', 'ok');
  } catch (err) {
    toast(err.message, 'error');
    e.target.checked = !e.target.checked;
  }
});

// ============ SHARED HELPERS ============
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Заполняет <select> списком аккаунтов из Accounts.data
function accSelectFill(selId, { includeAll = false } = {}) {
  const sel = document.getElementById(selId);
  if (!sel) return;
  const prev = sel.value;
  const accs = Accounts.data || [];
  let html = includeAll ? '<option value="">Все аккаунты</option>' : '';
  html += accs.map(a =>
    `<option value="${a.id}">${escape(a.phone || ('acc ' + a.id))}${a.is_running ? '' : ' (не запущен)'}</option>`
  ).join('');
  sel.innerHTML = html || '<option value="">Нет аккаунтов</option>';
  if (prev && accs.some(a => String(a.id) === prev)) sel.value = prev;
}

function accPhone(id) {
  const a = (Accounts.data || []).find(x => String(x.id) === String(id));
  return a ? (a.phone || ('acc ' + id)) : ('acc ' + id);
}

// ============ STATS ============
async function refreshAfterStateReset() {
  const jobs = [Stats.refresh(), Accounts.refresh(), Dashboard.refresh(), Logs.refresh()];
  if (document.getElementById('tab-comments')?.classList.contains('active')) {
    jobs.push(Comments.refresh());
  }
  await Promise.allSettled(jobs);
}

async function clearStatsAction() {
  if (!confirm('Очистить отчётную статистику и логи? Баны и рабочее состояние сохранятся.')) return;
  try {
    const r = await API.post('/admin/clear-stats');
    toast((r && r.message) || 'Очищено', 'ok');
    await refreshAfterStateReset();
  } catch (e) { toast(e.message, 'error'); }
}

async function resetOperationalAction() {
  if (!confirm(
    'Сбросить локальные баны каналов, обработанные посты и rate-limit? ' +
    'Воркеры будут остановлены и запущены заново. Telegram-статусы, каналы и настройки не изменятся.'
  )) return;
  try {
    const r = await API.post('/admin/reset-operational-state');
    toast((r && r.message) || 'Рабочие состояния сброшены', 'ok');
    await refreshAfterStateReset();
  } catch (e) { toast(e.message, 'error'); }
}

const Stats = {
  async refresh() {
    try {
      const g = await API.get('/stats/global');
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = (v ?? 0).toLocaleString('ru-RU'); };
      set('st-total-channels', g.total_channels);
      set('st-open-channels', g.open_comments_channels);
      set('st-accounts', g.total_accounts);
      set('st-total-comments', g.total_comments);
      set('st-total-likes', g.total_likes);
      set('st-new-today', g.new_channels_today);
    } catch (e) { toast(e.message, 'error'); }

    try {
      const h = await API.get('/stats/24h');
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = (v ?? 0).toLocaleString('ru-RU'); };
      set('st-comments-24h', h.comments_24h);
      set('st-success-today', h.success_today);
      set('st-errors-today', h.errors_today);
      set('st-likes-24h', h.likes_24h);
      set('st-channels-24h', h.channels_commented_24h);
      set('st-new-24h', h.new_channels_24h);

      const tbody = document.getElementById('st-accounts-tbody');
      const act = h.accounts_activity || [];
      if (!act.length) {
        tbody.innerHTML = `<tr><td colspan="2" class="empty">Нет активности</td></tr>`;
      } else {
        tbody.innerHTML = act.map(a =>
          `<tr><td>${escape(accPhone(a.account_id))}</td><td>${(a.comments || 0).toLocaleString('ru-RU')}</td></tr>`
        ).join('');
      }
    } catch (e) { /* ignore */ }
  },
};
document.getElementById('btn-refresh-stats')?.addEventListener('click', () => Stats.refresh());
document.getElementById('btn-clear-stats')?.addEventListener('click', clearStatsAction);
document.getElementById('btn-reset-operational')?.addEventListener('click', resetOperationalAction);
document.getElementById('btn-dashboard-clear-stats')?.addEventListener('click', clearStatsAction);
document.getElementById('btn-dashboard-reset-operational')?.addEventListener('click', resetOperationalAction);

// ============ COMMENTS ============
const Comments = {
  data: [],
  expanded: new Set(),
  COLLAPSE_AT: 160,
  async refresh() {
    const tbody = document.getElementById('comments-tbody');
    const accId = document.getElementById('cm-acc-select').value;
    try {
      this.data = await API.get('/comments' + (accId ? `?account_id=${accId}` : ''));
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty">Ошибка: ${escape(e.message)}</td></tr>`;
      return;
    }
    this.render();
  },
  renderTextCell(c) {
    const full = c.comment_text || '';
    const long = full.length > this.COLLAPSE_AT || full.split('\n').length > 3;
    const open = this.expanded.has(c.id);
    const clampedClass = long && !open ? ' is-clamped' : '';
    const btn = long
      ? `<button type="button" class="comment-expand" data-expand="${c.id}" aria-expanded="${open ? 'true' : 'false'}">${open ? 'Свернуть' : 'Показать полностью'}</button>`
      : '';
    return `<div class="comment-text-cell">
      <div class="comment-text${clampedClass}" id="comment-text-${c.id}">${escape(full)}</div>
      ${btn}
    </div>`;
  },
  render() {
    const q = (document.getElementById('comments-search').value || '').toLowerCase().trim();
    const tbody = document.getElementById('comments-tbody');
    let rows = this.data;
    if (q) rows = rows.filter(c =>
      (c.comment_text || '').toLowerCase().includes(q) ||
      (c.channel || '').toLowerCase().includes(q));
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty">Нет комментариев</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(c => {
      const ch = escape(c.channel || '—');
      const chCell = c.link ? `<a href="${escape(c.link)}" target="_blank" rel="noopener">${ch}</a>` : ch;
      const typeLabel = c.message_type === 'chat' ? '<span class="pill">чат</span>' : '<span class="pill good">коммент</span>';
      return `
        <tr>
          <td>${chCell}<div class="muted small">${escape(c.account_phone || '')}</div></td>
          <td>${this.renderTextCell(c)}</td>
          <td>${typeLabel}</td>
          <td class="muted small">${escape((c.sent_at || '').slice(0, 16))}</td>
          <td>
            <button type="button" class="btn btn-ghost btn-sm" data-edit="${c.id}" title="Редактировать" aria-label="Редактировать комментарий">✎</button>
            <button type="button" class="btn btn-ghost btn-sm" data-del="${c.id}" title="Удалить" aria-label="Удалить комментарий">×</button>
          </td>
        </tr>`;
    }).join('');
    tbody.querySelectorAll('[data-expand]').forEach(b => {
      b.addEventListener('click', () => {
        const id = +b.dataset.expand;
        if (this.expanded.has(id)) this.expanded.delete(id);
        else this.expanded.add(id);
        this.render();
      });
    });
    tbody.querySelectorAll('[data-edit]').forEach(b => {
      b.addEventListener('click', () => this.edit(+b.dataset.edit));
    });
    tbody.querySelectorAll('[data-del]').forEach(b => {
      b.addEventListener('click', () => this.remove(+b.dataset.del));
    });
  },
  async edit(id) {
    const c = this.data.find(x => x.id === id);
    const current = c ? c.comment_text : '';
    const next = prompt('Новый текст комментария:', current || '');
    if (next === null || next.trim() === '' || next === current) return;
    try {
      const r = await API.put(`/comments/${id}`, { new_text: next.trim() });
      toast((r && r.message) || 'Отредактировано', 'ok');
      this.refresh();
    } catch (e) { toast(e.message, 'error'); }
  },
  async remove(id) {
    if (!confirm('Удалить комментарий (в том числе из Telegram, если аккаунт запущен)?')) return;
    try {
      await API.del(`/comments/${id}`);
      toast('Удалён', 'ok');
      this.refresh();
    } catch (e) { toast(e.message, 'error'); }
  },
};
document.getElementById('btn-refresh-comments')?.addEventListener('click', () => Comments.refresh());
document.getElementById('cm-acc-select')?.addEventListener('change', () => Comments.refresh());
document.getElementById('comments-search')?.addEventListener('input', () => Comments.render());

// ============ PENDING (заявки на модерации) ============
const Pending = {
  async refresh() {
    const tbody = document.getElementById('pending-tbody');
    if (!tbody) return;
    let rows;
    try {
      rows = await API.get('/discovery/pending');
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty">Ошибка: ${escape(e.message)}</td></tr>`;
      return;
    }
    const countEl = document.getElementById('pending-count');
    if (countEl) countEl.textContent = rows.length;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty">Нет заявок</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(p => `
      <tr>
        <td>${escape(p.channel_title || ('+' + (p.invite_hash || '')))}</td>
        <td class="muted small">${escape(accPhone(p.account_id))}</td>
        <td><span class="pill">${escape(p.status || 'pending')}</span></td>
        <td class="muted small">${escape((p.requested_at || '').slice(0, 16))}</td>
        <td class="muted small">${p.check_count || 0}</td>
      </tr>`).join('');
  },
};

// ============ CHANNEL FILTER ============
const ChannelFilter = {
  _poll: null,
  criteria() {
    return {
      min_subscribers: +document.getElementById('flt-min-subs').value || 0,
      min_avg_views: +document.getElementById('flt-min-views').value || 0,
      max_days_since_last_post: +document.getElementById('flt-max-days').value || 7,
      min_posts_per_week: +document.getElementById('flt-min-posts').value || 0,
      require_open_comments: document.getElementById('flt-open-comments').checked,
      junk_filter: document.getElementById('flt-junk').checked,
    };
  },
  async start() {
    const raw = (document.getElementById('flt-channels').value || '').trim();
    const channels = raw ? raw.split('\n').map(s => s.trim()).filter(Boolean) : null;
    try {
      const r = await API.post('/api/channels/filter/start', { channels, criteria: this.criteria() });
      toast(`Фильтрация запущена (${r.total || 0} каналов)`, 'ok');
      document.getElementById('filter-results-wrap').style.display = 'none';
      this.startPolling();
    } catch (e) { toast(e.message, 'error'); }
  },
  startPolling() {
    this.stopPolling();
    this._poll = setInterval(() => this.pollProgress(), 1500);
  },
  stopPolling() { if (this._poll) { clearInterval(this._poll); this._poll = null; } },
  async pollProgress() {
    try {
      const p = await API.get('/api/channels/filter/progress');
      const el = document.getElementById('filter-progress');
      el.textContent = `Обработано ${p.processed || 0}/${p.total || 0} · прошло ${p.passed || 0} · отсеяно ${p.rejected || 0} · ошибок ${p.errors || 0}`;
      if (!p.running && (p.processed || 0) >= (p.total || 0) && (p.total || 0) > 0) {
        this.stopPolling();
        this.loadResults();
      }
    } catch (e) { this.stopPolling(); }
  },
  async loadResults() {
    try {
      const r = await API.get('/api/channels/filter/results');
      const wrap = document.getElementById('filter-results-wrap');
      const tbody = document.getElementById('filter-results-tbody');
      if (!r.results || !r.results.length) { wrap.style.display = 'none'; return; }
      wrap.style.display = '';
      tbody.innerHTML = r.results.slice(0, 500).map(x => {
        const cls = x.status === 'passed' ? 'good' : (x.status === 'rejected' ? 'bad' : '');
        return `<tr>
          <td>${escape(x.channel || '')}</td>
          <td><span class="pill ${cls}">${escape(x.status || '')}</span></td>
          <td class="muted small">${escape(x.reason || '')}</td>
        </tr>`;
      }).join('');
    } catch (e) { /* ignore */ }
  },
  async stop() {
    try { await API.post('/api/channels/filter/stop'); this.stopPolling(); toast('Остановлено', 'ok'); }
    catch (e) { toast(e.message, 'error'); }
  },
  async apply() {
    if (!confirm('Удалить все отсеянные (rejected) каналы из базы?')) return;
    try {
      const r = await API.post('/api/channels/filter/apply');
      toast(`Удалено каналов: ${r.removed ?? r.deleted ?? 0}`, 'ok');
      Channels.refresh();
    } catch (e) { toast(e.message, 'error'); }
  },
};
document.getElementById('btn-filter-start')?.addEventListener('click', (e) => { e.preventDefault(); ChannelFilter.start(); });
document.getElementById('btn-filter-stop')?.addEventListener('click', (e) => { e.preventDefault(); ChannelFilter.stop(); });
document.getElementById('btn-filter-apply')?.addEventListener('click', (e) => { e.preventDefault(); ChannelFilter.apply(); });

// ============ INVITER ============
const Inviter = {
  accId() { return document.getElementById('inv-acc-select').value; },
  users: [],
  async refresh() {
    accSelectFill('inv-acc-select');
    const id = this.accId();
    if (!id) {
      this.users = [];
      this.renderUsers();
      this.updateStartEnabled();
      return;
    }
    try {
      const s = await API.get(`/accounts/${id}/inviter/stats`);
      document.getElementById('inv-parsed').textContent = (s.total ?? 0);
      document.getElementById('inv-invited').textContent = (s.success ?? 0);
      document.getElementById('inv-errors').textContent = (s.errors ?? 0);
      document.getElementById('inv-today').textContent = (s.today_count ?? 0);
    } catch (e) { /* ignore */ }
    await Promise.all([this.loadChats(), this.loadUsers()]);
    this.updateStartEnabled();
  },
  async loadChats() {
    const id = this.accId();
    const sel = document.getElementById('inv-chats-select');
    if (!sel) return;
    if (!id) { sel.innerHTML = '<option value="">Выберите аккаунт</option>'; return; }
    sel.innerHTML = '<option value="">— загрузка —</option>';
    try {
      const chats = await API.get(`/accounts/${id}/inviter/chats`);
      sel.innerHTML = '<option value="">— выберите чат-источник —</option>' +
        (chats || []).map(c => {
          const uname = c.username ? ('@' + String(c.username).replace(/^@/, '')) : '';
          // Prefer @username for source parse; keep numeric id in data-id for target resolve
          const val = uname || String(c.id ?? '');
          const label = (c.title || uname || c.id) + (c.id != null ? ` (${c.id})` : '');
          return `<option value="${escape(val)}" data-id="${escape(String(c.id ?? ''))}">${escape(label)}</option>`;
        }).join('');
    } catch (e) { sel.innerHTML = '<option value="">Не удалось загрузить (аккаунт запущен?)</option>'; }
  },
  async loadUsers() {
    const id = this.accId();
    if (!id) { this.users = []; this.renderUsers(); return; }
    try {
      this.users = await API.get(`/accounts/${id}/inviter/users?limit=200`) || [];
    } catch (e) {
      this.users = [];
    }
    this.renderUsers();
  },
  renderUsers() {
    const tbody = document.getElementById('inv-users-tbody');
    const countEl = document.getElementById('inv-users-count');
    if (!tbody) return;
    const n = this.users.length;
    if (countEl) countEl.textContent = n ? `${n} (показано до 200)` : '0';
    if (!n) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty">Нет спарсенных кандидатов</td></tr>`;
      return;
    }
    tbody.innerHTML = this.users.map(u => {
      const name = [u.first_name, u.last_name].filter(Boolean).join(' ') || '—';
      const uname = u.username ? '@' + String(u.username).replace(/^@/, '') : '—';
      const src = u.source_chat_title || u.source_chat_id || '—';
      return `<tr>
        <td class="mono">${escape(String(u.user_id ?? u.id ?? '—'))}</td>
        <td>${escape(uname)}</td>
        <td>${escape(name)}</td>
        <td class="muted small">${escape(String(src))}</td>
      </tr>`;
    }).join('');
  },
  updateStartEnabled() {
    const btn = document.getElementById('btn-invite-start');
    if (!btn) return;
    const source = (document.getElementById('inv-source-override')?.value
      || document.getElementById('inv-source-chat')?.value || '').trim();
    const target = (document.getElementById('inv-target-channel')?.value || '').trim();
    const hasCandidates = this.users.length > 0 || !!source;
    btn.disabled = !target || !hasCandidates;
  },
};

document.getElementById('btn-refresh-inviter')?.addEventListener('click', () => Inviter.refresh());
document.getElementById('inv-acc-select')?.addEventListener('change', () => Inviter.refresh());
document.getElementById('inv-chats-select')?.addEventListener('change', (e) => {
  const sourceInput = document.getElementById('inv-source-chat');
  if (sourceInput && e.target.value) sourceInput.value = e.target.value;
  const override = document.getElementById('inv-source-override');
  if (override && e.target.value && !override.value) override.value = e.target.value;
  Inviter.updateStartEnabled();
});
['inv-source-chat', 'inv-source-override', 'inv-target-channel'].forEach(id => {
  document.getElementById(id)?.addEventListener('input', () => Inviter.updateStartEnabled());
});
document.getElementById('form-parse-users')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = Inviter.accId();
  if (!id) { toast('Выберите аккаунт', 'error'); return; }
  const chat = (e.target.chat_id.value || '').trim();
  const status = document.getElementById('parse-status');
  status.textContent = 'Парсинг…';
  try {
    const r = await API.post(`/accounts/${id}/inviter/parse`, { chat_id: chat });
    status.textContent = `Спарсено: ${r.parsed_count ?? 0}`;
    toast(`Спарсено пользователей: ${r.parsed_count ?? 0}`, 'ok');
    await Inviter.refresh();
  } catch (err) { status.textContent = ''; toast(err.message, 'error'); }
});
document.getElementById('form-invite-start')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = Inviter.accId();
  if (!id) { toast('Выберите аккаунт', 'error'); return; }
  const targetRaw = (e.target.channel_id.value || '').trim();
  const sourceRaw = (e.target.source_chat_id.value || '').trim() || null;
  const dailyLimit = e.target.daily_limit.value ? +e.target.daily_limit.value : null;
  const candidateCount = Inviter.users.length;
  if (!targetRaw) { toast('Укажите целевой канал/группу', 'error'); return; }
  if (!sourceRaw && !candidateCount) {
    toast('Нет источника и нет спарсенных кандидатов', 'error');
    return;
  }

  const limitLabel = dailyLimit != null ? dailyLimit : 'по умолчанию';
  const srcLabel = sourceRaw || 'уже спарсенные кандидаты';
  if (!confirm(
    `Запустить инвайт?\n\nИсточник: ${srcLabel}\nЦель: ${targetRaw}\nКандидатов в списке: ${candidateCount}\nЛимит: ${limitLabel}\n\nЦель будет проверена Telegram перед запуском. Ограничения не обходятся. Продолжить?`
  )) return;

  const body = {
    channel_id: targetRaw,
    source_chat_id: sourceRaw || null,
    daily_limit: dailyLimit,
  };
  try {
    const r = await API.post(`/accounts/${id}/inviter/start`, body);
    toast((r && r.message) || 'Инвайт запущен', 'ok');
    Inviter.refresh();
  } catch (err) { toast(err.message, 'error'); }
});

// ============ MASS SEND ============
const MassSend = {
  accId() { return document.getElementById('ms-acc-select').value; },
  dmPreview: null,
  groupPreview: null,
  _timers: {},

  async refresh() {
    accSelectFill('ms-acc-select');
    const tbody = document.getElementById('ms-campaigns-tbody');
    const id = this.accId();
    if (!id) { tbody.innerHTML = `<tr><td colspan="6" class="empty">Выберите аккаунт</td></tr>`; return; }
    try {
      const camps = await API.get(`/accounts/${id}/mass-send/campaigns`);
      if (!camps || !camps.length) { tbody.innerHTML = `<tr><td colspan="6" class="empty">Нет кампаний</td></tr>`; return; }
      const rows = await Promise.all(camps.map(async c => {
        let st = {};
        try { st = await API.get(`/accounts/${id}/mass-send/campaigns/${c.id}/stats`); } catch {}
        return `<tr>
          <td>${c.id}</td>
          <td>${escape(c.name || '—')}</td>
          <td>${escape(c.target_type || '—')}</td>
          <td><span class="pill">${escape(c.status || '—')}</span></td>
          <td>${st.sent ?? 0}</td>
          <td>${st.errors ?? 0}</td>
        </tr>`;
      }));
      tbody.innerHTML = rows.join('');
    } catch (e) { tbody.innerHTML = `<tr><td colspan="6" class="empty">Ошибка: ${escape(e.message)}</td></tr>`; }
  },

  /** Split raw text into tokens (comma / whitespace / newlines). */
  tokenize(raw) {
    return (raw || '')
      .split(/[\n,;]+/)
      .map(s => s.trim())
      .filter(Boolean);
  },

  /**
   * Normalize a single target token into a canonical string id/username.
   * Accepts: plain IDs, @username, t.me links, tg://user?id=
   * Does NOT coerce usernames to Number.
   */
  normalizeToken(token, targetType) {
    let s = String(token || '').trim();
    if (!s) return { ok: false, value: s, reason: 'пусто' };

    // tg://user?id=123456
    let m = s.match(/^tg:\/\/user\?(?:.*&)?id=(\d+)/i);
    if (m) {
      if (targetType === 'group') return { ok: false, value: s, reason: 'это пользователь, а не группа' };
      return { ok: true, value: m[1], kind: 'user_id' };
    }

    // strip wrapping angle brackets
    s = s.replace(/^<|>$/g, '');

    // Internal group link: t.me/c/<id>/<message> → -100<id>
    m = s.match(/^(?:https?:\/\/)?(?:www\.)?t\.me\/c\/(\d+)(?:\/\d+)?/i);
    if (m) {
      if (targetType === 'user') return { ok: false, value: s, reason: 'это группа, а не пользователь' };
      return { ok: true, value: `-100${m[1]}`, kind: 'chat_id' };
    }

    // URL: https://t.me/username or t.me/username
    m = s.match(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/([A-Za-z0-9_]+)/i);
    if (m) {
      const u = m[1];
      if (/^joinchat$/i.test(u) || u.startsWith('+')) {
        return { ok: false, value: s, reason: 'invite-ссылки не поддерживаются' };
      }
      return { ok: true, value: '@' + u, kind: 'username' };
    }

    // @username
    if (s.startsWith('@')) {
      const u = s.slice(1);
      if (!/^[A-Za-z0-9_]{4,}$/i.test(u) && !/^[A-Za-z0-9_]+$/i.test(u)) {
        return { ok: false, value: s, reason: 'некорректный username' };
      }
      return { ok: true, value: '@' + u, kind: 'username' };
    }

    // plain numeric id: положительный user id, отрицательный chat/channel id
    if (/^-?\d+$/.test(s)) {
      const isGroupId = s.startsWith('-');
      if (targetType === 'user' && isGroupId) {
        return { ok: false, value: s, reason: 'это группа, а не пользователь' };
      }
      if (targetType === 'group' && !isGroupId) {
        return { ok: false, value: s, reason: 'для группы нужен @username или id вида -100…' };
      }
      return { ok: true, value: s, kind: isGroupId ? 'chat_id' : 'user_id' };
    }

    // bare username without @
    if (/^[A-Za-z][A-Za-z0-9_]{3,}$/.test(s)) {
      return { ok: true, value: '@' + s, kind: 'username' };
    }

    return { ok: false, value: s, reason: 'не распознано' };
  },

  localPreview(raw, targetType) {
    const tokens = this.tokenize(raw);
    const valid = [];
    const invalid = [];
    const seen = new Map();
    const duplicates = [];
    for (const t of tokens) {
      const n = this.normalizeToken(t, targetType);
      if (!n.ok) {
        invalid.push({ raw: t, reason: n.reason });
        continue;
      }
      const key = n.value.toLowerCase();
      if (seen.has(key)) {
        duplicates.push({ raw: t, value: n.value });
        continue;
      }
      seen.set(key, true);
      valid.push({ raw: t, value: n.value, kind: n.kind });
    }
    return {
      valid_count: valid.length,
      invalid_count: invalid.length,
      duplicate_count: duplicates.length,
      valid,
      invalid,
      duplicates,
      sample: valid.slice(0, 8).map(v => v.value),
    };
  },

  async serverPreview(raw, targetType) {
    const tokens = this.tokenize(raw);
    if (!tokens.length) return null;
    try {
      const r = await API.post('/telegram-targets/preview', {
        targets: tokens,
        target_type: targetType, // 'user' | 'group'
      });
      return r;
    } catch (e) {
      // Endpoint may be unavailable — fall back to local only
      return { _local_only: true, error: e.message };
    }
  },

  mergePreview(local, server) {
    if (!server || server._local_only) return { ...local, source: 'local', server_error: server && server.error };
    // Prefer server counts when present
    return {
      valid_count: server.valid_count ?? server.valid?.length ?? local.valid_count,
      invalid_count: server.invalid_count ?? server.invalid?.length ?? local.invalid_count,
      duplicate_count: server.duplicate_count ?? server.duplicates?.length ?? local.duplicate_count,
      valid: server.valid || local.valid,
      invalid: server.invalid || local.invalid,
      duplicates: server.duplicates || local.duplicates,
      sample: server.sample || local.sample,
      source: 'server',
    };
  },

  renderPreview(elId, preview, btnId) {
    const root = document.getElementById(elId);
    const btn = document.getElementById(btnId);
    if (!root) return;
    const stats = root.querySelector('.target-preview-stats');
    const sample = root.querySelector('.target-preview-sample');
    if (!preview || (preview.valid_count === 0 && preview.invalid_count === 0 && preview.duplicate_count === 0)) {
      stats.innerHTML = '<span class="muted">Введите цели для проверки</span>';
      sample.hidden = true;
      sample.innerHTML = '';
      if (btn) btn.disabled = true;
      return;
    }
    stats.innerHTML = `
      <span class="stat-ok">валидных: <b>${preview.valid_count}</b></span>
      <span class="stat-bad">невалидных: <b>${preview.invalid_count}</b></span>
      <span class="stat-dup">дубликатов: <b>${preview.duplicate_count}</b></span>
      ${preview.source === 'local' ? '<span class="muted">(локальная проверка)</span>' : ''}
    `;
    const items = [];
    const validList = preview.valid || [];
    const sampleVals = preview.sample
      || validList.slice(0, 8).map(v => (typeof v === 'string' ? v : (v.value || v.raw || v)));
    sampleVals.slice(0, 8).forEach(v => {
      items.push(`<li>${escape(String(v))}</li>`);
    });
    (preview.invalid || []).slice(0, 5).forEach(v => {
      const label = typeof v === 'string' ? v : `${v.raw || v.value || ''}${v.reason ? ' — ' + v.reason : ''}`;
      items.push(`<li class="is-invalid">${escape(String(label))}</li>`);
    });
    if (items.length) {
      sample.hidden = false;
      sample.innerHTML = items.join('');
    } else {
      sample.hidden = true;
      sample.innerHTML = '';
    }
    const ok = preview.valid_count > 0 && preview.invalid_count === 0;
    if (btn) btn.disabled = !ok;
  },

  schedulePreview(kind) {
    clearTimeout(this._timers[kind]);
    this._timers[kind] = setTimeout(() => this.runPreview(kind), 350);
  },

  async runPreview(kind) {
    const isDm = kind === 'dm';
    const raw = document.getElementById(isDm ? 'ms-dm-targets' : 'ms-group-targets')?.value || '';
    const targetType = isDm ? 'user' : 'group';
    const local = this.localPreview(raw, targetType);
    // Always show local immediately
    const elId = isDm ? 'ms-dm-preview' : 'ms-group-preview';
    const btnId = isDm ? 'btn-ms-dm-start' : 'btn-ms-group-start';
    this.renderPreview(elId, { ...local, source: 'local' }, btnId);
    if (isDm) this.dmPreview = local; else this.groupPreview = local;

    if (!raw.trim()) return;
    const server = await this.serverPreview(raw, targetType);
    const merged = this.mergePreview(local, server);
    // If server returned structured valid list of strings, map targets for submit
    if (server && !server._local_only) {
      // normalize valid entries to {value}
      const normValid = (merged.valid || []).map(v => {
        if (typeof v === 'string' || typeof v === 'number') return { value: String(v) };
        return { value: String(v.value ?? v.id ?? v.raw ?? v) };
      });
      merged.valid = normValid;
      // Prefer server invalid count strictly for enabling
    }
    if (isDm) this.dmPreview = merged; else this.groupPreview = merged;
    this.renderPreview(elId, merged, btnId);
  },

  /** Build payload targets: keep string IDs/usernames; never Number()-coerce DM targets. */
  targetsForSubmit(preview, { asNumber = false } = {}) {
    const list = (preview && preview.valid) || [];
    return list.map(v => {
      const val = typeof v === 'string' || typeof v === 'number' ? String(v) : String(v.value ?? v);
      if (asNumber && /^-?\d+$/.test(val)) return Number(val);
      // DM: keep numeric ids as strings OR numbers? Task: do not coerce DM targets to Number.
      // So always return string for DM. For groups, strings are fine (chat_ids: List).
      return val;
    });
  },
};

document.getElementById('btn-refresh-masssend')?.addEventListener('click', () => MassSend.refresh());
document.getElementById('ms-acc-select')?.addEventListener('change', () => MassSend.refresh());
document.getElementById('ms-dm-targets')?.addEventListener('input', () => MassSend.schedulePreview('dm'));
document.getElementById('ms-group-targets')?.addEventListener('input', () => MassSend.schedulePreview('group'));

document.getElementById('btn-ms-load-parsed')?.addEventListener('click', async () => {
  const id = MassSend.accId();
  if (!id) { toast('Выберите аккаунт', 'error'); return; }
  try {
    const users = await API.get(`/accounts/${id}/inviter/users?limit=1000`) || [];
    const ta = document.getElementById('ms-dm-targets');
    // существующие строки
    const existing = (ta.value || '').split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    const seen = new Set(existing.map(s => s.toLowerCase()));
    let added = 0;
    users.forEach(u => {
      const uname = (u.username || '').trim();
      const target = uname ? ('@' + uname.replace(/^@/, '')) : (u.user_id != null ? String(u.user_id) : '');
      if (!target) return;
      const key = target.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      existing.push(target);
      added++;
    });
    ta.value = existing.join('\n');
    MassSend.schedulePreview('dm');
    toast(`Добавлено спарсенных: ${added}`, 'ok');
  } catch (err) { toast(err.message, 'error'); }
});

document.getElementById('form-ms-dm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = MassSend.accId();
  if (!id) { toast('Выберите аккаунт', 'error'); return; }
  await MassSend.runPreview('dm');
  const preview = MassSend.dmPreview;
  const useParsed = document.getElementById('ms-dm-use-parsed')?.checked || false;
  const parseChat = (document.getElementById('ms-dm-parse-chat')?.value || '').trim();
  const hasParsedSource = useParsed || !!parseChat;
  if ((!preview || preview.valid_count <= 0) && !hasParsedSource) { toast('Нет валидных получателей', 'error'); return; }
  if (preview && preview.invalid_count > 0) { toast('Исправьте невалидные цели перед запуском', 'error'); return; }
  const user_ids = (preview && preview.valid_count > 0) ? MassSend.targetsForSubmit(preview, { asNumber: false }) : [];
  const confirmMsg = hasParsedSource
    ? `Запустить ЛС-рассылку?\n\nЯвных получателей: ${user_ids.length}${parseChat ? `\nБудут спарсены участники: ${parseChat}` : ''}${useParsed ? '\n+ все спарсенные из базы' : ''}\n\nЛимит/час соблюдается. Продолжить?`
    : `Запустить ЛС-рассылку на ${user_ids.length} получателей?\n\nЛимит/час соблюдается. Продолжить?`;
  if (!confirm(confirmMsg)) return;
  const body = {
    user_ids,
    message_template: e.target.message_template.value,
    hourly_limit: e.target.hourly_limit.value ? +e.target.hourly_limit.value : null,
    use_parsed: useParsed,
  };
  if (parseChat) body.parse_from_chat = parseChat;
  const f = e.target.media.files[0];
  if (f) body.media_base64 = await fileToBase64(f);
  try {
    const r = await API.post(`/accounts/${id}/mass-send/dm`, body);
    toast(`ЛС-рассылка запущена (кампания #${r.campaign_id})`, 'ok');
    MassSend.refresh();
  } catch (err) { toast(err.message, 'error'); }
});

document.getElementById('form-ms-groups')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = MassSend.accId();
  if (!id) { toast('Выберите аккаунт', 'error'); return; }
  await MassSend.runPreview('group');
  const preview = MassSend.groupPreview;
  if (!preview || preview.valid_count <= 0) { toast('Нет валидных групп', 'error'); return; }
  if (preview.invalid_count > 0) { toast('Исправьте невалидные цели перед запуском', 'error'); return; }
  const chat_ids = MassSend.targetsForSubmit(preview, { asNumber: false });
  if (!confirm(`Запустить рассылку в ${chat_ids.length} групп(ы)?\n\nЛимит/час соблюдается. Продолжить?`)) return;
  const body = {
    chat_ids,
    message_template: e.target.message_template.value,
    hourly_limit: e.target.hourly_limit.value ? +e.target.hourly_limit.value : null,
  };
  const f = e.target.media.files[0];
  if (f) body.media_base64 = await fileToBase64(f);
  try {
    const r = await API.post(`/accounts/${id}/mass-send/groups`, body);
    toast(`Рассылка в группы запущена (кампания #${r.campaign_id})`, 'ok');
    MassSend.refresh();
  } catch (err) { toast(err.message, 'error'); }
});

// ✅ NEW: Парсер групп для рассылок
document.getElementById('btn-parser-search')?.addEventListener('click', async () => {
  const keywords = (document.getElementById('parser-keywords')?.value || '').trim().split(',').map(k => k.trim()).filter(Boolean);
  if (!keywords.length) { toast('Введите ключевые слова', 'error'); return; }
  const status = document.getElementById('parser-status');
  status.textContent = '🔍 Поиск запущен... результаты обновятся в течение нескольких минут';
  try {
    await API.post(`/discovery/chats/search`, { keywords });
    toast('✅ Поиск запущен в фоне', 'ok');
  } catch (err) {
    status.textContent = '❌ Ошибка: ' + err.message;
    toast(err.message, 'error');
  }
});

document.getElementById('btn-parser-load')?.addEventListener('click', async () => {
  try {
    const data = await API.get(`/discovery/chats`);
    const chats = data.chats || [];
    if (!chats.length) { toast('Спарсенные группы не найдены', 'info'); return; }
    
    const textarea = document.getElementById('ms-group-targets');
    const existing = (textarea.value || '').split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    const seen = new Set(existing.map(s => s.toLowerCase()));
    
    let added = 0;
    chats.forEach(ch => {
      const chatId = `-${ch.chat}`;
      const key = chatId.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      existing.push(chatId);
      added++;
    });
    
    textarea.value = existing.join('\n');
    MassSend.schedulePreview('group');
    toast(`Загружено групп: ${added}`, 'ok');
  } catch (err) { toast(err.message, 'error'); }
});

document.getElementById('btn-parser-clear')?.addEventListener('click', async () => {
  if (!confirm('Очистить кэш найденных групп?')) return;
  try {
    await API.post(`/discovery/chats/clear`);
    toast('✅ Кэш очищен', 'ok');
  } catch (err) { toast(err.message, 'error'); }
});

// ============ OWN CHANNELS ============
const OwnChannels = {
  data: [],
  selectedChannel: null,
  accId() { return document.getElementById('own-acc-select').value; },
  async refresh() {
    accSelectFill('own-acc-select');
    const tbody = document.getElementById('own-channels-tbody');
    const id = this.accId();
    if (!id) { tbody.innerHTML = `<tr><td colspan="3" class="empty">Выберите аккаунт</td></tr>`; return; }
    try {
      this.data = await API.get(`/accounts/${id}/channels`);
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="3" class="empty">Ошибка: ${escape(e.message)}</td></tr>`;
      return;
    }
    if (!this.data.length) { tbody.innerHTML = `<tr><td colspan="3" class="empty">Нет каналов</td></tr>`; return; }
    tbody.innerHTML = this.data.map(c => `
      <tr>
        <td>${escape(c.title || c.username || '—')}<div class="muted small">@${escape(c.username || '')}</div></td>
        <td class="muted small">${escape(String(c.channel_id || ''))}</td>
        <td><button class="btn btn-ghost btn-sm" data-select="${c.channel_id}" data-label="${escape(c.title || c.username || '')}">Выбрать</button></td>
      </tr>`).join('');
    tbody.querySelectorAll('[data-select]').forEach(b => {
      b.addEventListener('click', () => {
        this.selectedChannel = +b.dataset.select;
        document.getElementById('own-post-channel-label').textContent = b.dataset.label;
        this.loadQueue();
      });
    });
  },
  async loadQueue() {
    const id = this.accId();
    const list = document.getElementById('own-queue-list');
    if (!id || !this.selectedChannel) { list.innerHTML = '<span class="muted small">—</span>'; return; }
    try {
      const posts = await API.get(`/accounts/${id}/channel/${this.selectedChannel}/queue`);
      if (!posts.length) { list.innerHTML = '<span class="muted small">Очередь пуста</span>'; return; }
      list.innerHTML = posts.map(p =>
        `<div class="mini-list-item">${escape((p.content_text || '').slice(0, 100))}<div class="muted small">${escape(p.scheduled_at || 'сразу')}</div></div>`
      ).join('');
    } catch (e) { list.innerHTML = `<span class="muted small">Ошибка: ${escape(e.message)}</span>`; }
  },
};
document.getElementById('btn-refresh-own')?.addEventListener('click', () => OwnChannels.refresh());
document.getElementById('own-acc-select')?.addEventListener('change', () => OwnChannels.refresh());
document.getElementById('form-create-channel')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = OwnChannels.accId();
  if (!id) { toast('Выберите аккаунт', 'error'); return; }
  const status = document.getElementById('create-channel-status');
  const body = {
    title: e.target.title.value.trim(),
    about: e.target.about.value.trim(),
    username_base: e.target.username_base.value.trim(),
    topic: e.target.topic.value.trim(),
    publish_warmup: !!e.target.publish_warmup?.checked,
  };
  const f = e.target.avatar.files[0];
  if (f) body.avatar_base64 = await fileToBase64(f);
  status.textContent = 'Создание… (может занять до минуты)';
  try {
    const r = await API.post(`/accounts/${id}/channel/create`, body);
    status.textContent = 'Канал создан!';
    toast('Канал создан: ' + (r.username ? '@' + r.username : r.title || ''), 'ok');
    e.target.reset();
    OwnChannels.refresh();
  } catch (err) { status.textContent = ''; toast(err.message, 'error'); }
});
document.getElementById('form-post-channel')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = OwnChannels.accId();
  if (!id || !OwnChannels.selectedChannel) { toast('Выберите канал в таблице', 'error'); return; }
  const body = { text: e.target.text.value, format_type: 'md' };
  const f = e.target.media.files[0];
  if (f) {
    body.media_base64 = await fileToBase64(f);
    body.media_type = f.type.startsWith('video') ? 'video' : 'photo';
  }
  try {
    await API.post(`/accounts/${id}/channel/${OwnChannels.selectedChannel}/post`, body);
    toast('Опубликовано', 'ok');
    e.target.reset();
  } catch (err) { toast(err.message, 'error'); }
});
document.getElementById('btn-queue-post')?.addEventListener('click', async () => {
  const id = OwnChannels.accId();
  if (!id || !OwnChannels.selectedChannel) { toast('Выберите канал в таблице', 'error'); return; }
  const form = document.getElementById('form-post-channel');
  const body = { text: form.text.value, format_type: 'md' };
  const f = form.media.files[0];
  if (f) {
    body.media_base64 = await fileToBase64(f);
    body.media_type = f.type.startsWith('video') ? 'video' : 'photo';
  }
  try {
    await API.post(`/accounts/${id}/channel/${OwnChannels.selectedChannel}/queue`, body);
    toast('Добавлено в очередь', 'ok');
    form.reset();
    OwnChannels.loadQueue();
  } catch (err) { toast(err.message, 'error'); }
});
document.getElementById('form-generate-post')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = OwnChannels.accId();
  if (!id || !OwnChannels.selectedChannel) { toast('Выберите канал в таблице', 'error'); return; }
  const topic = e.target.topic.value.trim();
  if (!topic) { toast('Укажите тему', 'error'); return; }
  try {
    const r = await API.post(`/accounts/${id}/channel/${OwnChannels.selectedChannel}/generate-post`, { topic });
    toast('Сгенерировано и опубликовано', 'ok');
    e.target.reset();
  } catch (err) { toast(err.message, 'error'); }
});

// ============ BOOT ============

// ✅ NEW: Обновление таймаутов каждую секунду
function updateTimeoutBadges() {
  document.querySelectorAll('.timeout-badge').forEach(badge => {
    let remaining = parseInt(badge.dataset.remaining) || 0;
    if (remaining > 0) {
      remaining--;
      badge.dataset.remaining = remaining;
      const h = Math.floor(remaining / 3600);
      const m = Math.floor((remaining % 3600) / 60);
      const s = remaining % 60;
      let time = '';
      if (h > 0) {
        time = `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      } else {
        time = `${m}:${String(s).padStart(2, '0')}`;
      }
      badge.textContent = `⏸ ${time}`;
      if (remaining <= 0) badge.remove();
    }
  });
  document.querySelectorAll('[data-join-remaining]').forEach(badge => {
    let remaining = parseInt(badge.dataset.joinRemaining) || 0;
    if (remaining > 0) remaining--;
    badge.dataset.joinRemaining = remaining;
    const text = badge.querySelector('span');
    if (text) text.textContent = remaining > 0
      ? Accounts.formatTime(remaining)
      : 'готово к следующему';
  });
}

// ✅ NEW: Smart check для rate limit'ов (каждые 60 сек)
async function smartRateLimitCheck() {
  try {
    const accounts = document.querySelectorAll('[data-account-id]');
    for (const el of accounts) {
      const accountId = el.dataset.accountId;
      if (!accountId) continue;
      
      try {
        const result = await API.get(`/accounts/${accountId}/rate-limit-check`);
        
        // Если был разблокирован - обновить список
        if (result.status === 'ready' && result.auto_restarted) {
          // Нежно обновить карточку после перезагрузки
          setTimeout(() => Accounts.refresh(), 2000);
        }
      } catch (e) {
        // Ошибка проверки - не кричим, просто пропускаем
      }
    }
  } catch (e) {
    // Silent fail
  }
}


async function boot() {
  await Settings.load();
  await Promise.allSettled([Accounts.refresh(), refreshStatus(), Dashboard.refresh()]);
  setInterval(refreshStatus, 5000);
  setInterval(updateTimeoutBadges, 1000); // ✅ обновление таймаутов
  setInterval(smartRateLimitCheck, 60000); // ✅ NEW: проверка rate limit каждые 60 сек
  setInterval(() => {
    if (document.querySelector('#tab-accounts.active') && !document.querySelector('#accounts-grid select:focus')) Accounts.refresh();
  }, 10000);
  Logs.startAuto();
  Dashboard.startAuto();
  // ленивая загрузка каналов при первом переключении на вкладку
}

(async () => {
  const ok = await Login.check();
  if (ok) boot();
})();
