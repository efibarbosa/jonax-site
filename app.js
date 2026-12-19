/**
 * Barbearia Jonax - Agendamento
 * Vanilla JS + Supabase: services, booking form, availability and appointments.
 */
(function () {
  'use strict';

  // --------------------------------------------------
  // CONFIG & DATA
  // --------------------------------------------------
  var SUPABASE_URL = 'https://hwkzamfuzxndjndaqhlb.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh3a3phbWZ1enhuZGpuZGFxaGxiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3NzA1MjcsImV4cCI6MjExMjM0NjUyN30.yzjRKNjFSUMJNzK_j2vGQvYwlBgc97O_2XwpC4Rg6zA';

  var WHATSAPP_NUMBER = '5521982629761';
  var LAST_PHONE_KEY = 'jonax_last_phone_v1';

  var sb = null;
  if (window.supabase && typeof window.supabase.createClient === 'function') {
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }

  var SERVICES = [
    {
      id: 'corte',
      name: 'Corte Degradê',
      description: 'Corte degradê ou moderno, com acabamento caprichado e finalização.',
      duration: 30,
      price: 30,
      icon: 'scissors'
    },
    {
      id: 'barba',
      name: 'Barba',
      description: 'Aparar, desenhar e hidratar. Toalha quente e acabamento impecável.',
      duration: 30,
      price: 20,
      icon: 'beard'
    },
    {
      id: 'combo',
      name: 'Corte + Barba',
      description: 'O pacote completo: corte e barba com todo o cuidado que você merece.',
      duration: 60,
      price: 45,
      icon: 'combo'
    },
    {
      id: 'sobrancelha',
      name: 'Sobrancelha',
      description: 'Limpeza e alinhamento para valorizar o olhar, com acabamento natural.',
      duration: 15,
      price: 10,
      icon: 'brow'
    },
    {
      id: 'corte-pigmentado',
      name: 'Corte + Pigmentado',
      description: 'Corte com pigmentação para realçar o contorno e dar mais definição ao visual.',
      duration: 45,
      price: 45,
      icon: 'drop'
    },
    {
      id: 'corte-nevou',
      name: 'Corte + Nevou',
      description: 'Corte com descoloração platinada (efeito nevou) para um visual claro, moderno e marcante.',
      duration: 60,
      price: 85,
      icon: 'snow'
    }
  ];

  var OPEN_HOUR = 9;   // 09:00
  var CLOSE_HOUR = 19; // 19:00 (last slot starts before close)
  var SLOT_MINUTES = 30;

  var MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

  // --------------------------------------------------
  // STATE
  // --------------------------------------------------
  var occupiedSlots = [];        // { date, time, durationMinutes }
  var myAppointments = [];       // appointments for the phone in the filter
  var adminItems = [];           // appointments loaded on the admin page
  var adminPeriod = null;        // current admin period (day or month)
  var adminView = 'day';         // 'day' | 'month'

  // --------------------------------------------------
  // UTILITIES
  // --------------------------------------------------
  function pad(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function toISODate(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function todayISO() {
    return toISODate(new Date());
  }

  function parseISODate(iso) {
    var parts = String(iso || '').split('-');
    if (parts.length !== 3) return null;
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function formatDateLong(iso) {
    var d = parseISODate(iso);
    if (!d) return iso;
    return d.getDate() + ' de ' + MONTHS_LONG[d.getMonth()] + ' de ' + d.getFullYear();
  }

  function formatDateLongWithWeekday(iso) {
    var d = parseISODate(iso);
    if (!d) return iso;
    return WEEKDAYS[d.getDay()] + ', ' + d.getDate() + ' de ' + MONTHS_LONG[d.getMonth()];
  }

  function formatDateShort(iso) {
    var d = parseISODate(iso);
    if (!d) return iso;
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  function formatPrice(value) {
    return 'R$ ' + value;
  }

  function minutesToTime(totalMinutes) {
    var h = Math.floor(totalMinutes / 60);
    var m = totalMinutes % 60;
    return pad(h) + ':' + pad(m);
  }

  function timeToMinutes(timeStr) {
    var parts = String(timeStr || '0:0').split(':');
    return Number(parts[0]) * 60 + Number(parts[1]);
  }

  function getServiceById(id) {
    for (var i = 0; i < SERVICES.length; i++) {
      if (SERVICES[i].id === id) return SERVICES[i];
    }
    return null;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizePhone(str) {
    return String(str || '').replace(/\D/g, '');
  }

  function formatPhoneInput(value) {
    var digits = normalizePhone(value).slice(0, 11);
    if (digits.length === 0) return '';
    if (digits.length <= 2) return '(' + digits;
    if (digits.length <= 6) return '(' + digits.slice(0, 2) + ') ' + digits.slice(2);
    if (digits.length <= 10) {
      return '(' + digits.slice(0, 2) + ') ' + digits.slice(2, 6) + '-' + digits.slice(6);
    }
    return '(' + digits.slice(0, 2) + ') ' + digits.slice(2, 7) + '-' + digits.slice(7);
  }

  function isValidPhone(value) {
    var d = normalizePhone(value);
    return d.length >= 10 && d.length <= 11;
  }

  function isSunday(isoDate) {
    var d = parseISODate(isoDate);
    return d ? d.getDay() === 0 : false;
  }

  function isPastDate(isoDate) {
    return isoDate < todayISO();
  }

  function getNowMinutes() {
    var now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }

  function getStoredPhone() {
    try { return normalizePhone(localStorage.getItem(LAST_PHONE_KEY) || ''); } catch (e) { return ''; }
  }

  function storePhone(digits) {
    try { localStorage.setItem(LAST_PHONE_KEY, digits); } catch (e) { /* ignore */ }
  }

  function rowToAppointment(row) {
    return {
      id: row.id,
      serviceId: row.service_id,
      serviceName: row.service_name,
      price: row.price,
      durationMinutes: row.duration_minutes,
      date: row.date,
      time: row.time,
      name: row.name,
      phone: row.phone,
      notes: row.notes,
      createdAt: row.created_at
    };
  }

  // --------------------------------------------------
  // SUPABASE DATA LAYER
  // --------------------------------------------------
  function hasSupabase() {
    return !!sb;
  }

  function fetchOccupiedSlots() {
    if (!sb) return Promise.resolve([]);
    return Promise.resolve(sb.rpc('horarios_ocupados')).then(function (res) {
      if (res.error) throw res.error;
      occupiedSlots = (res.data || []).map(function (r) {
        return { date: r.date, time: r.time, durationMinutes: Number(r.duration_minutes) || 30 };
      });
      return occupiedSlots;
    });
  }

  function refreshOccupiedSlots() {
    return fetchOccupiedSlots().then(function () {
      renderTimeSlots();
    }, function () {
      // Keep the page usable even if the request fails
    });
  }

  function fetchMyAppointments(phoneDigits) {
    if (!sb || !phoneDigits) {
      myAppointments = [];
      renderAppointments();
      return Promise.resolve();
    }
    return Promise.resolve(sb.rpc('meus_agendamentos', { telefone: phoneDigits })).then(function (res) {
      if (res.error) throw res.error;
      myAppointments = (res.data || []).map(rowToAppointment);
      renderAppointments();
    }, function () {
      myAppointments = [];
      renderAppointments();
    });
  }

  function createAppointment(payload) {
    if (!sb) return Promise.reject(new Error('Supabase unavailable'));
    return Promise.resolve(sb.from('agendamentos').insert(payload));
  }

  function cancelAppointmentOnServer(id, phoneDigits) {
    if (!sb) return Promise.reject(new Error('Supabase unavailable'));
    return Promise.resolve(sb.rpc('cancelar_agendamento', { p_id: id, telefone: phoneDigits }));
  }

  function adminFetchRange(startIso, endIso) {
    if (!sb) return Promise.resolve([]);
    return Promise.resolve(
      sb.from('agendamentos')
        .select('*')
        .gte('date', startIso)
        .lte('date', endIso)
        .order('date', { ascending: true })
        .order('time', { ascending: true })
    ).then(function (res) {
      if (res.error) throw res.error;
      return (res.data || []).map(rowToAppointment);
    });
  }

  // --------------------------------------------------
  // SCHEDULING LOGIC
  // --------------------------------------------------
  function generateSlots() {
    var slots = [];
    for (var m = OPEN_HOUR * 60; m < CLOSE_HOUR * 60; m += SLOT_MINUTES) {
      slots.push(minutesToTime(m));
    }
    return slots;
  }

  function getOccupiedForDate(isoDate) {
    return occupiedSlots.filter(function (a) { return a.date === isoDate; });
  }

  // Returns true if [start, start+duration) overlaps with [otherStart, otherStart+otherDuration)
  function overlaps(startA, durationA, startB, durationB) {
    return startA < startB + durationB && startB < startA + durationA;
  }

  function isSlotAvailable(isoDate, slotTime, serviceDuration) {
    var slotStart = timeToMinutes(slotTime);
    var slotEnd = slotStart + serviceDuration;

    // Must end by closing time
    if (slotEnd > CLOSE_HOUR * 60) return false;

    // Must not be in the past (for today)
    if (isoDate === todayISO()) {
      if (slotStart <= getNowMinutes()) return false;
    }

    // Must not overlap existing appointments
    var dayAppointments = getOccupiedForDate(isoDate);
    for (var i = 0; i < dayAppointments.length; i++) {
      var a = dayAppointments[i];
      var aStart = timeToMinutes(a.time);
      var aDuration = Number(a.durationMinutes) || 30;
      if (overlaps(slotStart, serviceDuration, aStart, aDuration)) {
        return false;
      }
    }
    return true;
  }

  function hasConflict(isoDate, slotTime, serviceDuration) {
    return !isSlotAvailable(isoDate, slotTime, serviceDuration);
  }

  // --------------------------------------------------
  // RENDERING
  // --------------------------------------------------
  function getServiceIcon(name) {
    var icons = {
      scissors: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>',
      beard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12c0 4.4-3.6 8-8 8s-8-3.6-8-8"/><path d="M4 12c0-1 .5-2 1.5-2.5S8 9 9 10c.5.5 1.5 1 3 1s2.5-.5 3-1c1-1 2.5-1 3.5-.5S20 11 20 12"/><path d="M8 14c.5 1.5 2 2.5 4 2.5s3.5-1 4-2.5"/></svg>',
      combo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l1.8 4.8L18.5 8l-3.9 3.7 1 5.3-3.6-2.2L8.4 17l1-5.3L5.5 8l4.7-1.2L12 2z"/><path d="M7 20h10"/></svg>',
      brow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-5 10-5 10 5 10 5"/><path d="M2 12s3.5 5 10 5 10-5 10-5"/><circle cx="12" cy="12" r="2.5"/></svg>',
      drop: '<img src="gota.png" alt="" class="service-icon-img" width="38" height="38">',
      snow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="2" x2="12" y2="22"/><line x1="3.3" y1="7" x2="20.7" y2="17"/><line x1="20.7" y1="7" x2="3.3" y2="17"/><path d="M12 2l-2 2M12 2l2 2M12 22l-2-2M12 22l2-2"/></svg>'
    };
    return icons[name] || icons.scissors;
  }

  function renderServices() {
    var grid = document.getElementById('servicesGrid');
    if (!grid) return;
    var html = '';
    for (var i = 0; i < SERVICES.length; i++) {
      var s = SERVICES[i];
      html += '<article class="service-card" data-service-id="' + escapeHtml(s.id) + '">';
      html += '  <div class="service-icon">' + getServiceIcon(s.icon) + '</div>';
      html += '  <h3 class="service-name">' + escapeHtml(s.name) + '</h3>';
      html += '  <p class="service-desc">' + escapeHtml(s.description) + '</p>';
      html += '  <div class="service-meta">';
      html += '    <span class="service-duration">';
      html += '      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
      html += '      ' + s.duration + ' min';
      html += '    </span>';
      html += '    <span class="service-price">' + formatPrice(s.price) + '</span>';
      html += '  </div>';
      html += '  <button type="button" class="btn btn-choose" data-choose-service="' + escapeHtml(s.id) + '">Escolher este</button>';
      html += '</article>';
    }
    grid.innerHTML = html;
  }

  function populateServiceSelect() {
    var select = document.getElementById('serviceSelect');
    if (!select) return;
    var html = '<option value="">Selecione um serviço</option>';
    for (var i = 0; i < SERVICES.length; i++) {
      var s = SERVICES[i];
      html += '<option value="' + escapeHtml(s.id) + '">' + escapeHtml(s.name) + ' — ' + formatPrice(s.price) + ' (' + s.duration + ' min)</option>';
    }
    select.innerHTML = html;
  }

  function renderTimeSlots() {
    var dateInput = document.getElementById('dateInput');
    var serviceSelect = document.getElementById('serviceSelect');
    var timeSelect = document.getElementById('timeSelect');
    if (!dateInput || !serviceSelect || !timeSelect) return;

    var isoDate = dateInput.value;
    var service = getServiceById(serviceSelect.value);
    var duration = service ? service.duration : 30;
    var previousValue = timeSelect.value;

    if (!isoDate) {
      timeSelect.innerHTML = '<option value="">Selecione a data primeiro</option>';
      return;
    }

    if (isSunday(isoDate)) {
      timeSelect.innerHTML = '<option value="">Domingo fechado — escolha outro dia</option>';
      return;
    }

    if (isPastDate(isoDate)) {
      timeSelect.innerHTML = '<option value="">Data passada — escolha outra data</option>';
      return;
    }

    var slots = generateSlots();
    var availableCount = 0;
    var html = '<option value="">Selecione um horário</option>';

    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var available = isSlotAvailable(isoDate, slot, duration);
      if (available) {
        availableCount++;
        var selected = slot === previousValue ? ' selected' : '';
        html += '<option value="' + slot + '"' + selected + '>' + slot + '</option>';
      } else {
        html += '<option value="' + slot + '" disabled>' + slot + ' — indisponível</option>';
      }
    }

    if (availableCount === 0) {
      html = '<option value="">Nenhum horário disponível neste dia</option>';
    }

    timeSelect.innerHTML = html;

    // If previously selected slot is no longer available, clear it
    if (previousValue && !isSlotAvailable(isoDate, previousValue, duration)) {
      timeSelect.value = '';
    }
  }

  function updateSummary() {
    var serviceSelect = document.getElementById('serviceSelect');
    var dateInput = document.getElementById('dateInput');
    var timeSelect = document.getElementById('timeSelect');
    var summaryService = document.getElementById('summaryService');
    var summaryDateTime = document.getElementById('summaryDateTime');
    var summaryPrice = document.getElementById('summaryPrice');

    var service = getServiceById(serviceSelect ? serviceSelect.value : '');
    var dateVal = dateInput ? dateInput.value : '';
    var timeVal = timeSelect ? timeSelect.value : '';

    if (summaryService) {
      summaryService.textContent = service ? service.name + ' (' + service.duration + ' min)' : '—';
    }
    if (summaryDateTime) {
      if (dateVal && timeVal) {
        summaryDateTime.textContent = formatDateShort(dateVal) + ' às ' + timeVal;
      } else if (dateVal) {
        summaryDateTime.textContent = formatDateShort(dateVal) + ' (escolha o horário)';
      } else {
        summaryDateTime.textContent = '—';
      }
    }
    if (summaryPrice) {
      summaryPrice.textContent = service ? formatPrice(service.price) : '—';
    }
  }

  function emptyState(title, msg) {
    return '<div class="empty-state">' +
      '<div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>' +
      '<p class="empty-title">' + title + '</p>' +
      '<p class="empty-text">' + msg + '</p>' +
      '</div>';
  }

  function renderAppointments() {
    var list = document.getElementById('appointmentsList');
    var filterPhone = document.getElementById('filterPhone');
    if (!list) return;

    var filterDigits = normalizePhone(filterPhone ? filterPhone.value : '');

    if (filterDigits.length < 10) {
      list.innerHTML = emptyState('Consulte seus horários', 'Digite seu telefone no campo acima para ver seus agendamentos.');
      return;
    }

    var nowIso = todayISO();
    var nowMinutes = getNowMinutes();

    var items = myAppointments.filter(function (a) {
      if (a.date > nowIso) return true;
      if (a.date === nowIso) {
        var end = timeToMinutes(a.time) + (Number(a.durationMinutes) || 30);
        return end > nowMinutes - 30;
      }
      return false;
    });

    items.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return a.time < b.time ? -1 : a.time > b.time ? 1 : 0;
    });

    if (items.length === 0) {
      list.innerHTML = emptyState('Nada encontrado', 'Nenhum agendamento futuro encontrado para este telefone.');
      return;
    }

    var html = '';
    for (var i = 0; i < items.length; i++) {
      var a = items[i];
      var d = parseISODate(a.date);
      var day = d ? d.getDate() : '';
      var month = d ? MONTHS_SHORT[d.getMonth()] : '';
      var service = getServiceById(a.serviceId);
      var serviceName = a.serviceName || (service ? service.name : 'Serviço');
      var price = a.price != null ? a.price : (service ? service.price : 0);

      html += '<article class="appointment-card" data-appointment-id="' + escapeHtml(a.id) + '">';
      html += '  <div class="appt-date-badge">';
      html += '    <span class="appt-day">' + day + '</span>';
      html += '    <span class="appt-month">' + escapeHtml(month) + '</span>';
      html += '  </div>';
      html += '  <div class="appt-main">';
      html += '    <p class="appt-service">' + escapeHtml(serviceName) + '</p>';
      html += '    <div class="appt-meta">';
      html += '      <span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>' + escapeHtml(formatDateShort(a.date)) + ' às ' + escapeHtml(a.time) + '</span>';
      html += '      <span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>' + escapeHtml(a.name) + '</span>';
      html += '    </div>';
      if (a.notes) {
        html += '    <p class="appt-client">Obs.: ' + escapeHtml(a.notes) + '</p>';
      }
      html += '  </div>';
      html += '  <div class="appt-actions">';
      html += '    <span class="appt-price">' + formatPrice(price) + '</span>';
      html += '    <button type="button" class="btn-cancel" data-cancel-id="' + escapeHtml(a.id) + '">Cancelar</button>';
      html += '  </div>';
      html += '</article>';
    }

    list.innerHTML = html;
  }

  // --------------------------------------------------
  // FORM & VALIDATION
  // --------------------------------------------------
  function clearErrors() {
    var fields = ['service', 'date', 'time', 'name', 'phone'];
    for (var i = 0; i < fields.length; i++) {
      var err = document.getElementById('err-' + fields[i]);
      if (err) err.textContent = '';
    }
    var inputs = ['serviceSelect', 'dateInput', 'timeSelect', 'nameInput', 'phoneInput'];
    for (var j = 0; j < inputs.length; j++) {
      var el = document.getElementById(inputs[j]);
      if (el) el.classList.remove('has-error');
    }
    setFeedback('', '');
  }

  function showFieldError(fieldKey, inputId, message) {
    var err = document.getElementById('err-' + fieldKey);
    if (err) err.textContent = message;
    var input = document.getElementById(inputId);
    if (input) input.classList.add('has-error');
  }

  function clearFieldError(fieldKey, inputId) {
    var err = document.getElementById('err-' + fieldKey);
    if (err) err.textContent = '';
    var input = document.getElementById(inputId);
    if (input) input.classList.remove('has-error');
  }

  function setFeedback(message, type) {
    var el = document.getElementById('formFeedback');
    if (!el) return;
    el.textContent = message;
    el.className = 'form-feedback' + (type ? ' is-' + type : '');
  }

  function getFormData() {
    return {
      serviceId: (document.getElementById('serviceSelect').value || '').trim(),
      date: (document.getElementById('dateInput').value || '').trim(),
      time: (document.getElementById('timeSelect').value || '').trim(),
      name: (document.getElementById('nameInput').value || '').trim(),
      phone: (document.getElementById('phoneInput').value || '').trim(),
      notes: (document.getElementById('notesInput').value || '').trim()
    };
  }

  function validateForm(data) {
    var ok = true;
    var service = getServiceById(data.serviceId);

    if (!data.serviceId || !service) {
      showFieldError('service', 'serviceSelect', 'Selecione um serviço.');
      ok = false;
    }
    if (!data.date) {
      showFieldError('date', 'dateInput', 'Escolha uma data.');
      ok = false;
    } else if (isPastDate(data.date)) {
      showFieldError('date', 'dateInput', 'Escolha uma data a partir de hoje.');
      ok = false;
    } else if (isSunday(data.date)) {
      showFieldError('date', 'dateInput', 'Não atendemos aos domingos. Escolha outro dia.');
      ok = false;
    }
    if (!data.time) {
      showFieldError('time', 'timeSelect', 'Escolha um horário.');
      ok = false;
    }
    if (!data.name) {
      showFieldError('name', 'nameInput', 'Informe seu nome.');
      ok = false;
    } else if (data.name.length < 2) {
      showFieldError('name', 'nameInput', 'Informe um nome válido.');
      ok = false;
    }
    if (!data.phone) {
      showFieldError('phone', 'phoneInput', 'Informe seu telefone ou WhatsApp.');
      ok = false;
    } else if (!isValidPhone(data.phone)) {
      showFieldError('phone', 'phoneInput', 'Informe um telefone válido com DDD.');
      ok = false;
    }

    // Availability check (only if basics are valid)
    if (ok && service) {
      if (!isSlotAvailable(data.date, data.time, service.duration)) {
        showFieldError('time', 'timeSelect', 'Esse horário não está mais disponível. Escolha outro.');
        ok = false;
      }
    }

    return ok;
  }

  // --------------------------------------------------
  // WHATSAPP MESSAGES
  // --------------------------------------------------
  function buildWhatsAppLink(appointment) {
    var lines = [
      'Olá! Gostaria de confirmar um agendamento:',
      '',
      '*Serviço:* ' + appointment.serviceName,
      '*Data:* ' + formatDateShort(appointment.date) + ' (' + formatDateLongWithWeekday(appointment.date) + ')',
      '*Horário:* ' + appointment.time,
      '*Nome:* ' + appointment.name,
      '*Telefone:* ' + appointment.phone,
      '*Valor:* ' + formatPrice(appointment.price)
    ];
    if (appointment.notes) {
      lines.push('*Observação:* ' + appointment.notes);
    }
    return 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(lines.join('\n'));
  }

  function buildCancelWhatsAppLink(appointment) {
    var lines = [
      'Olá! Gostaria de avisar o cancelamento de um agendamento:',
      '',
      '*Serviço:* ' + appointment.serviceName,
      '*Data:* ' + formatDateShort(appointment.date) + ' (' + formatDateLongWithWeekday(appointment.date) + ')',
      '*Horário:* ' + appointment.time,
      '*Nome:* ' + appointment.name,
      '*Telefone:* ' + appointment.phone,
      '*Valor:* ' + formatPrice(appointment.price)
    ];
    if (appointment.notes) {
      lines.push('*Observação:* ' + appointment.notes);
    }
    return 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(lines.join('\n'));
  }

  function buildSummaryText(label, list, withDate) {
    var total = list.length;
    var lines = [
      'Resumo de agendamentos - ' + label,
      '',
      '*Total de agendamentos:* ' + total
    ];

    if (total === 0) {
      lines.push('');
      lines.push('Nenhum agendamento para este período.');
      return lines.join('\n');
    }

    var totalValue = 0;
    lines.push('');
    lines.push('*Lista:*');
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      totalValue += Number(a.price) || 0;
      lines.push((i + 1) + '. ' + (withDate ? formatDateShort(a.date) + ' ' : '') + a.time + ' - ' + a.serviceName + ' (' + a.name + ')');
    }
    lines.push('');
    lines.push('*Valor estimado:* ' + formatPrice(totalValue));
    return lines.join('\n');
  }

  function buildSummaryWhatsAppLink(label, list, withDate) {
    return 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(buildSummaryText(label, list, withDate));
  }

  // --------------------------------------------------
  // SUBMIT
  // --------------------------------------------------
  function handleSubmit(e) {
    e.preventDefault();
    clearErrors();

    var data = getFormData();
    if (!validateForm(data)) {
      setFeedback('Revise os campos destacados.', 'error');
      return;
    }

    var service = getServiceById(data.serviceId);
    var submitBtn = document.getElementById('submitBtn');
    if (submitBtn) submitBtn.disabled = true;
    setFeedback('Salvando agendamento...', '');

    var payload = {
      service_id: service.id,
      service_name: service.name,
      price: service.price,
      duration_minutes: service.duration,
      date: data.date,
      time: data.time,
      name: data.name,
      phone: data.phone,
      notes: data.notes || null
    };

    fetchOccupiedSlots()
      .then(function () {
        if (hasConflict(data.date, data.time, service.duration)) {
          showFieldError('time', 'timeSelect', 'Esse horário acabou de ser reservado. Escolha outro.');
          setFeedback('Esse horário não está mais disponível.', 'error');
          renderTimeSlots();
          return { skipped: true };
        }
        return createAppointment(payload);
      })
      .then(function (res) {
        if (!res || res.skipped) return;
        if (res.error) {
          setFeedback('Não foi possível salvar o agendamento. Tente novamente.', 'error');
          return;
        }

        var phoneDigits = normalizePhone(data.phone);
        storePhone(phoneDigits);
        var filter = document.getElementById('filterPhone');
        if (filter) filter.value = formatPhoneInput(data.phone);
        fetchMyAppointments(phoneDigits);

        var keepPhone = data.phone;
        var keepName = data.name;
        document.getElementById('bookingForm').reset();
        document.getElementById('nameInput').value = keepName;
        document.getElementById('phoneInput').value = keepPhone;

        return fetchOccupiedSlots().then(function () {
          renderTimeSlots();
          updateSummary();
          showConfirmation({
            serviceName: service.name,
            price: service.price,
            date: data.date,
            time: data.time,
            name: data.name,
            phone: data.phone,
            notes: data.notes
          });
        });
      })
      .catch(function () {
        setFeedback('Erro de conexão. Verifique sua internet e tente novamente.', 'error');
      })
      .then(function () {
        if (submitBtn) submitBtn.disabled = false;
      });
  }

  // --------------------------------------------------
  // MODAL
  // --------------------------------------------------
  var lastFocusBeforeModal = null;

  function openModal() {
    var modal = document.getElementById('confirmModal');
    if (!modal) return;
    lastFocusBeforeModal = document.activeElement;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    var closeBtn = document.getElementById('modalClose');
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    var modal = document.getElementById('confirmModal');
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    if (lastFocusBeforeModal && typeof lastFocusBeforeModal.focus === 'function') {
      lastFocusBeforeModal.focus();
    }
  }

  function showConfirmation(appointment) {
    document.getElementById('modalClientName').textContent = firstName(appointment.name);
    document.getElementById('modalService').textContent = appointment.serviceName;
    document.getElementById('modalDate').textContent = formatDateLongWithWeekday(appointment.date);
    document.getElementById('modalTime').textContent = appointment.time;
    document.getElementById('modalPrice').textContent = formatPrice(appointment.price);
    var wa = document.getElementById('modalWhatsapp');
    if (wa) wa.href = buildWhatsAppLink(appointment);
    openModal();
  }

  function firstName(name) {
    var parts = String(name || '').trim().split(/\s+/);
    return parts[0] || 'cliente';
  }

  // --------------------------------------------------
  // CANCEL
  // --------------------------------------------------
  function cancelAppointment(id) {
    var appt = null;
    for (var i = 0; i < myAppointments.length; i++) {
      if (myAppointments[i].id === id) { appt = myAppointments[i]; break; }
    }
    if (!appt) return;

    var msg = 'Cancelar o agendamento de ' + appt.serviceName + ' em ' + formatDateShort(appt.date) + ' às ' + appt.time + '?';
    if (!window.confirm(msg)) return;

    var phoneDigits = normalizePhone(appt.phone);

    // Open WhatsApp while we still have the user gesture (avoids popup blockers)
    window.open(buildCancelWhatsAppLink(appt), '_blank', 'noopener');

    cancelAppointmentOnServer(id, phoneDigits).then(function (res) {
      if (res.error) {
        window.alert('Não foi possível cancelar no servidor. Tente novamente.');
        return;
      }
      fetchMyAppointments(phoneDigits);
      refreshOccupiedSlots();
    }, function () {
      window.alert('Erro de conexão ao cancelar. Tente novamente.');
    });
  }

  // --------------------------------------------------
  // EVENTS
  // --------------------------------------------------
  var filterDebounce = 0;

  function bindEvents() {
    // Nav toggle
    var navToggle = document.getElementById('navToggle');
    var mainNav = document.getElementById('mainNav');
    if (navToggle && mainNav) {
      navToggle.addEventListener('click', function () {
        var isOpen = mainNav.classList.toggle('is-open');
        navToggle.classList.toggle('is-open', isOpen);
        navToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });

      // Close mobile nav when clicking a link
      mainNav.addEventListener('click', function (e) {
        var link = e.target.closest('a');
        if (link) {
          mainNav.classList.remove('is-open');
          navToggle.classList.remove('is-open');
          navToggle.setAttribute('aria-expanded', 'false');
        }
      });
    }

    // Service cards "Escolher" buttons (delegation)
    var servicesGrid = document.getElementById('servicesGrid');
    if (servicesGrid) {
      servicesGrid.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-choose-service]');
        if (!btn) return;
        var serviceId = btn.getAttribute('data-choose-service');
        var select = document.getElementById('serviceSelect');
        if (select) {
          select.value = serviceId;
          clearFieldError('service', 'serviceSelect');
          renderTimeSlots();
          updateSummary();
        }
        scrollToBooking();
      });
    }

    // Form changes
    var serviceSelect = document.getElementById('serviceSelect');
    var dateInput = document.getElementById('dateInput');
    var timeSelect = document.getElementById('timeSelect');
    var nameInput = document.getElementById('nameInput');
    var phoneInput = document.getElementById('phoneInput');

    if (serviceSelect) {
      serviceSelect.addEventListener('change', function () {
        clearFieldError('service', 'serviceSelect');
        renderTimeSlots();
        updateSummary();
      });
    }

    if (dateInput) {
      dateInput.addEventListener('change', function () {
        clearFieldError('date', 'dateInput');
        renderTimeSlots();
        updateSummary();
      });
    }

    if (timeSelect) {
      timeSelect.addEventListener('change', function () {
        clearFieldError('time', 'timeSelect');
        updateSummary();
      });
    }

    if (nameInput) {
      nameInput.addEventListener('input', function () {
        clearFieldError('name', 'nameInput');
      });
    }

    if (phoneInput) {
      phoneInput.addEventListener('input', function (e) {
        e.target.value = formatPhoneInput(e.target.value);
        clearFieldError('phone', 'phoneInput');
      });
    }

    // Submit
    var form = document.getElementById('bookingForm');
    if (form) {
      form.addEventListener('submit', handleSubmit);
    }

    // Filter appointments by phone
    var filterPhone = document.getElementById('filterPhone');
    if (filterPhone) {
      filterPhone.addEventListener('input', function (e) {
        var formatted = formatPhoneInput(e.target.value);
        e.target.value = formatted;
        var digits = normalizePhone(formatted);
        window.clearTimeout(filterDebounce);
        if (digits.length >= 10) {
          storePhone(digits);
          filterDebounce = window.setTimeout(function () {
            fetchMyAppointments(digits);
          }, 350);
        } else {
          myAppointments = [];
          renderAppointments();
        }
      });
    }

    // Cancel appointment (delegation)
    var appointmentsList = document.getElementById('appointmentsList');
    if (appointmentsList) {
      appointmentsList.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-cancel-id]');
        if (!btn) return;
        cancelAppointment(btn.getAttribute('data-cancel-id'));
      });
    }

    // Modal
    var modalClose = document.getElementById('modalClose');
    var modalBackdrop = document.getElementById('modalBackdrop');
    var modalGoToAppointments = document.getElementById('modalGoToAppointments');

    if (modalClose) modalClose.addEventListener('click', closeModal);
    if (modalBackdrop) modalBackdrop.addEventListener('click', closeModal);
    if (modalGoToAppointments) {
      modalGoToAppointments.addEventListener('click', function () {
        closeModal();
        var target = document.getElementById('meus-agendamentos');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var modal = document.getElementById('confirmModal');
        if (modal && modal.classList.contains('is-open')) {
          closeModal();
        }
      }
    });
  }

  function scrollToBooking() {
    var target = document.getElementById('bookingForm') || document.getElementById('agendar');
    if (!target) return;
    var header = document.querySelector('.site-header');
    var offset = (header ? header.offsetHeight : 80) + 16;
    var top = target.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    // Focus the date or service after scroll settles a bit
    window.setTimeout(function () {
      var serviceSelect = document.getElementById('serviceSelect');
      if (serviceSelect && !serviceSelect.value) {
        serviceSelect.focus({ preventScroll: true });
      } else {
        var dateInput = document.getElementById('dateInput');
        if (dateInput) dateInput.focus({ preventScroll: true });
      }
    }, 350);
  }

  // --------------------------------------------------
  // INIT
  // --------------------------------------------------
  function setDateBounds() {
    var dateInput = document.getElementById('dateInput');
    if (!dateInput) return;
    var today = new Date();
    var max = new Date();
    max.setDate(max.getDate() + 60);
    dateInput.min = toISODate(today);
    dateInput.max = toISODate(max);
  }

  function setFooterYear() {
    var el = document.getElementById('footerYear');
    if (el) el.textContent = String(new Date().getFullYear());
  }

  function initScrollBackgroundAnimation() {
    var heroBg = document.querySelector('.hero-bg');
    var servicesBg = document.querySelector('.services-bg');
    var servicesSection = document.querySelector('.section-services');
    if (!heroBg && !servicesBg) return;

    var lastY = window.scrollY || 0;
    var currentY = lastY;
    var targetY = lastY;
    var lastDir = 0;
    var rafId = 0;
    var scrollStopTimer = 0;

    function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

    function render() {
      rafId = 0;
      // Lerp for smoothness
      currentY += (targetY - currentY) * 0.12;

      var y = currentY;
      var delta = targetY - lastY;
      var body = document.body;

      if (Math.abs(delta) > 1.5) {
        if (delta > 0 && lastDir !== 1) {
          body.classList.add('scroll-down');
          body.classList.remove('scroll-up');
          lastDir = 1;
        } else if (delta < 0 && lastDir !== -1) {
          body.classList.add('scroll-up');
          body.classList.remove('scroll-down');
          lastDir = -1;
        }
      }

      if (heroBg) {
        var shift = clamp(y * 0.1, -36, 36);
        heroBg.style.transform = 'translate3d(0,' + shift.toFixed(2) + 'px,0)';
      }

      if (servicesBg && servicesSection) {
        var rect = servicesSection.getBoundingClientRect();
        var viewH = window.innerHeight || 1;
        var progress = (viewH - rect.top) / (viewH + rect.height);
        progress = clamp(progress, 0, 1);
        var shiftY = (progress - 0.5) * 70;
        servicesBg.style.transform = 'translate3d(0,' + shiftY.toFixed(2) + 'px,0)';
      }

      lastY = targetY;

      // Keep animating until close to target (smooth catch-up)
      if (Math.abs(targetY - currentY) > 0.4) {
        rafId = window.requestAnimationFrame(render);
      } else {
        body.classList.remove('is-scrolling');
      }
    }

    function requestRender() {
      if (!rafId) rafId = window.requestAnimationFrame(render);
    }

    window.addEventListener('scroll', function () {
      targetY = window.scrollY || 0;
      document.body.classList.add('is-scrolling');
      window.clearTimeout(scrollStopTimer);
      scrollStopTimer = window.setTimeout(function () {
        document.body.classList.remove('is-scrolling');
      }, 140);
      requestRender();
    }, { passive: true });

    window.addEventListener('resize', requestRender);
    targetY = window.scrollY || 0;
    currentY = targetY;
    requestRender();
  }

  // --------------------------------------------------
  // ADMIN PAGE
  // --------------------------------------------------
  function isAdminPage() {
    return !!document.getElementById('adminPanelCard') || document.body.classList.contains('admin-page');
  }

  function setAdminFeedback(msg, type) {
    var el = document.getElementById('adminFeedback');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'form-feedback' + (type ? ' is-' + type : '');
  }

  function getAdminPeriod() {
    if (adminView === 'month') {
      var monthInput = document.getElementById('adminMonthInput');
      var value = (monthInput && monthInput.value) || todayISO().slice(0, 7);
      var parts = value.split('-');
      var year = Number(parts[0]);
      var month = Number(parts[1]);
      var first = new Date(year, month - 1, 1);
      var last = new Date(year, month, 0);
      return {
        view: 'month',
        start: toISODate(first),
        end: toISODate(last),
        label: MONTHS_LONG[month - 1] + ' de ' + year
      };
    }

    var dateInput = document.getElementById('adminDateInput');
    var dateIso = (dateInput && dateInput.value) || todayISO();
    return {
      view: 'day',
      start: dateIso,
      end: dateIso,
      label: formatDateShort(dateIso) + ' (' + formatDateLongWithWeekday(dateIso) + ')'
    };
  }

  function renderAdminList(items, view) {
    var listEl = document.getElementById('adminAppointmentsList');
    if (!listEl) return;

    if (items.length === 0) {
      listEl.innerHTML = '<div class="admin-empty">Nenhum agendamento para este período.</div>';
      return;
    }

    var groups = {};
    for (var i = 0; i < items.length; i++) {
      var a = items[i];
      if (!groups[a.date]) groups[a.date] = [];
      groups[a.date].push(a);
    }

    var dates = Object.keys(groups).sort();
    var html = '';
    for (var d = 0; d < dates.length; d++) {
      var dateIso = dates[d];
      html += '<div class="admin-day-group">';
      if (view === 'month') {
        html += '<p class="admin-day-title">' + escapeHtml(formatDateLongWithWeekday(dateIso)) + ' · ' + escapeHtml(formatDateShort(dateIso)) + '</p>';
      }
      var dayItems = groups[dateIso];
      for (var j = 0; j < dayItems.length; j++) {
        var it = dayItems[j];
        html += '<article class="admin-appt">';
        html += '  <div class="admin-appt-time">' + escapeHtml(it.time) + '</div>';
        html += '  <div>';
        html += '    <p class="admin-appt-name">' + escapeHtml(it.name) + '</p>';
        html += '    <p class="admin-appt-meta">' + escapeHtml(it.serviceName) + ' · ' + escapeHtml(it.phone || '') + '</p>';
        html += '  </div>';
        html += '  <div class="admin-appt-price">' + formatPrice(it.price) + '</div>';
        html += '</article>';
      }
      html += '</div>';
    }
    listEl.innerHTML = html;
  }

  function renderAdmin() {
    var totalEl = document.getElementById('adminTotalCount');
    var revenueEl = document.getElementById('adminRevenue');
    var listEl = document.getElementById('adminAppointmentsList');
    if (!totalEl || !listEl) return;

    var period = getAdminPeriod();
    setAdminFeedback('Carregando agendamentos...', '');

    adminFetchRange(period.start, period.end).then(function (items) {
      adminItems = items;
      adminPeriod = period;
      totalEl.textContent = String(items.length);

      var revenue = 0;
      for (var r = 0; r < items.length; r++) revenue += Number(items[r].price) || 0;
      if (revenueEl) revenueEl.textContent = formatPrice(revenue);

      renderAdminList(items, period.view);
      setAdminFeedback('', '');
    }).catch(function () {
      setAdminFeedback('Não foi possível carregar os agendamentos. Verifique a conexão ou faça login novamente.', 'error');
    });
  }

  function showAdminPanel(show) {
    var gate = document.getElementById('adminGateCard');
    var panel = document.getElementById('adminPanelCard');
    if (gate) gate.classList.toggle('admin-hidden', !!show);
    if (panel) panel.classList.toggle('admin-hidden', !show);
  }

  function initAdminPage() {
    if (!isAdminPage()) return;

    var emailInput = document.getElementById('adminEmailInput');
    var passwordInput = document.getElementById('adminPasswordInput');
    var authError = document.getElementById('adminAuthError');
    var loginBtn = document.getElementById('adminLoginBtn');
    var logoutBtn = document.getElementById('adminLogoutBtn');
    var dateInput = document.getElementById('adminDateInput');
    var monthInput = document.getElementById('adminMonthInput');
    var dayBtn = document.getElementById('adminViewDayBtn');
    var monthBtn = document.getElementById('adminViewMonthBtn');
    var refreshBtn = document.getElementById('adminRefreshBtn');
    var sendBtn = document.getElementById('adminSendSummaryBtn');
    var copyBtn = document.getElementById('adminCopySummaryBtn');

    if (dateInput && !dateInput.value) dateInput.value = todayISO();
    if (monthInput && !monthInput.value) monthInput.value = todayISO().slice(0, 7);

    function lock() {
      showAdminPanel(false);
      adminItems = [];
    }

    function unlock() {
      showAdminPanel(true);
      renderAdmin();
    }

    if (!hasSupabase()) {
      if (authError) authError.textContent = 'Não foi possível carregar o Supabase. Verifique a conexão.';
      showAdminPanel(false);
      return;
    }

    sb.auth.getSession().then(function (res) {
      var session = res && res.data ? res.data.session : null;
      if (session) unlock(); else lock();
    }, function () { lock(); });

    function doLogin() {
      var email = emailInput ? String(emailInput.value || '').trim() : '';
      var password = passwordInput ? String(passwordInput.value || '') : '';
      if (authError) authError.textContent = '';
      if (!email || !password) {
        if (authError) authError.textContent = 'Preencha e-mail e senha.';
        return;
      }
      if (loginBtn) loginBtn.disabled = true;
      sb.auth.signInWithPassword({ email: email, password: password }).then(function (res) {
        if (loginBtn) loginBtn.disabled = false;
        if (res.error) {
          if (authError) authError.textContent = 'Não foi possível entrar: ' + res.error.message;
          return;
        }
        if (passwordInput) passwordInput.value = '';
        unlock();
      }, function () {
        if (loginBtn) loginBtn.disabled = false;
        if (authError) authError.textContent = 'Erro de conexão. Tente novamente.';
      });
    }

    if (loginBtn) loginBtn.addEventListener('click', doLogin);
    if (passwordInput) {
      passwordInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); doLogin(); }
      });
    }

    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () {
        sb.auth.signOut().then(function () { lock(); });
      });
    }

    function setAdminView(view) {
      adminView = view;
      if (dayBtn) dayBtn.classList.toggle('is-active', view === 'day');
      if (monthBtn) monthBtn.classList.toggle('is-active', view === 'month');
      var dayField = document.getElementById('adminDayField');
      var monthField = document.getElementById('adminMonthField');
      if (dayField) dayField.classList.toggle('admin-hidden', view !== 'day');
      if (monthField) monthField.classList.toggle('admin-hidden', view !== 'month');
      renderAdmin();
    }

    if (dayBtn) dayBtn.addEventListener('click', function () { setAdminView('day'); });
    if (monthBtn) monthBtn.addEventListener('click', function () { setAdminView('month'); });

    if (dateInput) dateInput.addEventListener('change', renderAdmin);
    if (monthInput) monthInput.addEventListener('change', renderAdmin);
    if (refreshBtn) refreshBtn.addEventListener('click', renderAdmin);

    if (sendBtn) {
      sendBtn.addEventListener('click', function () {
        var period = adminPeriod || getAdminPeriod();
        window.open(buildSummaryWhatsAppLink(period.label, adminItems, period.view === 'month'), '_blank', 'noopener');
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var period = adminPeriod || getAdminPeriod();
        var text = buildSummaryText(period.label, adminItems, period.view === 'month');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            setAdminFeedback('Resumo copiado.', 'success');
          }, function () {
            setAdminFeedback('Não foi possível copiar automaticamente.', 'error');
          });
        } else {
          setAdminFeedback('Copiar não é suportado neste navegador.', 'error');
        }
      });
    }
  }

  function initClientSide() {
    refreshOccupiedSlots();

    var filter = document.getElementById('filterPhone');
    var storedPhone = getStoredPhone();
    if (filter && storedPhone) {
      filter.value = formatPhoneInput(storedPhone);
      fetchMyAppointments(storedPhone);
    } else {
      renderAppointments();
    }
  }

  function init() {
    setFooterYear();
    setDateBounds();
    renderServices();
    populateServiceSelect();
    renderTimeSlots();
    updateSummary();
    bindEvents();
    initScrollBackgroundAnimation();
    initAdminPage();
    if (!isAdminPage()) {
      initClientSide();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
