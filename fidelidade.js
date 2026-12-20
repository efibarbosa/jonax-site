/**
 * Barbearia Jonax - Cartão Fidelidade digital
 * Regra: PAID_BEFORE_FREE cortes pagos liberam o próximo grátis
 * (4 pagos -> 5º grátis). Para 5 pagos + 1 grátis, mude para 5.
 * Lembrete de retorno: 7 dias após o último corte (se cair no domingo,
 * o retorno vai para a segunda — a barbearia fecha no domingo).
 * Quem carimba é só o barbeiro, no Admin (tabela fidelidade_carimbos).
 * Sem o SQL rodado, os carimbos ficam só neste aparelho (backup local).
 */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://hwkzamfuzxndjndaqhlb.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh3a3phbWZ1enhuZGpuZGFxaGxiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3NzA1MjcsImV4cCI6MjExMjM0NjUyN30.yzjRKNjFSUMJNzK_j2vGQvYwlBgc97O_2XwpC4Rg6zA';

  var PAID_BEFORE_FREE = 4; // 4 pagos -> próximo grátis (5º corte)
  var RETURN_DAYS = 7;
  var LAST_PHONE_KEY = 'jonax_last_phone_v1';
  var LOCAL_STAMPS_KEY = 'jonax_fidelidade_local_v1';
  var LAST_CUT_KEY = 'jonax_fidelidade_ultimo_corte_v1';
  var NOTIFIED_KEY = 'jonax_fidelidade_notificado_v1';

  var sb = null;
  if (window.supabase && typeof window.supabase.createClient === 'function') {
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }

  var MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  var CORTE_IDS = ['corte', 'combo', 'corte-pigmentado', 'corte-nevou'];

  // --------------------------------------------------
  // UTILITIES (espelham as de app.js, isoladas aqui)
  // --------------------------------------------------
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function toISODate(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function todayISO() { return toISODate(new Date()); }

  function parseISODate(iso) {
    var parts = String(iso || '').split('-');
    if (parts.length !== 3) return null;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(d.getTime()) ? null : d;
  }

  function addDaysISO(iso, days) {
    var d = parseISODate(iso);
    if (!d) return iso;
    d.setDate(d.getDate() + days);
    return toISODate(d);
  }

  function diffDays(fromIso, toIso) {
    var a = parseISODate(fromIso);
    var b = parseISODate(toIso);
    if (!a || !b) return 0;
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  // Retorno ideal: lastCut + 7 dias; domingo (fechado) -> segunda-feira.
  function computeReturnDate(lastCutIso) {
    if (!lastCutIso) return null;
    var ret = addDaysISO(lastCutIso, RETURN_DAYS);
    var d = parseISODate(ret);
    if (d && d.getDay() === 0) ret = addDaysISO(ret, 1);
    return ret;
  }

  function getReturnInfo(lastCutIso, todayIso) {
    var today = todayIso || todayISO();
    if (!lastCutIso || !parseISODate(lastCutIso)) {
      return { status: 'none', lastCut: null, returnDate: null, daysSinceCut: null, daysToReturn: null };
    }
    var returnDate = computeReturnDate(lastCutIso);
    var daysSinceCut = diffDays(lastCutIso, today);
    var daysToReturn = diffDays(today, returnDate);
    var status;
    if (daysToReturn < 0) status = 'overdue';
    else if (daysToReturn === 0) status = 'due-today';
    else if (daysToReturn <= 2) status = 'soon';
    else status = 'ok';
    return {
      status: status,
      lastCut: lastCutIso,
      returnDate: returnDate,
      daysSinceCut: daysSinceCut,
      daysToReturn: daysToReturn
    };
  }

  // Cartão: conta carimbos pagos do ciclo; 'gratis' consome o prêmio e zera.
  function computeCard(stamps) {
    var sorted = (stamps || []).slice().sort(function (a, b) {
      var ka = String(a.date || a.visit_date || '') + '|' + String(a.createdAt || a.created_at || '');
      var kb = String(b.date || b.visit_date || '') + '|' + String(b.createdAt || b.created_at || '');
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    var cyclePaid = 0;
    var totalPaid = 0;
    var totalFree = 0;
    for (var i = 0; i < sorted.length; i++) {
      if (sorted[i].kind === 'gratis') {
        totalFree++;
        cyclePaid = 0;
      } else {
        totalPaid++;
        if (cyclePaid < PAID_BEFORE_FREE) cyclePaid++;
      }
    }
    return {
      stamps: sorted,
      cyclePaid: cyclePaid,
      totalPaid: totalPaid,
      totalFree: totalFree,
      total: sorted.length,
      freeReady: cyclePaid >= PAID_BEFORE_FREE,
      missing: Math.max(0, PAID_BEFORE_FREE - cyclePaid),
      lastVisitDate: sorted.length ? (sorted[sorted.length - 1].date || sorted[sorted.length - 1].visit_date) : null
    };
  }

  function formatDateShort(iso) {
    var d = parseISODate(iso);
    if (!d) return iso;
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  function formatDateLongWithWeekday(iso) {
    var d = parseISODate(iso);
    if (!d) return iso;
    return WEEKDAYS[d.getDay()] + ', ' + d.getDate() + ' de ' + MONTHS_LONG[d.getMonth()];
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizePhone(str) { return String(str || '').replace(/\D/g, ''); }

  function formatPhoneInput(value) {
    var digits = normalizePhone(value).slice(0, 11);
    if (digits.length === 0) return '';
    if (digits.length <= 2) return '(' + digits;
    if (digits.length <= 6) return '(' + digits.slice(0, 2) + ') ' + digits.slice(2);
    if (digits.length <= 10) return '(' + digits.slice(0, 2) + ') ' + digits.slice(2, 6) + '-' + digits.slice(6);
    return '(' + digits.slice(0, 2) + ') ' + digits.slice(2, 7) + '-' + digits.slice(7);
  }

  function isValidPhone(value) {
    var d = normalizePhone(value);
    return d.length >= 10 && d.length <= 11;
  }

  function toInternationalPhone(value) {
    var d = normalizePhone(value);
    if (d.length >= 12 && d.slice(0, 2) === '55') return d;
    if (d.length === 10 || d.length === 11) return '55' + d;
    return d;
  }

  function firstName(name) {
    var parts = String(name || '').trim().split(/\s+/);
    return parts[0] || 'cliente';
  }

  function pluralDays(n) {
    if (n === 1) return '1 dia';
    if (n === 0) return 'hoje';
    return n + ' dias';
  }

  function storageGet(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }

  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* ignore */ }
  }

  function getStoredPhone() { return normalizePhone(storageGet(LAST_PHONE_KEY, '') || ''); }
  function storePhone(digits) { storageSet(LAST_PHONE_KEY, digits); }

  function loadLocalStamps() {
    try {
      var parsed = JSON.parse(storageGet(LOCAL_STAMPS_KEY, '[]') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }

  function saveLocalStamps(list) { storageSet(LOCAL_STAMPS_KEY, JSON.stringify(list)); }

  function localStampsForPhone(digits) {
    return loadLocalStamps().filter(function (s) { return normalizePhone(s.phone) === digits; });
  }

  function addLocalStamp(stamp) {
    var list = loadLocalStamps();
    stamp.id = stamp.id || ('local-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
    stamp.createdAt = stamp.createdAt || new Date().toISOString();
    list.push(stamp);
    saveLocalStamps(list);
    return stamp;
  }

  function removeLocalStamp(id) {
    saveLocalStamps(loadLocalStamps().filter(function (s) { return String(s.id) !== String(id); }));
  }

  function getManualLastCut(digits) {
    try {
      var all = JSON.parse(storageGet(LAST_CUT_KEY, '{}') || '{}');
      var v = all[digits];
      return v && parseISODate(v) ? v : null;
    } catch (e) { return null; }
  }

  function setManualLastCut(digits, iso) {
    var all = {};
    try { all = JSON.parse(storageGet(LAST_CUT_KEY, '{}') || '{}') || {}; } catch (e) { all = {}; }
    all[digits] = iso;
    storageSet(LAST_CUT_KEY, JSON.stringify(all));
  }

  function isCorteAppointment(a) {
    if (!a) return false;
    if (a.serviceId && CORTE_IDS.indexOf(a.serviceId) !== -1) return true;
    return /corte/i.test(String(a.serviceName || ''));
  }

  function bookingUrl() {
    var path = window.location.pathname || '';
    var base = path.replace(/[^/]*\.html?$/i, '');
    return window.location.origin && window.location.origin !== 'null'
      ? window.location.origin + base + 'index.html#agendar'
      : 'index.html#agendar';
  }

  // --------------------------------------------------
  // CLIENTE — estado
  // --------------------------------------------------
  var clientState = {
    phoneDigits: '',
    stamps: [],
    card: null,
    clientName: '',
    lastAppointmentCut: null, // {date, name}
    source: 'server'          // 'server' | 'local' (backup neste aparelho)
  };

  function stampRowToStamp(row) {
    return {
      id: row.id,
      phone: row.phone,
      name: row.name,
      date: row.visit_date,
      visit_date: row.visit_date,
      kind: row.kind || 'pago',
      createdAt: row.created_at
    };
  }

  function resolveLastCut() {
    var candidates = [];
    if (clientState.card && clientState.card.lastVisitDate) {
      candidates.push({ date: clientState.card.lastVisitDate, label: 'seu último carimbo' });
    }
    var manual = getManualLastCut(clientState.phoneDigits);
    if (manual) candidates.push({ date: manual, label: 'a data que você informou' });
    if (clientState.lastAppointmentCut) {
      candidates.push({ date: clientState.lastAppointmentCut.date, label: 'seu último corte agendado' });
    }
    if (!candidates.length) return null;
    candidates.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return candidates[candidates.length - 1];
  }

  function renderClientCard() {
    var nameEl = document.getElementById('fidClientName');
    var stampsEl = document.getElementById('fidStamps');
    var rewardEl = document.getElementById('fidRewardText');
    var countEl = document.getElementById('fidCountText');
    var phoneCardEl = document.getElementById('fidCardPhone');
    if (!stampsEl) return;

    var card = clientState.card || computeCard([]);
    var displayName = clientState.clientName || 'Cliente Jonax';
    if (nameEl) nameEl.textContent = displayName;
    if (phoneCardEl) phoneCardEl.textContent = clientState.phoneDigits ? formatPhoneInput(clientState.phoneDigits) : '—';

    var html = '';
    for (var i = 0; i < PAID_BEFORE_FREE; i++) {
      var filled = i < card.cyclePaid;
      html += '<span class="fid-stamp-slot' + (filled ? ' is-filled' : '') + '" aria-label="' + (filled ? 'carimbo preenchido' : 'carimbo vazio') + '">';
      html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>';
      html += '</span>';
    }
    html += '<span class="fid-stamp-slot fid-stamp-gift' + (card.freeReady ? ' is-ready' : '') + '" aria-label="corte grátis">';
    html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="8" width="18" height="4"/><path d="M12 8v13M5 12v9h14v-9M12 8s-1.5-5-4.5-5S4 7 6.5 8M12 8s1.5-5 4.5-5S20 7 17.5 8"/></svg>';
    html += '<span class="fid-gift-label">GRÁTIS</span></span>';
    stampsEl.innerHTML = html;

    if (rewardEl) {
      rewardEl.textContent = card.freeReady
        ? 'Você liberou 1 corte grátis! Agende seu horário e mostre este cartão.'
        : 'Junte ' + PAID_BEFORE_FREE + ' carimbos e ganhe o ' + (PAID_BEFORE_FREE + 1) + 'º corte grátis.';
    }
    if (countEl) {
      if (!clientState.phoneDigits) {
        countEl.textContent = 'Digite seu WhatsApp acima para ver seus carimbos.';
      } else if (card.freeReady) {
        countEl.textContent = 'Prêmio liberado — ' + card.cyclePaid + '/' + PAID_BEFORE_FREE + ' carimbos neste ciclo.';
      } else if (card.total === 0) {
        countEl.textContent = 'Nenhum carimbo ainda. Seu primeiro corte carimbado pelo barbeiro aparece aqui.';
      } else {
        countEl.textContent = card.cyclePaid + '/' + PAID_BEFORE_FREE + ' carimbos — faltam ' + card.missing + (card.missing === 1 ? ' corte pago' : ' cortes pagos') + ' para o grátis.';
      }
    }
  }

  function reminderText(info, lastCutLabel) {
    if (!info || info.status === 'none') {
      return {
        pill: 'Sem data ainda',
        pillClass: 'is-none',
        title: 'Quando foi seu último corte?',
        text: 'Informe a data e a gente calcula o dia ideal para alinhar o disfarce (cerca de 7 dias).'
      };
    }
    var when = formatDateLongWithWeekday(info.returnDate);
    if (info.status === 'ok') {
      return {
        pill: 'Disfarce na régua',
        pillClass: 'is-ok',
        title: 'Volte em ' + formatDateShort(info.returnDate),
        text: 'Faltam ' + pluralDays(info.daysToReturn) + '. O disfarce começa a crescer por volta de ' + when + ' — agende seu retorno para esse dia.'
      };
    }
    if (info.status === 'soon') {
      return {
        pill: 'Quase lá',
        pillClass: 'is-soon',
        title: 'O disfarce já está crescendo',
        text: 'Volte em ' + when + ' (faltam ' + pluralDays(info.daysToReturn) + '). Garanta seu horário com antecedência.'
      };
    }
    if (info.status === 'due-today') {
      return {
        pill: 'É hoje!',
        pillClass: 'is-due',
        title: 'Hoje é dia de alinhar o disfarce',
        text: 'Já se passaram ' + pluralDays(info.daysSinceCut) + ' desde ' + formatDateShort(info.lastCut) + (lastCutLabel ? ' (' + lastCutLabel + ')' : '') + '. Agende seu horário agora.'
      };
    }
    return {
      pill: 'Hora de voltar',
      pillClass: 'is-due',
      title: 'O disfarce já cresceu há ' + pluralDays(-info.daysToReturn),
      text: 'Último corte em ' + formatDateShort(info.lastCut) + (lastCutLabel ? ' (' + lastCutLabel + ')' : '') + '. Agende seu retorno para deixar o degradê na régua de novo.'
    };
  }

  function renderReminder() {
    var box = document.getElementById('fidReminder');
    if (!box) return;
    var last = resolveLastCut();
    var info = getReturnInfo(last ? last.date : null);
    var copy = reminderText(info, last ? last.label : '');

    var pillEl = document.getElementById('fidReminderPill');
    var titleEl = document.getElementById('fidReminderTitle');
    var textEl = document.getElementById('fidReminderText');
    var progressEl = document.getElementById('fidFadeProgress');
    var progressWrap = document.getElementById('fidFadeWrap');
    var manualForm = document.getElementById('fidManualForm');
    var icsBtn = document.getElementById('fidIcsBtn');
    var banner = document.getElementById('fidDueBanner');

    if (pillEl) { pillEl.textContent = copy.pill; pillEl.className = 'fid-pill ' + copy.pillClass; }
    if (titleEl) titleEl.textContent = copy.title;
    if (textEl) textEl.textContent = copy.text;

    if (progressEl && info.status !== 'none') {
      var pct = Math.max(4, Math.min(100, Math.round((info.daysSinceCut / RETURN_DAYS) * 100)));
      progressEl.style.width = pct + '%';
    } else if (progressEl) {
      progressEl.style.width = '0%';
    }
    if (progressWrap) progressWrap.classList.toggle('is-hidden', info.status === 'none');

    if (manualForm) {
      manualForm.classList.toggle('fid-hidden', info.status !== 'none');
      var dateInput = document.getElementById('fidLastCutDate');
      if (dateInput && !dateInput.value) dateInput.value = todayISO();
    }

    if (icsBtn) icsBtn.disabled = info.status === 'none';

    if (banner) {
      var isDue = info.status === 'due-today' || info.status === 'overdue';
      banner.classList.toggle('is-hidden', !isDue);
      if (isDue) banner.textContent = copy.title + ' — ' + copy.text;
    }

    return info;
  }

  function checkBrowserNotification(info) {
    if (!info || (info.status !== 'due-today' && info.status !== 'overdue')) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    var key = NOTIFIED_KEY + ':' + clientState.phoneDigits + ':' + info.returnDate;
    if (storageGet(key, '') === '1') return;
    try {
      var n = new Notification('Barbearia Jonax — hora de voltar!', {
        body: 'O disfarce já cresceu. Agende seu horário para alinhar em ' + formatDateShort(info.returnDate) + '.',
        icon: 'navalhete.png',
        tag: 'jonax-fidelidade-' + info.returnDate
      });
      n.onclick = function () {
        window.focus();
        var target = document.getElementById('agendar');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    } catch (e) { /* navegador sem suporte completo */ }
    storageSet(key, '1');
  }

  function updateNotifyButton() {
    var btn = document.getElementById('fidNotifyBtn');
    if (!btn) return;
    if (!('Notification' in window)) {
      btn.textContent = 'Aviso do navegador indisponível aqui';
      btn.disabled = true;
      return;
    }
    if (Notification.permission === 'granted') {
      btn.textContent = 'Aviso neste navegador: ativado';
      btn.disabled = true;
    } else if (Notification.permission === 'denied') {
      btn.textContent = 'Aviso bloqueado no navegador';
      btn.disabled = true;
    } else {
      btn.textContent = 'Ativar aviso neste navegador';
      btn.disabled = false;
    }
  }

  function icsEscape(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  function downloadReminderIcs(info) {
    if (!info || info.status === 'none') return;
    var stamp = toISODate(new Date()).replace(/-/g, '') + 'T' + pad(new Date().getHours()) + pad(new Date().getMinutes()) + '00';
    var start = info.returnDate.replace(/-/g, '') + 'T090000';
    var endDate = parseISODate(info.returnDate);
    endDate.setHours(9, 30, 0, 0);
    var end = toISODate(endDate).replace(/-/g, '') + 'T093000';
    var ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Barbearia Jonax//Fidelidade//PT-BR',
      'BEGIN:VEVENT',
      'UID:jonax-fidelidade-' + info.returnDate + '-' + clientState.phoneDigits + '@jonax',
      'DTSTAMP:' + stamp,
      'DTSTART:' + start,
      'DTEND:' + end,
      'SUMMARY:' + icsEscape('Barbearia Jonax — alinhar o disfarce'),
      'DESCRIPTION:' + icsEscape('Cerca de 7 dias desde o último corte: o disfarce começa a crescer. Agende seu retorno (' + bookingUrl() + ').'),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + icsEscape('Hora de agendar o retorno na Barbearia Jonax'),
      'TRIGGER:-PT30M',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
    var blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'barbearia-jonax-lembrete.ics';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  }

  function renderClientAll() {
    var info = renderReminder();
    renderClientCard();
    updateNotifyButton();
    checkBrowserNotification(info);
    return info;
  }

  function loadClientCard(digits) {
    clientState.phoneDigits = digits || '';
    clientState.stamps = [];
    clientState.card = computeCard([]);
    clientState.clientName = '';
    clientState.lastAppointmentCut = null;
    clientState.source = 'server';

    if (!digits) { renderClientAll(); return Promise.resolve(); }

    function finish(stamps, source) {
      clientState.stamps = stamps;
      clientState.source = source;
      clientState.card = computeCard(stamps);
      if (!clientState.clientName && stamps.length && stamps[stamps.length - 1].name) {
        clientState.clientName = stamps[stamps.length - 1].name;
      }
      renderClientAll();
    }

    function fetchStamps() {
      if (!sb) return Promise.reject(new Error('sem supabase'));
      return Promise.resolve(sb.rpc('minhas_visitas', { telefone: digits })).then(function (res) {
        if (res.error) throw res.error;
        return (res.data || []).map(stampRowToStamp);
      });
    }

    function fetchLastAppointment() {
      if (!sb) return Promise.resolve();
      return Promise.resolve(sb.rpc('meus_agendamentos', { telefone: digits })).then(function (res) {
        if (res.error) return;
        var past = (res.data || []).filter(function (r) {
          return r.date < todayISO() || r.date === todayISO();
        });
        var cortes = past.filter(function (r) {
          return isCorteAppointment({ serviceId: r.service_id, serviceName: r.service_name });
        });
        var pool = cortes.length ? cortes : past;
        if (pool.length) {
          pool.sort(function (a, b) {
            var ka = String(a.date) + String(a.time || '');
            var kb = String(b.date) + String(b.time || '');
            return ka < kb ? -1 : ka > kb ? 1 : 0;
          });
          var last = pool[pool.length - 1];
          clientState.lastAppointmentCut = { date: last.date, name: last.name };
          if (!clientState.clientName && last.name) clientState.clientName = last.name;
        }
      }, function () { /* sem agendamentos, sem problema */ });
    }

    return fetchLastAppointment().then(function () {
      return fetchStamps().then(function (stamps) {
        // Junta backup local deste aparelho (carimbos feitos antes do SQL)
        var merged = stamps.slice();
        var serverKeys = {};
        merged.forEach(function (s) { serverKeys[s.date + '|' + s.kind] = true; });
        localStampsForPhone(digits).forEach(function (s) {
          if (!serverKeys[s.date + '|' + (s.kind || 'pago')]) merged.push(s);
        });
        finish(merged, stamps.length || merged.length ? 'server' : 'server');
      }, function () {
        finish(localStampsForPhone(digits), 'local');
      });
    }).then(function () { renderClientAll(); });
  }

  // --------------------------------------------------
  // ADMIN — carimbar e lembrar quem está vencendo
  // --------------------------------------------------
  var adminState = { stamps: [], futurePhones: {}, loaded: false };

  function isAdminPage() {
    return !!document.getElementById('fidAdminCard');
  }

  function setAdminFidFeedback(message, type) {
    var el = document.getElementById('fidAdminFeedback');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'form-feedback' + (type ? ' is-' + type : '');
  }

  function buildClientWhatsAppLink(client, info, card) {
    var lines = [
      'Olá, ' + firstName(client.name) + '! Aqui é da Barbearia Jonax.'
    ];
    if (info.status === 'overdue') {
      lines.push('Já faz ' + pluralDays(info.daysSinceCut) + ' desde seu último corte (' + formatDateShort(info.lastCut) + ') — o disfarce já está crescendo.');
    } else if (info.status === 'due-today') {
      lines.push('Hoje completa ' + RETURN_DAYS + ' dias do seu último corte — hora de alinhar o disfarce!');
    } else {
      lines.push('Seu próximo retorno ideal é ' + formatDateLongWithWeekday(info.returnDate) + ' (' + pluralDays(info.daysToReturn) + ').');
    }
    if (card && card.freeReady) {
      lines.push('E boa notícia: seu próximo corte é GRÁTIS pelo cartão fidelidade!');
    }
    lines.push('Quer agendar? ' + bookingUrl());
    return 'https://wa.me/' + toInternationalPhone(client.phone) + '?text=' + encodeURIComponent(lines.join('\n'));
  }

  function groupStampsByPhone(stamps) {
    var groups = {};
    stamps.forEach(function (s) {
      var digits = normalizePhone(s.phone);
      if (!digits) return;
      if (!groups[digits]) groups[digits] = { phone: digits, name: s.name || '', stamps: [] };
      groups[digits].stamps.push(s);
      if (s.name) groups[digits].name = s.name;
    });
    return groups;
  }

  function renderAdminDueList() {
    var listEl = document.getElementById('fidDueList');
    var stampsEl = document.getElementById('fidRecentStamps');
    if (!listEl) return;

    var groups = groupStampsByPhone(adminState.stamps);
    var clients = [];
    Object.keys(groups).forEach(function (digits) {
      var g = groups[digits];
      var card = computeCard(g.stamps);
      var info = getReturnInfo(card.lastVisitDate);
      clients.push({ phone: digits, name: g.name, card: card, info: info, hasFuture: !!adminState.futurePhones[digits] });
    });

    var due = clients.filter(function (c) {
      return !c.hasFuture && (c.info.status === 'overdue' || c.info.status === 'due-today' || c.info.status === 'soon');
    });
    due.sort(function (a, b) {
      if (a.info.daysToReturn !== b.info.daysToReturn) return a.info.daysToReturn - b.info.daysToReturn;
      return String(a.name).localeCompare(String(b.name));
    });

    if (!due.length) {
      listEl.innerHTML = '<div class="admin-empty">Ninguém para lembrar agora. Quem estiver a ' + RETURN_DAYS + ' dias do último corte (ou já passou) aparece aqui.</div>';
    } else {
      var html = '<p class="fid-admin-summary">' + due.length + (due.length === 1 ? ' cliente precisa' : ' clientes precisam') + ' de lembrete:</p>';
      due.forEach(function (c) {
        var statusText = c.info.status === 'overdue'
          ? 'disfarce crescido há ' + pluralDays(-c.info.daysToReturn)
          : c.info.status === 'due-today' ? 'voltar hoje' : 'voltar em ' + pluralDays(c.info.daysToReturn);
        html += '<article class="fid-due-row">';
        html += '  <div class="fid-due-main">';
        html += '    <p class="fid-due-name">' + escapeHtml(c.name || 'Cliente') + '</p>';
        html += '    <p class="fid-due-meta">' + escapeHtml(formatPhoneInput(c.phone)) + ' · último corte ' + escapeHtml(formatDateShort(c.info.lastCut)) + ' · <strong>' + escapeHtml(statusText) + '</strong> (' + escapeHtml(formatDateShort(c.info.returnDate)) + ')</p>';
        html += '    <p class="fid-due-meta">Cartão: ' + c.card.cyclePaid + '/' + PAID_BEFORE_FREE + ' carimbos' + (c.card.freeReady ? ' · <strong>corte grátis liberado</strong>' : ' · faltam ' + c.card.missing + ' para o grátis') + '</p>';
        html += '  </div>';
        html += '  <a class="btn btn-primary fid-due-wa" href="' + escapeHtml(buildClientWhatsAppLink(c, c.info, c.card)) + '" target="_blank" rel="noopener">Chamar no WhatsApp</a>';
        html += '</article>';
      });
      listEl.innerHTML = html;
    }

    if (stampsEl) {
      var recent = adminState.stamps.slice().sort(function (a, b) {
        var ka = String(a.date || '') + String(a.createdAt || '');
        var kb = String(b.date || '') + String(b.createdAt || '');
        return ka > kb ? -1 : ka < kb ? 1 : 0;
      }).slice(0, 12);
      if (!recent.length) {
        stampsEl.innerHTML = '<div class="admin-empty">Nenhum carimbo registrado ainda.</div>';
      } else {
        var rows = '';
        recent.forEach(function (s) {
          rows += '<li class="fid-recent-row"><span>' + escapeHtml(s.name || 'Cliente') + ' · ' + escapeHtml(formatPhoneInput(s.phone)) + ' · ' + escapeHtml(formatDateShort(s.date)) + (s.kind === 'gratis' ? ' · <strong>GRÁTIS</strong>' : '') + '</span>';
          rows += '<button type="button" class="fid-remove-btn" data-fid-remove="' + escapeHtml(String(s.id)) + '" aria-label="Remover carimbo">remover</button></li>';
        });
        stampsEl.innerHTML = '<ul class="fid-recent-list">' + rows + '</ul>';
      }
    }
  }

  function fetchAdminStamps() {
    function finish(list) {
      adminState.stamps = list;
      adminState.loaded = true;
      renderAdminDueList();
    }
    if (!sb) { finish(loadLocalStamps()); return Promise.resolve(); }
    return Promise.resolve(
      sb.from('fidelidade_carimbos').select('*').order('visit_date', { ascending: true })
    ).then(function (res) {
      if (res.error) throw res.error;
      var server = (res.data || []).map(stampRowToStamp);
      var merged = server.slice();
      var ids = {};
      server.forEach(function (s) { ids[String(s.id)] = true; });
      loadLocalStamps().forEach(function (s) { if (!ids[String(s.id)]) merged.push(s); });
      finish(merged);
    }, function () {
      finish(loadLocalStamps());
    }).then(function () {
      // Quem já tem horário futuro não precisa de lembrete agora
      if (!sb) return;
      return Promise.resolve(
        sb.from('agendamentos').select('phone,date').gte('date', todayISO())
      ).then(function (res) {
        if (res.error) return;
        var map = {};
        (res.data || []).forEach(function (r) { map[normalizePhone(r.phone)] = true; });
        adminState.futurePhones = map;
        renderAdminDueList();
      }, function () { /* ignora */ });
    });
  }

  function adminStamp() {
    var nameInput = document.getElementById('fidAdminName');
    var phoneInput = document.getElementById('fidAdminPhone');
    var dateInput = document.getElementById('fidAdminDate');
    var kindInput = document.getElementById('fidAdminKind');
    var submitBtn = document.getElementById('fidAdminStampBtn');
    var name = nameInput ? String(nameInput.value || '').trim() : '';
    var phone = phoneInput ? String(phoneInput.value || '').trim() : '';
    var date = dateInput ? String(dateInput.value || '').trim() : '';
    var kind = kindInput && kindInput.value === 'gratis' ? 'gratis' : 'pago';

    if (name.length < 2) { setAdminFidFeedback('Informe o nome do cliente.', 'error'); return; }
    if (!isValidPhone(phone)) { setAdminFidFeedback('Informe o WhatsApp com DDD (10 ou 11 dígitos).', 'error'); return; }
    if (!date || !parseISODate(date)) { setAdminFidFeedback('Informe a data do corte.', 'error'); return; }
    if (date > todayISO()) { setAdminFidFeedback('A data do corte não pode ser no futuro.', 'error'); return; }

    if (submitBtn) submitBtn.disabled = true;
    setAdminFidFeedback('Carimbando...', '');

    var digits = normalizePhone(phone);
    var payload = { phone: digits, name: name, visit_date: date, kind: kind };

    function fallbackLocal() {
      addLocalStamp({ phone: digits, name: name, date: date, kind: kind });
      if (submitBtn) submitBtn.disabled = false;
      setAdminFidFeedback('Carimbo salvo só neste aparelho. Para o cliente ver no celular dele, rode o arquivo fidelidade-setup.sql no Supabase.', 'error');
      fetchAdminStamps();
    }

    if (!sb) { fallbackLocal(); return; }

    Promise.resolve(sb.from('fidelidade_carimbos').insert(payload)).then(function (res) {
      if (submitBtn) submitBtn.disabled = false;
      if (res.error) { fallbackLocal(); return; }
      setAdminFidFeedback(kind === 'gratis' ? 'Corte grátis registrado. O ciclo do cliente recomeçou.' : 'Carimbo registrado para ' + firstName(name) + '!', 'success');
      if (phoneInput) phoneInput.value = '';
      fetchAdminStamps();
    }, function () { fallbackLocal(); });
  }

  function removeStamp(id) {
    function done() { fetchAdminStamps(); }
    var localOnly = String(id).indexOf('local-') === 0;
    if (localOnly || !sb) {
      removeLocalStamp(id);
      setAdminFidFeedback('Carimbo removido.', 'success');
      done();
      return;
    }
    Promise.resolve(sb.from('fidelidade_carimbos').delete().eq('id', id)).then(function (res) {
      if (res.error) {
        removeLocalStamp(id);
        setAdminFidFeedback('Carimbo removido só neste aparelho (verifique o SQL do Supabase).', 'error');
      } else {
        setAdminFidFeedback('Carimbo removido.', 'success');
      }
      done();
    }, function () {
      removeLocalStamp(id);
      done();
    });
  }

  function initAdminFidelidade() {
    if (!isAdminPage()) return;
    var dateInput = document.getElementById('fidAdminDate');
    if (dateInput && !dateInput.value) {
      dateInput.value = todayISO();
      dateInput.max = todayISO();
    }
    var phoneInput = document.getElementById('fidAdminPhone');
    if (phoneInput) {
      phoneInput.addEventListener('input', function (e) {
        e.target.value = formatPhoneInput(e.target.value);
      });
    }
    var btn = document.getElementById('fidAdminStampBtn');
    if (btn) btn.addEventListener('click', adminStamp);

    var recentEl = document.getElementById('fidRecentStamps');
    if (recentEl) {
      recentEl.addEventListener('click', function (e) {
        var rm = e.target.closest('[data-fid-remove]');
        if (!rm) return;
        if (!window.confirm('Remover este carimbo?')) return;
        removeStamp(rm.getAttribute('data-fid-remove'));
      });
    }
    var refreshBtn = document.getElementById('fidAdminRefreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', function () { fetchAdminStamps(); });

    if (sb && sb.auth && typeof sb.auth.onAuthStateChange === 'function') {
      sb.auth.onAuthStateChange(function (event, session) {
        if (session) fetchAdminStamps();
        else { adminState.stamps = []; adminState.loaded = false; renderAdminDueList(); }
      });
    } else if (sb) {
      Promise.resolve(sb.auth.getSession()).then(function (res) {
        if (res && res.data && res.data.session) fetchAdminStamps();
      }, function () { /* sem sessão: painel continua bloqueado pelo app.js */ });
    }
  }

  // --------------------------------------------------
  // CLIENTE — eventos
  // --------------------------------------------------
  function initClientFidelidade() {
    var phoneInput = document.getElementById('fidPhoneInput');
    var viewBtn = document.getElementById('fidViewBtn');
    var notifyBtn = document.getElementById('fidNotifyBtn');
    var icsBtn = document.getElementById('fidIcsBtn');
    var manualBtn = document.getElementById('fidManualBtn');
    var manualDate = document.getElementById('fidLastCutDate');

    if (manualDate) manualDate.max = todayISO();

    // Sincroniza com o telefone já usado em "Meus horários"
    var filterPhone = document.getElementById('filterPhone');
    if (phoneInput && filterPhone && filterPhone.value) {
      phoneInput.value = filterPhone.value;
    } else if (phoneInput && getStoredPhone()) {
      phoneInput.value = formatPhoneInput(getStoredPhone());
    }

    if (phoneInput) {
      phoneInput.addEventListener('input', function (e) {
        e.target.value = formatPhoneInput(e.target.value);
      });
      phoneInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (viewBtn) viewBtn.click();
        }
      });
    }

    // Se o cliente digitar o telefone em "Meus horários", reflete aqui
    if (filterPhone && phoneInput) {
      filterPhone.addEventListener('input', function () {
        if (document.activeElement !== phoneInput) phoneInput.value = filterPhone.value;
      });
    }

    if (viewBtn) {
      viewBtn.addEventListener('click', function () {
        var digits = normalizePhone(phoneInput ? phoneInput.value : '');
        var msg = document.getElementById('fidClientFeedback');
        if (!isValidPhone(digits)) {
          if (msg) { msg.textContent = 'Digite seu WhatsApp com DDD para ver seu cartão.'; msg.className = 'form-feedback is-error'; }
          return;
        }
        storePhone(digits);
        if (filterPhone) filterPhone.value = formatPhoneInput(digits);
        if (msg) { msg.textContent = 'Carregando seu cartão...'; msg.className = 'form-feedback'; }
        loadClientCard(digits).then(function () {
          if (msg) {
            msg.textContent = clientState.source === 'local' && clientState.card.total > 0
              ? 'Mostrando carimbos salvos neste aparelho.'
              : '';
            msg.className = 'form-feedback';
          }
        });
      });
    }

    if (notifyBtn) {
      notifyBtn.addEventListener('click', function () {
        if (!('Notification' in window)) return;
        var done = function () {
          updateNotifyButton();
          renderClientAll();
        };
        if (typeof Notification.requestPermission === 'function' && Notification.permission === 'default') {
          var p = Notification.requestPermission();
          if (p && typeof p.then === 'function') p.then(done, done);
          else done();
        } else {
          done();
        }
      });
    }

    if (icsBtn) {
      icsBtn.addEventListener('click', function () {
        var last = resolveLastCut();
        downloadReminderIcs(getReturnInfo(last ? last.date : null));
      });
    }

    if (manualBtn) {
      manualBtn.addEventListener('click', function () {
        var digits = normalizePhone(phoneInput ? phoneInput.value : '') || clientState.phoneDigits;
        var msg = document.getElementById('fidClientFeedback');
        var date = manualDate ? manualDate.value : '';
        if (!isValidPhone(digits)) {
          if (msg) { msg.textContent = 'Digite seu WhatsApp acima antes de salvar a data do último corte.'; msg.className = 'form-feedback is-error'; }
          return;
        }
        if (!date || !parseISODate(date)) {
          if (msg) { msg.textContent = 'Escolha a data do seu último corte.'; msg.className = 'form-feedback is-error'; }
          return;
        }
        storePhone(digits);
        clientState.phoneDigits = digits;
        setManualLastCut(digits, date);
        if (msg) { msg.textContent = 'Lembrete calculado a partir de ' + formatDateShort(date) + '.'; msg.className = 'form-feedback is-success'; }
        renderClientAll();
      });
    }

    // Abertura: se já há telefone salvo, carrega o cartão sozinho
    var initial = normalizePhone(phoneInput ? phoneInput.value : '') || getStoredPhone();
    if (isValidPhone(initial)) {
      if (phoneInput) phoneInput.value = formatPhoneInput(initial);
      loadClientCard(initial);
    } else {
      renderClientAll();
    }

    // Enquanto a página ficar aberta, reavalia o aviso de tempos em tempos
    window.setInterval(function () {
      if (isAdminPage()) return;
      renderClientAll();
    }, 60000);
  }

  function init() {
    if (isAdminPage()) {
      initAdminFidelidade();
      return;
    }
    if (!document.getElementById('fidStamps')) return;
    initClientFidelidade();
  }

  // Exposto só para testes/manutenção das regras (datas e cartão)
  window.JonaxFidelidade = {
    PAID_BEFORE_FREE: PAID_BEFORE_FREE,
    RETURN_DAYS: RETURN_DAYS,
    computeReturnDate: computeReturnDate,
    getReturnInfo: getReturnInfo,
    computeCard: computeCard,
    normalizePhone: normalizePhone,
    toInternationalPhone: toInternationalPhone,
    addDaysISO: addDaysISO,
    diffDays: diffDays
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
