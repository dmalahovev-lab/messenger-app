const express = require('express');
const app = express();
const http = require('http').Server(app);
const io = require('socket.io')(http);
const bodyParser = require('body-parser');
const session = require('express-session'); // Новый инструмент
const fs = require('fs');

app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static(__dirname));

// Настройка "памяти" сервера (сессий)
app.use(session({
    secret: 'my-secret-key', // Твой секретный ключ
    resave: false,
    saveUninitialized: true
}));

let users = {};
if (fs.existsSync('users.json')) users = JSON.parse(fs.readFileSync('users.json'));
let chatHistory = [];
if (fs.existsSync('messages.json')) chatHistory = JSON.parse(fs.readFileSync('messages.json'));

let onlineUsers = new Set();

// МАРШРУТЫ СТРАНИЦ (Теперь просто чистые ссылки!)
app.get('/', (req, res) => res.sendFile(__dirname + '/login.html'));
app.get('/register', (req, res) => res.sendFile(__dirname + '/register.html'));
app.get('/profile', (req, res) => res.sendFile(__dirname + '/profile.html'));
app.get('/chat', (req, res) => res.sendFile(__dirname + '/chat.html'));
app.get('/user-view', (req, res) => res.sendFile(__dirname + '/user-view.html'));

// Получить данные о текущем пользователе (кто я?)
app.get('/get-me', (req, res) => {
    if (req.session.user) res.json(req.session.user);
    else res.json(null);
});

app.get('/search-user', (req, res) => {
    const query = req.query.name ? req.query.name.toLowerCase() : "";
    const me = req.session.user ? req.session.user.username : "";
    const foundKey = Object.keys(users).find(u => u.toLowerCase().includes(query) && u !== me);
    if (foundKey) {
        res.json({ username: foundKey, avatar: users[foundKey].avatar, online: onlineUsers.has(foundKey) });
    } else { res.json(null); }
});

app.get('/get-my-social', (req, res) => {
    const me = req.session.user ? req.session.user.username : null;
    if (me && users[me]) res.json({ requests: users[me].requests || [], friends: users[me].friends || [], firstName: users[me].firstName, avatar: users[me].avatar });
    else res.json({requests: [], friends: []});
});

app.get('/get-user-info', (req, res) => {
    const u = users[req.query.name];
    if (u) res.json({ username: req.query.name, avatar: u.avatar, firstName: u.firstName, created: u.created, online: onlineUsers.has(req.query.name) });
    else res.json(null);
});

// ЛОГИКА ВХОДА И РЕГИСТРАЦИИ (Теперь записываем в сессию)
app.post('/register', (req, res) => {
    const { username, password } = req.body;
    if (users[username]) return res.send('Занят!');
    users[username] = { password, firstName: username, avatar: '😎', created: new Date().toLocaleDateString('ru-RU'), requests: [], friends: [] };
    fs.writeFileSync('users.json', JSON.stringify(users));
    req.session.user = { username, firstName: username, avatar: '😎' }; // Запоминаем
    res.redirect('/profile'); // ЧИСТАЯ ССЫЛКА
});

app.post('/login', (req, res) => {
    const { username, password } = req.body;
    const user = users[username];
    if (user && user.password === password) {
        req.session.user = { username, firstName: user.firstName, avatar: user.avatar }; // Запоминаем
        res.redirect('/chat'); // ЧИСТАЯ ССЫЛКА
    } else { res.send('Ошибка входа!'); }
});

app.post('/save-profile', (req, res) => {
    const { firstName, avatar } = req.body;
    const me = req.session.user ? req.session.user.username : null;
    if (me && users[me]) {
        users[me].firstName = firstName;
        users[me].avatar = avatar;
        fs.writeFileSync('users.json', JSON.stringify(users));
        req.session.user.firstName = firstName;
        req.session.user.avatar = avatar;
        res.redirect('/chat');
    }
});

// Друзья
app.post('/accept-friend', (req, res) => {
    const { who } = req.body;
    const me = req.session.user.username;
    if (users[me]) {
        users[me].requests = (users[me].requests || []).filter(n => n !== who);
        if (!users[me].friends) users[me].friends = [];
        if (!users[me].friends.includes(who)) users[me].friends.push(who);
        if (!users[who].friends) users[who].friends = [];
        if (!users[who].friends.includes(me)) users[who].friends.push(me);
        fs.writeFileSync('users.json', JSON.stringify(users));
        res.json({ success: true });
    }
});

app.post('/add-friend', (req, res) => {
    const { to } = req.body;
    const from = req.session.user.username;
    if (users[to]) {
        if (!users[to].requests) users[to].requests = [];
        if (!users[to].requests.includes(from)) users[to].requests.push(from);
        fs.writeFileSync('users.json', JSON.stringify(users));
        res.json({ success: true });
    }
});

// СОКЕТЫ
io.on('connection', (socket) => {
    let currentMe = "";
    socket.on('join', (u) => {
        currentMe = u;
        socket.join(u);
        onlineUsers.add(u);
        io.emit('user status change', { user: u, online: true });
    });
    socket.on('disconnect', () => {
        onlineUsers.delete(currentMe);
        io.emit('user status change', { user: currentMe, online: false });
    });
    socket.emit('load history', chatHistory);
    socket.on('chat message', (data) => {
        data.id = Date.now() + Math.random().toString(36).substr(2, 9);
        data.time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        chatHistory.push(data);
        fs.writeFileSync('messages.json', JSON.stringify(chatHistory));
        io.to(data.to).emit('chat message', data);
        io.to(data.user).emit('chat message', data);
    });
    socket.on('typing', (data) => io.to(data.to).emit('user typing', { from: data.from }));
    socket.on('delete msg', (msgId) => {
        chatHistory = chatHistory.filter(m => m.id !== msgId);
        fs.writeFileSync('messages.json', JSON.stringify(chatHistory));
        io.emit('msg deleted', msgId);
    });
});

http.listen(3000, () => console.log('Messenger Sessions Pro Running'));
