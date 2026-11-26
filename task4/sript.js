'use strict';

const STORAGE_KEY = 'cinema-demo-bookings-v1';
const ROWS = 4;
const SEATS_PER_ROW = 6;

const SESSIONS = [
  {
    id: 'day',
    label: 'Дневной сеанс',
    time: '14:00',
    price: 250,
    initialOccupied: ['r1s1', 'r1s6', 'r2s3', 'r3s5', 'r4s2', 'r4s6'],
  },
  {
    id: 'evening',
    label: 'Вечерний сеанс',
    time: '19:00',
    price: 350,
    initialOccupied: ['r1s3', 'r2s1', 'r2s6', 'r3s2', 'r4s4'],
  },
];

const ALL_SEATS = (() => {
  const out = [];
  for (let row = 1; row <= ROWS; row += 1) {
    for (let num = 1; num <= SEATS_PER_ROW; num += 1) {
      out.push({ id: `r${row}s${num}`, row, num });
    }
  }
  return out;
})();

const state = {
  sessionId: SESSIONS[0].id,
  filterRow: 'all',
  filterStatus: 'all',
  selectedSeats: new Set(),
  studentDiscount: false,
  bookings: [],
  message: null,
  storageWarning: '',
  submitting: false,
};

let lastMessageHtml = '';



function $(selector) {
  return document.querySelector(selector);
}

function getSession(id) {
  return SESSIONS.find((s) => s.id === id);
}

function parseSeat(id) {
  const m = /^r(\d+)s(\d+)$/.exec(String(id));
  if (!m) return null;
  return { row: Number(m[1]), num: Number(m[2]) };
}

function seatLabel(id) {
  const p = parseSeat(id);
  return p ? `Ряд ${p.row}, место ${p.num}` : String(id);
}

function compareSeats(a, b) {
  const pa = parseSeat(a);
  const pb = parseSeat(b);
  if (!pa) return 1;
  if (!pb) return -1;
  return pa.row - pb.row || pa.num - pb.num;
}

function formatMoney(value) {
  return new Intl.NumberFormat('ru-RU').format(value) + ' ₽';
}

function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function computeTotals(seatsCount, sessionPrice, discount) {
  const subtotal = seatsCount * sessionPrice;
  const total = discount ? Math.round(subtotal * 0.9) : subtotal;
  return { subtotal, total };
}



function occupiedSet(sessionId) {
  const session = getSession(sessionId);
  const set = new Set(session ? session.initialOccupied : []);
  for (const booking of state.bookings) {
    if (booking.sessionId === sessionId) {
      for (const id of booking.seats) set.add(id);
    }
  }
  return set;
}

function filteredSeats() {
  const occupied = occupiedSet(state.sessionId);
  return ALL_SEATS.filter((seat) => {
    if (state.filterRow !== 'all' && seat.row !== Number(state.filterRow)) return false;
    const isOccupied = occupied.has(seat.id);
    if (state.filterStatus === 'free' && isOccupied) return false;
    if (state.filterStatus === 'occupied' && !isOccupied) return false;
    return true;
  });
}

function setMessage(type, text) {
  state.message = text ? { type, text } : null;
}



function loadBookings() {
  let raw;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    state.storageWarning = 'Хранилище браузера недоступно — брони не сохранятся после перезагрузки.';
    return [];
  }
  if (!raw) return [];

  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !Array.isArray(data.bookings)) {
      throw new Error('bad shape');
    }

    return data.bookings
      .filter(isValidBookingShape)
      .map((b) => {
        const seats = b.seats.filter((s) => typeof s === 'string' && parseSeat(s));
        const session = getSession(b.sessionId);
        const subtotal = seats.length * session.price;
        const discount = Boolean(b.studentDiscount);
        const total = (typeof b.total === 'number' && Number.isFinite(b.total) && b.total >= 0)
          ? b.total
          : (discount ? Math.round(subtotal * 0.9) : subtotal);
        return {
          id: String(b.id),
          sessionId: b.sessionId,
          seats,
          subtotal,
          total,
          studentDiscount: discount,
          createdAt: typeof b.createdAt === 'string' ? b.createdAt : '',
        };
      })
      .filter((b) => b.seats.length > 0);
  } catch (e) {
    state.storageWarning = 'Сохранённые брони повреждены и не были загружены. Можно продолжить работу или сбросить демо.';
    return [];
  }
}

function isValidBookingShape(b) {
  return Boolean(
    b
    && typeof b === 'object'
    && typeof b.id === 'string'
    && b.id.length > 0
    && typeof b.sessionId === 'string'
    && getSession(b.sessionId)
    && Array.isArray(b.seats)
  );
}

function sanitizeBookings(list) {
  const occupiedBySession = new Map(
    SESSIONS.map((s) => [s.id, new Set(s.initialOccupied)])
  );
  const result = [];
  for (const booking of list) {
    const occ = occupiedBySession.get(booking.sessionId);
    if (!occ) continue;
    if (booking.seats.some((id) => occ.has(id))) continue;
    for (const id of booking.seats) occ.add(id);
    result.push(booking);
  }
  return result;
}

function saveBookings() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, bookings: state.bookings })
    );
    state.storageWarning = '';
  } catch (e) {
    state.storageWarning = 'Не удалось сохранить брони: хранилище браузера недоступно или переполнено. Брони останутся только до перезагрузки.';
  }
}

/* ================= действия ================= */

function toggleSeat(id) {
  if (occupiedSet(state.sessionId).has(id)) return;
  if (state.selectedSeats.has(id)) {
    state.selectedSeats.delete(id);
  } else {
    state.selectedSeats.add(id);
  }
  setMessage(null, null);
  render();
}

function clearSelection() {
  state.selectedSeats.clear();
  state.studentDiscount = false;
  setMessage(null, null);
  render();
}

function applyFiltersAndCleanSelection() {
  const visible = new Set(filteredSeats().map((s) => s.id));
  const removed = [];
  for (const id of [...state.selectedSeats]) {
    if (!visible.has(id)) {
      state.selectedSeats.delete(id);
      removed.push(id);
    }
  }
  if (removed.length > 0) {
    removed.sort(compareSeats);
    setMessage(
      'warning',
      `Фильтр скрыл выбранные места, выбор сброшен: ${removed.map(seatLabel).join('; ')}.`
    );
  }
}

function makeId() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-`
    + `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${stamp}-${rand}`;
}

function confirmBooking() {
  if (state.submitting) return;

  const session = getSession(state.sessionId);
  const seats = [...state.selectedSeats].sort(compareSeats);

  if (seats.length === 0) {
    setMessage('error', 'Выберите хотя бы одно свободное место, чтобы подтвердить бронь.');
    render();
    const btn = document.getElementById('confirmBtn');
    if (btn) btn.focus();
    return;
  }

  const occupied = occupiedSet(state.sessionId);
  const conflict = seats.find((id) => occupied.has(id));
  if (conflict) {
    state.selectedSeats.delete(conflict);
    setMessage('error', `Место «${seatLabel(conflict)}» уже занято. Обновите выбор.`);
    render();
    return;
  }

  state.submitting = true;
  try {
    const discount = state.studentDiscount;
    const { subtotal, total } = computeTotals(seats.length, session.price, discount);

    const booking = {
      id: makeId(),
      sessionId: session.id,
      seats,
      subtotal,
      total,
      studentDiscount: discount,
      createdAt: new Date().toISOString(),
    };
    state.bookings.push(booking);
    state.selectedSeats.clear();
    state.studentDiscount = false;
    saveBookings();

    const suffix = discount ? ' (со скидкой 10% по учебному билету)' : '';
    setMessage(
      'ok',
      `Бронь № ${booking.id} оформлена: ${seats.length} мест(а) на ${formatMoney(total)}${suffix}.`
    );
  } finally {
    state.submitting = false;
  }

  render();
  const heading = document.getElementById('bookings-title');
  if (heading) heading.focus();
}

function cancelBooking(id) {
  const index = state.bookings.findIndex((b) => b.id === id);
  if (index === -1) return;

  const [removed] = state.bookings.splice(index, 1);
  for (const seatId of removed.seats) state.selectedSeats.delete(seatId);
  saveBookings();

  setMessage('ok', `Бронь № ${removed.id} отменена. Места снова свободны.`);
  render();

  const heading = document.getElementById('bookings-title');
  if (heading) heading.focus();
}

function resetDemo() {
  let ok = true;
  try {
    ok = window.confirm('Сбросить учебное демо и удалить все брони?');
  } catch (e) {
    ok = false;
  }
  if (!ok) return;

  state.bookings = [];
  state.selectedSeats.clear();
  state.studentDiscount = false;
  state.storageWarning = '';
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    /* ignore */
  }
  setMessage('ok', 'Демо сброшено. Все брони удалены.');
  render();
}


function renderSessionTabs() {
  const container = $('#sessionTabs');
  container.innerHTML = SESSIONS.map((s) => `
    <label class="session-tab">
      <input type="radio" name="session" value="${s.id}" ${s.id === state.sessionId ? 'checked' : ''}>
      <span class="session-tab__body">
        <span class="session-tab__label">${escapeHtml(s.label)}</span>
        <span class="session-tab__time">${escapeHtml(s.time)}</span>
        <span class="session-tab__price">${formatMoney(s.price)} / место</span>
      </span>
    </label>
  `).join('');
}

function renderSeatMap() {
  const container = $('#seatMap');
  const session = getSession(state.sessionId);
  const occupied = occupiedSet(state.sessionId);
  const visibleIds = new Set(filteredSeats().map((s) => s.id));

  let html = '';
  for (let row = 1; row <= ROWS; row += 1) {
    html += `<div class="seat-row"><span class="seat-row__label" aria-hidden="true">Ряд ${row}</span>`;
    for (let num = 1; num <= SEATS_PER_ROW; num += 1) {
      const id = `r${row}s${num}`;
      if (!visibleIds.has(id)) {
        html += '<span class="seat seat--hidden" aria-hidden="true"></span>';
        continue;
      }
      const isOccupied = occupied.has(id);
      const isSelected = state.selectedSeats.has(id);
      const cls = isOccupied ? 'seat--occupied' : (isSelected ? 'seat--selected' : 'seat--free');
      const stateText = isOccupied ? 'занято' : (isSelected ? 'выбрано' : 'свободно');
      const symbol = isOccupied ? '✕' : (isSelected ? '✓' : '');
      const label = `Ряд ${row}, место ${num}, ${stateText}, ${formatMoney(session.price)}`;
      html += `
        <button type="button"
          class="seat ${cls}"
          data-seat="${id}"
          tabindex="-1"
          ${isOccupied ? 'disabled' : ''}
          aria-pressed="${isSelected ? 'true' : 'false'}"
          aria-label="${label}"
          title="${label}">
          <span class="seat__num">${num}</span>
          <span class="seat__state" aria-hidden="true">${symbol}</span>
        </button>`;
    }
    html += '</div>';
  }
  container.innerHTML = html;
}

function renderSeatList() {
  const container = $('#seatList');
  const empty = $('#seatListEmpty');
  const session = getSession(state.sessionId);
  const occupied = occupiedSet(state.sessionId);
  const visible = filteredSeats();

  if (visible.length === 0) {
    container.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  container.innerHTML = visible.map((seat) => {
    const isOccupied = occupied.has(seat.id);
    const isSelected = state.selectedSeats.has(seat.id);
    const stateText = isOccupied ? 'занято' : (isSelected ? 'выбрано' : 'свободно');
    return `
      <li class="seat-list__item ${isOccupied ? 'is-occupied' : ''} ${isSelected ? 'is-selected' : ''}">
        <button type="button"
          class="seat-list__btn"
          data-seat="${seat.id}"
          ${isOccupied ? 'disabled' : ''}
          aria-pressed="${isSelected ? 'true' : 'false'}">
          <span class="seat-list__name">Ряд ${seat.row}, место ${seat.num}</span>
          <span class="seat-list__meta">${stateText} • ${formatMoney(session.price)}</span>
        </button>
      </li>`;
  }).join('');
}

function renderCard() {
  const container = $('#cardBody');
  const session = getSession(state.sessionId);
  const seats = [...state.selectedSeats].sort(compareSeats);

  const sessionLine = `<p class="card__session">${escapeHtml(session.label)}, ${escapeHtml(session.time)}</p>`;
  const priceLine = `<p class="card__price">Цена за место: ${formatMoney(session.price)}</p>`;

  if (seats.length === 0) {
    container.innerHTML = `
      ${sessionLine}
      ${priceLine}
      <p class="card__empty">Места не выбраны. Нажмите на свободное место на схеме или в списке.</p>
      <p class="card__total">Итого: ${formatMoney(0)}</p>
      <div class="card__actions">
        <button type="button" class="btn btn--primary" id="confirmBtn">Подтвердить бронь</button>
      </div>
    `;
    return;
  }

  const discount = state.studentDiscount;
  const { subtotal, total } = computeTotals(seats.length, session.price, discount);
  const discountAmount = subtotal - total;

  const seatItems = seats.map((id) => {
    const p = parseSeat(id);
    return `<li>Ряд ${p.row}, место ${p.num}</li>`;
  }).join('');

  const totalHtml = discount
    ? `<p class="card__total">Итого: <s>${formatMoney(subtotal)}</s>${formatMoney(total)}</p>`
    : `<p class="card__total">Итого: ${formatMoney(total)}</p>`;

  const discountRow = discount
    ? `<div class="card__discount card__discount--applied">
         <span class="card__discount-status">✓ Учебный билет применён: −10% (−${formatMoney(discountAmount)})</span>
         <button type="button" class="btn btn--ghost card__discount-remove">Убрать</button>
       </div>`
    : `<div class="card__discount">
         <button type="button" class="card__discount-link">Есть учебный билет?</button>
       </div>`;

  container.innerHTML = `
    ${sessionLine}
    ${priceLine}
    <ul class="card__seats">${seatItems}</ul>
    <p class="card__count">Мест выбрано: ${seats.length}</p>
    ${totalHtml}
    ${discountRow}
    <div class="card__actions">
      <button type="button" class="btn btn--primary" id="confirmBtn">Подтвердить бронь</button>
      <button type="button" class="btn btn--ghost" id="clearSelectionBtn">Снять выбор</button>
    </div>
  `;
}

function renderBookings() {
  const container = $('#bookingsBody');

  if (state.bookings.length === 0) {
    container.innerHTML = '<p class="bookings__empty">Пока нет броней. Выберите места и подтвердите бронь.</p>';
    return;
  }

  const sorted = [...state.bookings].sort(
    (a, b) => String(b.createdAt).localeCompare(String(a.createdAt))
  );

  container.innerHTML = sorted.map((booking) => {
    const session = getSession(booking.sessionId);
    const seatsText = booking.seats
      .slice()
      .sort(compareSeats)
      .map((id) => {
        const p = parseSeat(id);
        return `Ряд ${p.row}, место ${p.num}`;
      })
      .join('; ');

    const subtotal = typeof booking.subtotal === 'number' ? booking.subtotal : booking.total;
    const hasDiscount = Boolean(booking.studentDiscount) && subtotal > booking.total;

    const sumHtml = hasDiscount
      ? `<p class="booking__sum">Сумма: <strong>${formatMoney(booking.total)}</strong>
           <span class="booking__discount">Учебный билет −10% (было ${formatMoney(subtotal)})</span>
         </p>`
      : `<p class="booking__sum">Сумма: <strong>${formatMoney(booking.total)}</strong></p>`;

    return `
      <article class="booking" aria-label="Бронь ${escapeHtml(booking.id)}">
        <header class="booking__head">
          <span class="booking__id">№ ${escapeHtml(booking.id)}</span>
          <span class="booking__date">${formatDate(booking.createdAt)}</span>
        </header>
        <p class="booking__session">${escapeHtml(session.label)}, ${escapeHtml(session.time)}</p>
        <p class="booking__seats">Места: ${seatsText}</p>
        ${sumHtml}
        <button type="button" class="btn btn--danger" data-cancel="${escapeHtml(booking.id)}">
          Отменить бронь
        </button>
      </article>
    `;
  }).join('');
}

function renderMessages() {
  const container = $('#liveMessages');
  let html = '';
  if (state.message) {
    html = `<p class="message message--${state.message.type}">${escapeHtml(state.message.text)}</p>`;
  }
  if (html !== lastMessageHtml) {
    container.innerHTML = html;
    lastMessageHtml = html;
  }
}

function renderStorageWarning() {
  const el = $('#storageWarning');
  if (!state.storageWarning) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = state.storageWarning;
}

function render() {
  const active = document.activeElement;
  let focusSeat = null;
  if (active && active.dataset && active.dataset.seat) {
    if (active.closest('#seatList')) {
      focusSeat = { id: active.dataset.seat, where: 'list' };
    }
  }

  renderSeatMap();
  renderSeatList();
  renderCard();
  renderBookings();
  renderMessages();
  renderStorageWarning();

  if (focusSeat && focusSeat.where === 'list') {
    const el = document.querySelector(
      `#seatList [data-seat="${CSS.escape(focusSeat.id)}"]`
    );
    if (el && !el.disabled) el.focus();
  }
}


function bindEvents() {
  $('#sessionTabs').addEventListener('change', (event) => {
    const value = event.target.value;
    if (!value || value === state.sessionId) return;
    state.sessionId = value;
    state.selectedSeats.clear();
    state.studentDiscount = false;
    setMessage(null, null);
    render();
  });

  $('#filterRow').addEventListener('change', (event) => {
    state.filterRow = event.target.value;
    applyFiltersAndCleanSelection();
    render();
  });

  $('#filterStatus').addEventListener('change', (event) => {
    state.filterStatus = event.target.value;
    applyFiltersAndCleanSelection();
    render();
  });

  $('#resetFilters').addEventListener('click', () => {
    state.filterRow = 'all';
    state.filterStatus = 'all';
    $('#filterRow').value = 'all';
    $('#filterStatus').value = 'all';
    applyFiltersAndCleanSelection();
    render();
  });

  $('#seatMap').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-seat]');
    if (!btn || btn.disabled) return;
    toggleSeat(btn.dataset.seat);
  });

  $('#seatList').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-seat]');
    if (!btn || btn.disabled) return;
    toggleSeat(btn.dataset.seat);
  });

  $('#cardBody').addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;

    if (btn.id === 'confirmBtn') {
      confirmBooking();
    } else if (btn.id === 'clearSelectionBtn') {
      clearSelection();
    } else if (btn.classList.contains('card__discount-link')) {
      const dlg = document.getElementById('studentDialog');
      if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
    } else if (btn.classList.contains('card__discount-remove')) {
      state.studentDiscount = false;
      render();
    }
  });

  $('#bookingsBody').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-cancel]');
    if (!btn) return;
    cancelBooking(btn.dataset.cancel);
  });

  $('#resetDemo').addEventListener('click', resetDemo);
}

function bindDialogEvents() {
  const dialog = document.getElementById('studentDialog');
  if (!dialog) return;

  const applyBtn = document.getElementById('applyDiscount');
  if (applyBtn) {
    applyBtn.addEventListener('click', () => {
      state.studentDiscount = true;
      dialog.close();
      render();
    });
  }

  const closeBtn = document.getElementById('closeDiscountDialog');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => dialog.close());
  }

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}



function init() {
  state.bookings = sanitizeBookings(loadBookings());
  renderSessionTabs();
  bindEvents();
  bindDialogEvents();
  render();
}

init();