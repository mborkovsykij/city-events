console.log('js/app.js підключено (SPA + локальний Node.js API + XSS захист)');

const API_URL = '/api/events';

const LS_SAVED_KEY = 'savedEvents_v5';
const LS_MIGRATED_FLAG = 'savedEvents_migrated';
const DB_NAME = 'EventsPosterDB';
const DB_VERSION = 1;
const STORE_NAME = 'savedEvents';
const HORIZON_DAYS = 90;

let events = [];
let isDataLoaded = false;
let savedEventsCache = [];
let selectedCategory = 'all';
let animationsPaused = false;

const appContainer = document.querySelector('#app');

const ukrainianMonths = [
  'січ', 'лют', 'бер', 'квіт', 'трав', 'черв',
  'лип', 'серп', 'вер', 'жовт', 'лист', 'груд'
];

const categoryMeta = {
  concert: { label: 'Концерт', img: 'assets/img/concert.jpg' },
  theatre: { label: 'Театр', img: 'assets/img/theatre.jpg' },
  exhibition: { label: 'Виставка / Свято', img: 'assets/img/art.jpg' }
};

// =========================================================================
// ЗАХИСТ ВІД XSS (Практикум 15): екранування HTML-символів та перевірка URL
// =========================================================================

// Екранування небезпечних символів перед підстановкою даних користувача чи API у розмітку
function escapeHtml(str) {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };
  return String(str ?? '').replace(/[&<>"']/g, (ch) => map[ch]);
}

// Перевірка безпечності шляху зображення (блокування схем javascript: або data:text/html)
function sanitizeImageUrl(url) {
  const value = String(url ?? '').trim();
  if (value.startsWith('assets/') || value.startsWith('./assets/') || value.startsWith('https://')) {
    return value;
  }
  return 'assets/img/art.jpg';
}

// =========================================================================
// Робота з localStorage та IndexedDB (Практикум 11)
// =========================================================================

function saveToLocalStorage(items) {
  localStorage.setItem(LS_SAVED_KEY, JSON.stringify(items));
}

function loadFromLocalStorage() {
  try {
    const raw = localStorage.getItem(LS_SAVED_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    console.error('Пошкоджені дані в localStorage:', error);
    return [];
  }
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('Ваш браузер не підтримує IndexedDB.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Не вдалося відкрити IndexedDB'));
  });
}

async function saveEventToDB(eventRecord) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(eventRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getAllSavedEvents() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function deleteSavedEventFromDB(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function migrateFromLocalStorageIfNeeded() {
  const alreadyMigrated = localStorage.getItem(LS_MIGRATED_FLAG) === 'true';
  if (alreadyMigrated) return;

  const existingInDB = await getAllSavedEvents();
  const lsItems = loadFromLocalStorage();

  if (existingInDB.length === 0 && lsItems.length > 0) {
    for (const item of lsItems) {
      await saveEventToDB(item);
    }
  }

  localStorage.setItem(LS_MIGRATED_FLAG, 'true');
}

async function syncSavedCache() {
  try {
    savedEventsCache = await getAllSavedEvents();
  } catch (error) {
    console.error('Помилка читання IndexedDB:', error);
    savedEventsCache = [];
  }
}

async function toggleFavoriteEvent(eventItem) {
  const exists = savedEventsCache.some(saved => saved.id === eventItem.id);
  if (exists) {
    await deleteSavedEventFromDB(eventItem.id);
  } else {
    // Зберігаємо лише публічні поля домену без персональних чи чутливих даних
    const record = {
      id: eventItem.id,
      date: eventItem.rawDate,
      name: eventItem.title,
      location: eventItem.location
    };
    await saveEventToDB(record);
  }
  await syncSavedCache();
  saveToLocalStorage(savedEventsCache);
}

// =========================================================================
// Розрахунок прогрес-індикатора та безпечний рендер карток (textContent)
// =========================================================================

function calculateEventCountdown(rawDate) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const targetDate = new Date(rawDate);
  targetDate.setHours(0, 0, 0, 0);

  const diffDays = Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { label: `Минула (${Math.abs(diffDays)} дн. тому)`, percent: 100, modifier: 'past', isSoon: false };
  }
  if (diffDays === 0) {
    return { label: 'Відбувається сьогодні!', percent: 100, modifier: 'today', isSoon: true };
  }

  const clampedDays = Math.min(diffDays, HORIZON_DAYS);
  const progressPercent = Math.max(10, Math.round(((HORIZON_DAYS - clampedDays) / HORIZON_DAYS) * 100));
  const isSoon = diffDays <= 30;

  return {
    label: `До події: ${diffDays} дн.`,
    percent: progressPercent,
    modifier: isSoon ? 'soon' : 'upcoming',
    isSoon: isSoon
  };
}

// Безпечний рендеринг через document.createElement та textContent (захист від XSS)
function renderEventsGrid(container, items, onAfterFavoriteChange) {
  container.innerHTML = '';

  if (items.length === 0) {
    const emptyNote = document.createElement('p');
    emptyNote.textContent = 'У цій категорії або розділі подій поки немає.';
    container.append(emptyNote);
    return;
  }

  items.forEach((item, index) => {
    const isSaved = savedEventsCache.some(saved => saved.id === item.id);
    const countdown = calculateEventCountdown(item.rawDate);

    const card = document.createElement('article');
    card.classList.add('event-card', `event-card--${item.category}`, 'event-card--animated');
    card.dataset.category = item.category;
    card.style.animationDelay = `${Math.min(index * 60, 480)}ms`;

    const topDiv = document.createElement('div');
    topDiv.classList.add('event-card__top');

    const badge = document.createElement('span');
    badge.classList.add('badge', `badge--${item.category}`);
    badge.textContent = item.categoryLabel;

    const dateBox = document.createElement('div');
    dateBox.classList.add('event-date');

    const daySpan = document.createElement('span');
    daySpan.classList.add('event-date__day');
    daySpan.textContent = item.day;

    const monthSpan = document.createElement('span');
    monthSpan.classList.add('event-date__month');
    monthSpan.textContent = item.month;

    dateBox.append(daySpan, monthSpan);
    topDiv.append(badge, dateBox);

    const header = document.createElement('header');
    header.classList.add('event-card__header');

    const title = document.createElement('h3');
    title.textContent = item.title;

    const timePara = document.createElement('p');
    const timeElem = document.createElement('time');
    timeElem.textContent = item.time || '10:00';
    timePara.append(timeElem);

    header.append(title, timePara);

    const figure = document.createElement('figure');
    figure.classList.add('event-card__figure');

    const img = document.createElement('img');
    img.src = sanitizeImageUrl(item.img);
    img.alt = item.title;
    img.classList.add('event-card__img');

    const figcaption = document.createElement('figcaption');
    figcaption.textContent = item.location || 'Міські локації';

    figure.append(img, figcaption);

    const descPara = document.createElement('p');
    descPara.textContent = item.description || 'Загальноміська культурна подія.';

    const progressWrap = document.createElement('div');
    progressWrap.classList.add('days-progress');

    const progressHeader = document.createElement('div');
    progressHeader.classList.add('days-progress__header');

    const labelSpan = document.createElement('span');
    labelSpan.textContent = countdown.label;
    if (countdown.isSoon) labelSpan.classList.add('days-progress__badge--soon');

    const percentSpan = document.createElement('span');
    percentSpan.textContent = `${countdown.percent}%`;

    progressHeader.append(labelSpan, percentSpan);

    const trackDiv = document.createElement('div');
    trackDiv.classList.add('days-progress__track');

    const fillDiv = document.createElement('div');
    fillDiv.classList.add('days-progress__fill', `days-progress__fill--${countdown.modifier}`);
    trackDiv.append(fillDiv);

    progressWrap.append(progressHeader, trackDiv);
    requestAnimationFrame(() => {
      fillDiv.style.width = `${countdown.percent}%`;
    });

    const actionsDiv = document.createElement('div');
    actionsDiv.classList.add('event-card__actions');

    const detailLink = document.createElement('a');
    detailLink.href = `#/events/${encodeURIComponent(item.id)}`;
    detailLink.setAttribute('data-link', '');
    detailLink.classList.add('event-card__link');
    detailLink.style.paddingTop = '0';
    detailLink.textContent = 'Детальніше';

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.classList.add('btn-favorite');
    if (isSaved) {
      favBtn.classList.add('is-saved');
      favBtn.textContent = '★ В обраному';
    } else {
      favBtn.textContent = '☆ В обране';
    }
    favBtn.addEventListener('click', async () => {
      await toggleFavoriteEvent(item);
      if (onAfterFavoriteChange) onAfterFavoriteChange();
    });

    actionsDiv.append(detailLink, favBtn);
    card.append(topDiv, header, figure, descPara, progressWrap, actionsDiv);
    container.append(card);
  });
}

// =========================================================================
// Завантаження даних з локального сервера /api/events
// =========================================================================

async function ensureEventsLoaded(forceReload = false) {
  if (isDataLoaded && !forceReload && events.length > 0) {
    return { ok: true };
  }

  try {
    const response = await fetch(API_URL, { cache: 'no-store' });
    if (!response.ok) {
      if (response.status === 404) throw new Error('Дані про події не знайдено');
      throw new Error(`Сервер відповів зі статусом ${response.status}`);
    }

    const data = await response.json();
    const customEvents = events.filter(e => e.id.startsWith('custom-'));

    const apiEvents = data.map((item, index) => {
      const parsedDate = new Date(item.date);
      const cat = categoryMeta[item.category] ? item.category : 'exhibition';
      return {
        id: item.id || `event-${index + 1}`,
        rawDate: item.date,
        title: item.localName || item.title,
        category: cat,
        categoryLabel: item.categoryLabel || categoryMeta[cat]?.label || 'Міське свято',
        day: String(parsedDate.getDate()).padStart(2, '0'),
        month: ukrainianMonths[parsedDate.getMonth()],
        time: item.time || '10:00',
        location: item.location || 'Центральні міські локації',
        img: sanitizeImageUrl(item.img || categoryMeta[cat]?.img),
        description: item.description || `Загальноміська подія: ${item.name} (${item.localName}).`
      };
    });

    events = [...apiEvents, ...customEvents];
    isDataLoaded = true;
    return { ok: true };
  } catch (error) {
    console.error('Помилка завантаження з локального API:', error);
    const msg = !navigator.onLine
      ? 'Не вдалося отримати дані. Перевірте з’єднання або запуск сервера Node.js.'
      : (error.message || 'Дані про події не знайдено');
    return { ok: false, error: msg };
  }
}

// =========================================================================
// SPA-МАРШРУТИЗАЦІЯ (Hash-based routing із екрануванням динамічних даних)
// =========================================================================

const routes = [
  { path: '/', view: renderHomeView },
  { path: '/events/:id', view: renderEventDetailView },
  { path: '/saved', view: renderSavedView }
];

function matchRoute(path) {
  const pathParts = path.split('/').filter(Boolean);

  for (const route of routes) {
    const routeParts = route.path.split('/').filter(Boolean);
    if (routeParts.length !== pathParts.length) continue;

    const params = {};
    const isMatch = routeParts.every((part, i) => {
      if (part.startsWith(':')) {
        params[part.slice(1)] = decodeURIComponent(pathParts[i]);
        return true;
      }
      return part === pathParts[i];
    });

    if (isMatch) {
      return { view: route.view, params };
    }
  }

  return null;
}

function updateActiveNavLink(currentPath) {
  document.querySelectorAll('.nav-link').forEach(link => {
    const targetRoute = link.getAttribute('data-route');
    if (targetRoute === currentPath) {
      link.classList.add('active-route');
    } else {
      link.classList.remove('active-route');
    }
  });
}

async function renderHomeView() {
  appContainer.innerHTML = `
    <section id="filters" class="section-filters">
      <h2>Фільтр подій за категорією</h2>
      <div id="category-filters" class="filter-buttons">
        <button type="button" class="btn-filter ${selectedCategory === 'all' ? 'active' : ''}" data-filter="all">Усі події</button>
        <button type="button" class="btn-filter ${selectedCategory === 'concert' ? 'active' : ''}" data-filter="concert">Концерти</button>
        <button type="button" class="btn-filter ${selectedCategory === 'theatre' ? 'active' : ''}" data-filter="theatre">Театр</button>
        <button type="button" class="btn-filter ${selectedCategory === 'exhibition' ? 'active' : ''}" data-filter="exhibition">Виставки / Свята</button>
      </div>
    </section>

    <section id="add-event-section" class="section-add-event">
      <h2>Додати нову подію в афішу</h2>
      <form id="add-event-form" class="filter-form" novalidate>
        <div class="form-group">
          <label for="event-title">Назва заходу (мін. 3 символи):</label>
          <input type="text" id="event-title" name="title" required pattern=".{3,}" placeholder="Наприклад: Вечір джазу">
          <span class="error-message" id="title-error" aria-live="polite"></span>
        </div>
        <div class="form-group">
          <label for="event-category">Категорія заходу:</label>
          <select id="event-category" name="category" required>
            <option value="" disabled selected>Оберіть категорію</option>
            <option value="concert">Концерт</option>
            <option value="theatre">Театр</option>
            <option value="exhibition">Виставка / Свято</option>
          </select>
        </div>
        <div class="form-group">
          <label for="event-date">Дата проведення:</label>
          <input type="date" id="event-date" name="date" required>
        </div>
        <button type="submit" class="btn-submit">Додати в афішу</button>
      </form>
    </section>

    <section id="events" class="section-events">
      <div class="events-header-bar">
        <h2>Найближчі події</h2>
        <div class="events-controls">
          <button type="button" id="btn-toggle-anim" class="btn-anim-control">
            ${animationsPaused ? 'Відновити анімацію' : 'Пауза анімації'}
          </button>
          <button type="button" id="btn-reload" class="btn-reload">Оновити афішу з сервера</button>
        </div>
      </div>
      <p id="events-count" class="events-summary">Кількість подій: 0</p>
      <div id="status-message" class="status-message" role="status" aria-live="polite"></div>
      <div id="events-list" class="events-grid ${animationsPaused ? 'animations-paused' : ''}"></div>
    </section>
  `;

  const gridEl = document.querySelector('#events-list');
  const countEl = document.querySelector('#events-count');
  const statusEl = document.querySelector('#status-message');
  const reloadBtn = document.querySelector('#btn-reload');
  const toggleAnimBtn = document.querySelector('#btn-toggle-anim');

  function refreshHomeGrid() {
    const filtered = selectedCategory === 'all'
      ? events
      : events.filter(item => item.category === selectedCategory);
    countEl.textContent = `Кількість подій: ${filtered.length}`;
    renderEventsGrid(gridEl, filtered, refreshHomeGrid);
  }

  if (!isDataLoaded) {
    statusEl.textContent = 'Завантаження подій із локального сервера...';
    statusEl.className = 'status-message loading';
    reloadBtn.disabled = true;

    const result = await ensureEventsLoaded(false);
    reloadBtn.disabled = false;

    if (!result.ok) {
      statusEl.textContent = result.error;
      statusEl.className = 'status-message error';
    } else {
      statusEl.className = 'status-message';
      statusEl.textContent = '';
    }
  }

  refreshHomeGrid();

  document.querySelector('#category-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-filter');
    if (!btn) return;
    document.querySelectorAll('.btn-filter').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedCategory = btn.dataset.filter;
    refreshHomeGrid();
  });

  reloadBtn.addEventListener('click', async () => {
    statusEl.textContent = 'Завантаження подій із локального сервера...';
    statusEl.className = 'status-message loading';
    reloadBtn.disabled = true;
    events = events.filter(e => e.id.startsWith('custom-'));
    refreshHomeGrid();

    const result = await ensureEventsLoaded(true);
    reloadBtn.disabled = false;

    if (!result.ok) {
      statusEl.textContent = result.error;
      statusEl.className = 'status-message error';
    } else {
      statusEl.className = 'status-message';
      statusEl.textContent = '';
    }
    refreshHomeGrid();
  });

  toggleAnimBtn.addEventListener('click', () => {
    animationsPaused = !animationsPaused;
    gridEl.classList.toggle('animations-paused', animationsPaused);
    toggleAnimBtn.textContent = animationsPaused ? 'Відновити анімацію' : 'Пауза анімації';
  });

  const formEl = document.querySelector('#add-event-form');
  const titleEl = document.querySelector('#event-title');
  const titleErrEl = document.querySelector('#title-error');

  titleEl.addEventListener('input', () => {
    const val = titleEl.value.trim();
    if (val.length > 0 && val.length < 3) {
      titleEl.setCustomValidity('Назва заходу занадто коротка (мінімум 3 символи)');
      titleErrEl.textContent = 'Назва заходу занадто коротка (мінімум 3 символи)';
    } else {
      titleEl.setCustomValidity('');
      titleErrEl.textContent = '';
    }
  });

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!formEl.checkValidity()) {
      if (titleEl.value.trim().length < 3) {
        titleEl.setCustomValidity('Будь ласка, вкажіть назву заходу (від 3 символів)');
        titleErrEl.textContent = 'Будь ласка, вкажіть назву заходу (від 3 символів)';
      }
      formEl.reportValidity();
      return;
    }

    const title = titleEl.value.trim();
    const category = document.querySelector('#event-category').value;
    const rawDate = document.querySelector('#event-date').value;
    const parsedDate = new Date(rawDate);

    events.push({
      id: `custom-${Date.now()}`,
      rawDate: rawDate,
      title: title,
      category: category,
      categoryLabel: categoryMeta[category].label,
      day: String(parsedDate.getDate()).padStart(2, '0'),
      month: ukrainianMonths[parsedDate.getMonth()],
      time: '19:00',
      location: 'Центральна зала',
      img: categoryMeta[category].img,
      description: 'Нова подія, додана користувачем через форму афіші.'
    });

    selectedCategory = 'all';
    document.querySelectorAll('.btn-filter').forEach(b => b.classList.remove('active'));
    document.querySelector('[data-filter="all"]')?.classList.add('active');

    formEl.reset();
    titleErrEl.textContent = '';
    refreshHomeGrid();
  });
}

// View 2 (ВИПРАВЛЕНО XSS): усі динамічні дані екрануються через escapeHtml() перед вставкою в innerHTML
async function renderEventDetailView(params) {
  if (!isDataLoaded) {
    appContainer.innerHTML = '<p class="events-summary">Завантаження інформації про подію...</p>';
    await ensureEventsLoaded(false);
  }

  let eventItem = events.find(item => item.id === params.id);

  if (!eventItem) {
    const savedFallback = savedEventsCache.find(s => s.id === params.id);
    if (savedFallback) {
      const parsedDate = new Date(savedFallback.date);
      eventItem = {
        id: savedFallback.id,
        rawDate: savedFallback.date,
        title: savedFallback.name,
        category: 'exhibition',
        categoryLabel: 'Збережена подія',
        day: String(parsedDate.getDate()).padStart(2, '0'),
        month: ukrainianMonths[parsedDate.getMonth()],
        time: '10:00',
        location: savedFallback.location,
        img: 'assets/img/art.jpg',
        description: 'Подію завантажено з локального сховища IndexedDB.'
      };
    }
  }

  if (!eventItem) {
    renderNotFoundView();
    return;
  }

  const countdown = calculateEventCountdown(eventItem.rawDate);
  const isSaved = savedEventsCache.some(s => s.id === eventItem.id);

  // Застосовуємо escapeHtml() до кожного поля, що надійшло від користувача або з API
  const safeTitle = escapeHtml(eventItem.title);
  const safeCategory = escapeHtml(eventItem.category);
  const safeCategoryLabel = escapeHtml(eventItem.categoryLabel);
  const safeDate = escapeHtml(eventItem.rawDate);
  const safeTime = escapeHtml(eventItem.time);
  const safeLocation = escapeHtml(eventItem.location);
  const safeId = escapeHtml(eventItem.id);
  const safeDescription = escapeHtml(eventItem.description);
  const safeImg = escapeHtml(sanitizeImageUrl(eventItem.img));

  appContainer.innerHTML = `
    <article class="event-detail-card event-card--animated">
      <div class="event-detail-card__top">
        <span class="badge badge--${safeCategory}">${safeCategoryLabel}</span>
        <span class="days-progress__badge--soon">${escapeHtml(countdown.label)}</span>
      </div>

      <h2 class="event-detail-card__title">${safeTitle}</h2>
      <img src="${safeImg}" alt="${safeTitle}" class="event-detail-card__img">

      <div class="event-detail-card__meta">
        <div><strong>Дата проведення:</strong> ${safeDate}</div>
        <div><strong>Час початку:</strong> ${safeTime}</div>
        <div><strong>Місце проведення:</strong> ${safeLocation}</div>
        <div><strong>Ідентифікатор маршруту:</strong> ${safeId}</div>
      </div>

      <p>${safeDescription}</p>

      <div class="event-detail-card__actions">
        <a href="#/" data-link class="btn-back-link">&larr; Назад до списку подій</a>
        <button type="button" id="detail-fav-btn" class="btn-favorite ${isSaved ? 'is-saved' : ''}">
          ${isSaved ? '★ В обраному (IndexedDB)' : '☆ Додати в обране'}
        </button>
      </div>
    </article>
  `;

  document.querySelector('#detail-fav-btn').addEventListener('click', async () => {
    await toggleFavoriteEvent(eventItem);
    renderEventDetailView(params);
  });
}

async function renderSavedView() {
  await syncSavedCache();

  appContainer.innerHTML = `
    <section class="section-events">
      <div class="events-header-bar">
        <h2>Обрані події (сховище IndexedDB: savedEvents)</h2>
        <a href="#/" data-link class="btn-back-link">&larr; До всіх подій</a>
      </div>
      <p class="events-summary">Збережено у локальній базі даних: ${savedEventsCache.length}</p>
      <div id="saved-grid" class="events-grid"></div>
    </section>
  `;

  const savedGrid = document.querySelector('#saved-grid');

  const mappedSavedItems = savedEventsCache.map(saved => {
    const existingFull = events.find(e => e.id === saved.id);
    if (existingFull) return existingFull;

    const parsedDate = new Date(saved.date);
    return {
      id: saved.id,
      rawDate: saved.date,
      title: saved.name,
      category: 'exhibition',
      categoryLabel: 'Обрана подія',
      day: String(parsedDate.getDate()).padStart(2, '0'),
      month: ukrainianMonths[parsedDate.getMonth()],
      time: '10:00',
      location: saved.location,
      img: 'assets/img/art.jpg',
      description: 'Збережено у локальному сховищі браузера IndexedDB.'
    };
  });

  renderEventsGrid(savedGrid, mappedSavedItems, () => renderSavedView());
}

function renderNotFoundView() {
  const safeHash = escapeHtml(location.hash);
  appContainer.innerHTML = `
    <section class="not-found-box">
      <h2>404 — Сторінку не знайдено</h2>
      <p>Запитаний маршрут <strong>${safeHash}</strong> не існує в застосунку.</p>
      <a href="#/" data-link class="btn-back-link">Повернутися на головну сторінку</a>
    </section>
  `;
}

async function router() {
  const path = location.hash.slice(1) || '/';
  updateActiveNavLink(path);

  const matched = matchRoute(path);
  if (matched) {
    await matched.view(matched.params);
  } else {
    renderNotFoundView();
  }
}

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-link]');
  if (!link) return;

  event.preventDefault();
  const targetHref = link.getAttribute('href');
  if (location.hash !== targetHref) {
    location.hash = targetHref;
  } else {
    router();
  }
});

window.addEventListener('hashchange', router);

async function initSPA() {
  try {
    await migrateFromLocalStorageIfNeeded();
    await syncSavedCache();
  } catch (error) {
    console.error('Помилка ініціалізації сховища:', error);
  }
  await router();
}

initSPA();