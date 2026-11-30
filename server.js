// Локальний сервер на Node.js + Express для застосунку «Афіша культурних подій міста» (Практикум 14, Варіант 5)
const express = require('express');
const path = require('path');

const app = express();
const PORT = 3000;

// Локальний набір даних культурних подій (заміна зовнішнього Nager.Date API для автономної роботи)
const localEvents = [
  {
    id: 'event-1',
    date: '2026-12-06',
    localName: 'День Збройних Сил України: Святковий концерт',
    name: 'Armed Forces Day Concert',
    category: 'concert',
    categoryLabel: 'Концерт',
    time: '18:00',
    location: 'Національний палац мистецтв «Україна»',
    img: 'assets/img/concert.jpg',
    description: 'Урочиста симфонічна програма за участю академічного оркестру та солістів.'
  },
  {
    id: 'event-2',
    date: '2026-12-19',
    localName: 'Зимова казка у театрі опери та балету',
    name: 'Winter Fairy Tale Ballet',
    category: 'theatre',
    categoryLabel: 'Театр',
    time: '19:00',
    location: 'Національна опера України',
    img: 'assets/img/theatre.jpg',
    description: 'Святкова балетна вистава на дві дії для всієї родини.'
  },
  {
    id: 'event-3',
    date: '2026-12-25',
    localName: 'Різдво Христове: Міський ярмарок і вертеп',
    name: 'Christmas Day City Fair',
    category: 'exhibition',
    categoryLabel: 'Виставка / Свято',
    time: '12:00',
    location: 'Софійська площа',
    img: 'assets/img/art.jpg',
    description: 'Традиційний різдвяний вертеп, виставка народних ремесел та святкові колядки.'
  },
  {
    id: 'event-4',
    date: '2027-01-01',
    localName: 'Новий Рік: Великий новорічний гала-вечір',
    name: "New Year's Day Gala",
    category: 'concert',
    categoryLabel: 'Концерт',
    time: '20:00',
    location: 'Міжнародний центр культури і мистецтв',
    img: 'assets/img/concert.jpg',
    description: 'Святковий концерт класичної та сучасної оркестрової музики.'
  },
  {
    id: 'event-5',
    date: '2027-01-14',
    localName: 'Виставка сучасного українського живопису',
    name: 'Modern Ukrainian Painting Exhibition',
    category: 'exhibition',
    categoryLabel: 'Виставка / Свято',
    time: '11:00',
    location: 'Мистецький арсенал',
    img: 'assets/img/art.jpg',
    description: 'Експозиція робіт сучасних українських митців та інсталяцій.'
  },
  {
    id: 'event-6',
    date: '2027-01-22',
    localName: 'День Соборності України: Театралізований перформанс',
    name: 'Unity Day Theatrical Performance',
    category: 'theatre',
    categoryLabel: 'Театр',
    time: '18:30',
    location: 'Театр імені Івана Франка',
    img: 'assets/img/theatre.jpg',
    description: 'Історико-драматична постановка до Дня Соборності України.'
  },
  {
    id: 'event-7',
    date: '2027-02-14',
    localName: 'Вечір джазу при свічках',
    name: 'Candlelight Jazz Evening',
    category: 'concert',
    categoryLabel: 'Концерт',
    time: '19:30',
    location: 'Будинок архітектора',
    img: 'assets/img/concert.jpg',
    description: 'Камерний джазовий концерт відомих світових та українських композицій.'
  }
];

app.use(express.static(path.join(__dirname)));

app.get('/api/events', (req, res) => {
  res.status(200).json(localEvents);
});

app.get('/api/events/:id', (req, res) => {
  const requestedId = req.params.id;
  const foundEvent = localEvents.find(item => String(item.id) === requestedId);

  if (!foundEvent) {
    return res.status(404).json({
      error: 'Дані про події не знайдено',
      requestedId: requestedId
    });
  }

  return res.status(200).json(foundEvent);
});

app.listen(PORT, () => {
  console.log(`Сервер запущено: http://localhost:${PORT}`);
  console.log(`API списку подій: http://localhost:${PORT}/api/events`);
  console.log(`API деталей події: http://localhost:${PORT}/api/events/event-1`);
});