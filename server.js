// server.js
const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIO(server);

app.use(express.static('public'));

// Игровые комнаты
const rooms = {};

// Колода карт
const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const RANK_VALUES = {
    '6': 6, '7': 7, '8': 8, '9': 9, '10': 10,
    'J': 11, 'Q': 12, 'K': 13, 'A': 14
};

class Deck {
    constructor() {
        this.cards = [];
        this.trump = null;
    }

    create() {
        this.cards = [];
        for (let suit of SUITS) {
            for (let rank of RANKS) {
                this.cards.push({ suit, rank });
            }
        }
        this.shuffle();
        this.trump = this.cards[this.cards.length - 1];
    }

    shuffle() {
        for (let i = this.cards.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
        }
    }

    deal(numCards = 6) {
        return this.cards.splice(0, numCards);
    }

    draw() {
        if (this.cards.length > 0) {
            return this.cards.shift();
        }
        return null;
    }
}

class GameRoom {
    constructor(roomId) {
        this.roomId = roomId;
        this.players = [];
        this.deck = new Deck();
        this.table = [];
        this.currentPlayer = 0;
        this.attacker = 0;
        this.defender = 1;
        this.gameStarted = false;
    }

    addPlayer(socket) {
        if (this.players.length < 2) {
            this.players.push({
                socket: socket,
                cards: [],
                id: this.players.length
            });
            return true;
        }
        return false;
    }

    startGame() {
        this.deck.create();
        
        // Раздать по 6 карт каждому
        this.players[0].cards = this.deck.deal(6);
        this.players[1].cards = this.deck.deal(6);

        // Определить первого атакующего (у кого младший козырь)
        this.determineFirstAttacker();
        
        this.gameStarted = true;
        this.broadcastGameState();
    }

    determineFirstAttacker() {
        let lowestTrump = null;
        let firstAttacker = 0;

        for (let i = 0; i < 2; i++) {
            for (let card of this.players[i].cards) {
                if (card.suit === this.deck.trump.suit) {
                    if (!lowestTrump || RANK_VALUES[card.rank] < RANK_VALUES[lowestTrump.rank]) {
                        lowestTrump = card;
                        firstAttacker = i;
                    }
                }
            }
        }

        this.attacker = firstAttacker;
        this.defender = (firstAttacker + 1) % 2;
        this.currentPlayer = firstAttacker;
    }

    canBeat(attackCard, defendCard) {
        if (defendCard.suit === attackCard.suit) {
            return RANK_VALUES[defendCard.rank] > RANK_VALUES[attackCard.rank];
        }
        if (defendCard.suit === this.deck.trump.suit && attackCard.suit !== this.deck.trump.suit) {
            return true;
        }
        return false;
    }

    attack(cardIndex) {
        if (this.currentPlayer !== this.attacker) return false;

        const card = this.players[this.attacker].cards[cardIndex];
        this.table.push({ attack: card, defend: null });
        this.players[this.attacker].cards.splice(cardIndex, 1);
        
        this.currentPlayer = this.defender;
        this.broadcastGameState();
        return true;
    }

    defend(attackIndex, cardIndex) {
        if (this.currentPlayer !== this.defender) return false;

        const attackCard = this.table[attackIndex].attack;
        const defendCard = this.players[this.defender].cards[cardIndex];

        if (this.canBeat(attackCard, defendCard)) {
            this.table[attackIndex].defend = defendCard;
            this.players[this.defender].cards.splice(cardIndex, 1);
            
            this.currentPlayer = this.attacker;
            this.broadcastGameState();
            return true;
        }
        return false;
    }

    takeCards() {
        // Защитник забирает все карты со стола
        for (let pair of this.table) {
            this.players[this.defender].cards.push(pair.attack);
            if (pair.defend) {
                this.players[this.defender].cards.push(pair.defend);
            }
        }
        this.table = [];
        
        // Добор карт из колоды
        this.refillCards();
        
        // Роли меняются
        this.attacker = this.defender;
        this.defender = (this.defender + 1) % 2;
        this.currentPlayer = this.attacker;
        
        this.broadcastGameState();
    }

    pass() {
        // Атакующий завершает ход
        // Очистить стол
        this.table = [];
        
        // Добор карт
        this.refillCards();
        
        // Смена ролей
        this.attacker = this.defender;
        this.defender = (this.defender + 1) % 2;
        this.currentPlayer = this.attacker;
        
        this.broadcastGameState();
    }

    refillCards() {
        // Сначала атакующий добирает, потом защитник
        while (this.players[this.attacker].cards.length < 6 && this.deck.cards.length > 0) {
            this.players[this.attacker].cards.push(this.deck.draw());
        }
        while (this.players[this.defender].cards.length < 6 && this.deck.cards.length > 0) {
            this.players[this.defender].cards.push(this.deck.draw());
        }
    }

    checkWinner() {
        if (this.deck.cards.length === 0) {
            if (this.players[0].cards.length === 0 && this.players[1].cards.length === 0) {
                return 'draw';
            }
            if (this.players[0].cards.length === 0) return 0;
            if (this.players[1].cards.length === 0) return 1;
        }
        return null;
    }

    broadcastGameState() {
        for (let i = 0; i < this.players.length; i++) {
            const player = this.players[i];
            player.socket.emit('gameState', {
                yourCards: player.cards,
                opponentCardsCount: this.players[(i + 1) % 2].cards.length,
                table: this.table,
                trump: this.deck.trump,
                isYourTurn: this.currentPlayer === i,
                deckCount: this.deck.cards.length,
                attacker: this.attacker
            });
        }
    }
}

// WebSocket соединения
io.on('connection', (socket) => {
    console.log('Игрок подключился:', socket.id);

    socket.on('joinRoom', (roomId) => {
        if (!rooms[roomId]) {
            rooms[roomId] = new GameRoom(roomId);
        }

        const room = rooms[roomId];
        if (room.addPlayer(socket)) {
            socket.join(roomId);
            socket.roomId = roomId;
            socket.playerId = room.players.length - 1;

            console.log(`Игрок ${socket.playerId} присоединился к комнате ${roomId}`);

            if (room.players.length === 2) {
                room.startGame();
                io.to(roomId).emit('gameStarted');
            } else {
                socket.emit('waiting');
            }
        } else {
            socket.emit('roomFull');
        }
    });

    socket.on('attack', (cardIndex) => {
        const room = rooms[socket.roomId];
        if (room && room.gameStarted) {
            room.attack(cardIndex);
        }
    });

    socket.on('defend', (attackIndex, cardIndex) => {
        const room = rooms[socket.roomId];
        if (room && room.gameStarted) {
            room.defend(attackIndex, cardIndex);
        }
    });

    socket.on('take', () => {
        const room = rooms[socket.roomId];
        if (room && room.gameStarted) {
            room.takeCards();
        }
    });

    socket.on('pass', () => {
        const room = rooms[socket.roomId];
        if (room && room.gameStarted) {
            room.pass();
        }
    });

    socket.on('disconnect', () => {
        console.log('Игрок отключился:', socket.id);
        if (socket.roomId && rooms[socket.roomId]) {
            delete rooms[socket.roomId];
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Сервер запущен на http://localhost:${PORT}`);
});