// public/game.js
const socket = io();

let myCards = [];
let isMyTurn = false;
let table = [];
let trump = null;

// Лобби - кнопка "Присоединиться"
document.getElementById('joinBtn').addEventListener('click', () => {
    const roomId = document.getElementById('roomInput').value.trim();
    if (roomId) {
        socket.emit('joinRoom', roomId);
    }
});

// Сервер ждёт второго игрока
socket.on('waiting', () => {
    document.getElementById('status').textContent = 'Ожидание второго игрока...';
});

// Комната заполнена
socket.on('roomFull', () => {
    document.getElementById('status').textContent = 'Комната заполнена!';
});

// Игра началась - скрываем лобби, показываем игру
socket.on('gameStarted', () => {
    document.getElementById('lobby').style.display = 'none';
    document.getElementById('game').style.display = 'flex';
});

// Получаем состояние игры от сервера
socket.on('gameState', (state) => {
    myCards = state.yourCards;
    isMyTurn = state.isYourTurn;
    table = state.table;
    trump = state.trump;

    renderOpponentCards(state.opponentCardsCount);
    renderPlayerCards();
    renderTable();
    renderTrump();
    renderDeckInfo(state.deckCount);
    updateControls(state);
});

// Рисуем карты противника (рубашкой вверх)
function renderOpponentCards(count) {
    const container = document.getElementById('opponentCards');
    container.innerHTML = '';
    for (let i = 0; i < count; i++) {
        const card = document.createElement('div');
        card.className = 'card card-back';
        container.appendChild(card);
    }
}

// Рисуем наши карты
function renderPlayerCards() {
    const container = document.getElementById('playerCards');
    container.innerHTML = '';
    myCards.forEach((card, index) => {
        const cardEl = document.createElement('div');
        cardEl.className = `card ${card.suit === '♥' || card.suit === '♦' ? 'red' : 'black'}`;
        cardEl.innerHTML = `
            <div>${card.rank}</div>
            <div style="text-align: right;">${card.suit}</div>
        `;
        cardEl.addEventListener('click', () => handleCardClick(index));
        container.appendChild(cardEl);
    });
}

// Рисуем карты на столе
function renderTable() {
    const container = document.getElementById('table');
    container.innerHTML = '';
    table.forEach((pair, index) => {
        const pairEl = document.createElement('div');
        pairEl.className = 'table-pair';
        
        const attackCard = createCardElement(pair.attack);
        pairEl.appendChild(attackCard);
        
        if (pair.defend) {
            const defendCard = createCardElement(pair.defend);
            pairEl.appendChild(defendCard);
        }
        
        container.appendChild(pairEl);
    });
}

// Создаём элемент карты
function createCardElement(card) {
    const cardEl = document.createElement('div');
    cardEl.className = `card ${card.suit === '♥' || card.suit === '♦' ? 'red' : 'black'}`;
    cardEl.innerHTML = `
        <div>${card.rank}</div>
        <div style="text-align: right;">${card.suit}</div>
    `;
    return cardEl;
}

// Рисуем козырную карту
function renderTrump() {
    const container = document.getElementById('trumpCard');
    if (trump) {
        container.innerHTML = '';
        const trumpCard = createCardElement(trump);
        trumpCard.style.cursor = 'default';
        container.appendChild(trumpCard);
    }
}

// Показываем сколько карт в колоде
function renderDeckInfo(count) {
    document.getElementById('deckInfo').textContent = `Карт в колоде: ${count}`;
}

// Показываем/скрываем кнопки "Забрать" и "Бито"
function updateControls(state) {
    const takeBtn = document.getElementById('takeBtn');
    const passBtn = document.getElementById('passBtn');
    
    // Кнопка "Забрать" показывается когда мы защищаемся и есть неотбитая карта
    if (!isMyTurn && table.length > 0 && table.some(p => p.defend === null)) {
        takeBtn.style.display = 'block';
    } else {
        takeBtn.style.display = 'none';
    }
    
    // Кнопка "Бито" показывается когда мы атакуем и все карты отбиты
    if (isMyTurn && table.length > 0 && table.every(p => p.defend !== null)) {
        passBtn.style.display = 'block';
    } else {
        passBtn.style.display = 'none';
    }
}

// Обработка клика по нашей карте
function handleCardClick(index) {
    if (!isMyTurn) return;
    
    // Если стол пустой - атакуем
    if (table.length === 0) {
        socket.emit('attack', index);
    } 
    // Если есть неотбитая карта - пытаемся отбить
    else if (table.some(p => p.defend === null)) {
        const undefendedIndex = table.findIndex(p => p.defend === null);
        socket.emit('defend', undefendedIndex, index);
    } 
    // Все отбито - можно подкидывать
    else {
        socket.emit('attack', index);
    }
}

// Кнопка "Забрать"
document.getElementById('takeBtn').addEventListener('click', () => {
    socket.emit('take');
});

// Кнопка "Бито"
document.getElementById('passBtn').addEventListener('click', () => {
    socket.emit('pass');
});