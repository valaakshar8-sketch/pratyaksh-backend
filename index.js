const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] }
});

// ─── File DB ─────────────────────────────────────────────
const DB_FILE       = path.join(__dirname, 'db.json');
const UPDATES_FILE  = path.join(__dirname, 'updates.json');
const SETTINGS_FILE = path.join(__dirname, 'settings.json');

function readJSON(file, def) {
    if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(def));
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
}
function writeJSON(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

// ─── REST APIs ────────────────────────────────────────────
app.get('/api/meetings',  (req, res) => res.json(readJSON(DB_FILE, [])));
app.post('/api/meetings', (req, res) => {
    const { meeting_id } = req.body;
    if (!meeting_id) return res.status(400).json({ error: 'meeting_id required' });
    const list = readJSON(DB_FILE, []);
    const id   = list.length > 0 ? Math.max(...list.map(m => m.id)) + 1 : 1;
    const item = { id, meeting_id, created_at: new Date().toISOString() };
    list.unshift(item);
    writeJSON(DB_FILE, list);
    res.json(item);
});

app.get('/api/updates',  (req, res) => res.json(readJSON(UPDATES_FILE, [])));
app.post('/api/updates', (req, res) => {
    const { title, info, imageUrl } = req.body;
    const list = readJSON(UPDATES_FILE, []);
    const id   = list.length > 0 ? Math.max(...list.map(u => u.id)) + 1 : 1;
    const item = { id, title, info, imageUrl, created_at: new Date().toISOString() };
    list.unshift(item);
    writeJSON(UPDATES_FILE, list);
    res.json(item);
});
app.delete('/api/updates/:id', (req, res) => {
    let list = readJSON(UPDATES_FILE, []);
    list = list.filter(u => u.id != req.params.id);
    writeJSON(UPDATES_FILE, list);
    res.json({ success: true });
});

app.get('/api/settings',  (req, res) => res.json(readJSON(SETTINGS_FILE, { appLogo: '', terms: 'Welcome to Pratyaksh Terms & Conditions.' })));
app.post('/api/settings', (req, res) => {
    const s = readJSON(SETTINGS_FILE, { appLogo: '', terms: 'Welcome to Pratyaksh Terms & Conditions.' });
    if (req.body.appLogo  !== undefined) s.appLogo  = req.body.appLogo;
    if (req.body.terms    !== undefined) s.terms    = req.body.terms;
    if (req.body.freeMode !== undefined) s.freeMode = req.body.freeMode;
    writeJSON(SETTINGS_FILE, s);
    res.json(s);
});

// ─── Room state ───────────────────────────────────────────
// rooms[roomId] = { peers: Map<socketId, {name, handRaised}>, poll: {} | null }
const rooms = {};

function getRoom(roomId) {
    if (!rooms[roomId]) rooms[roomId] = { peers: new Map(), poll: null, hostId: null };
    return rooms[roomId];
}

function roomPeerList(roomId) {
    const room = rooms[roomId];
    if (!room) return [];
    return [...room.peers.entries()].map(([id, info]) => ({ socketId: id, isHost: id === room.hostId, ...info }));
}

// ─── WebRTC Signaling + Features ─────────────────────────
io.on('connection', socket => {
    console.log('Connected:', socket.id);

    // ── Join room ──────────────────────────────────────────
    socket.on('join-room', ({ roomId, userId, displayName }) => {
        const room   = getRoom(roomId);
        if (room.peers.size === 0) room.hostId = socket.id; // First person becomes Host
        const others = [...room.peers.keys()];

        room.peers.set(socket.id, { name: displayName || userId || 'Pratyaksh User', handRaised: false });
        socket.join(roomId);
        socket.roomId = roomId;
        socket.displayName = displayName || 'Pratyaksh User';

        // Tell newcomer about existing peers
        socket.emit('existing-peers', others);
        socket.emit('host-status', socket.id === room.hostId);

        // Tell existing peers about newcomer
        others.forEach(peerId => {
            io.to(peerId).emit('new-peer', { peerId: socket.id, name: socket.displayName });
        });

        // Send full participant list to everyone in room
        io.to(roomId).emit('participants-update', roomPeerList(roomId));

        // If there's an active poll, send it to newcomer
        if (room.poll) socket.emit('poll-update', room.poll);

        console.log(`[${roomId}] ${socket.displayName} joined. Host: ${room.hostId === socket.id}. Total: ${room.peers.size}`);
    });

    // ── WebRTC relay ───────────────────────────────────────
    socket.on('relay', ({ targetId, event, data }) => {
        io.to(targetId).emit('relay', { fromId: socket.id, event, data });
    });

    // Relay events to the whole room (except sender)
    socket.on('relay-broadcast', ({ roomId, event, data }) => {
        socket.to(roomId).emit(event, data);
    });

    socket.on('kick-peer', ({ roomId, targetId }) => {
        const room = getRoom(roomId);
        if (room.hostId === socket.id) {
            io.to(targetId).emit('get-kicked');
        }
    });

    // ── Host Controls ─────────────────────────────────────────
    socket.on('host-action-mute-all', ({ roomId }) => {
        const room = getRoom(roomId);
        if (room.hostId === socket.id) {
            socket.to(roomId).emit('force-mute'); // Tell everyone else to mute
        }
    });

    socket.on('host-action-pin-target', ({ roomId, targetId }) => {
        const room = getRoom(roomId);
        if (room.hostId === socket.id) {
            io.to(roomId).emit('force-pin-video', { targetId }); // Tell everyone to pin target
        }
    });

    // ── Chat ───────────────────────────────────────────────
    socket.on('chat-message', ({ roomId, message }) => {
        const msg = {
            fromId:   socket.id,
            name:     socket.displayName || 'User',
            message,
            time:     new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
        };
        io.to(roomId).emit('chat-message', msg);
    });

    // ── Raise / Lower hand ─────────────────────────────────
    socket.on('raise-hand', ({ roomId }) => {
        const room = getRoom(roomId);
        if (room.peers.has(socket.id)) room.peers.get(socket.id).handRaised = true;
        io.to(roomId).emit('hand-raised', { peerId: socket.id, name: socket.displayName });
        io.to(roomId).emit('participants-update', roomPeerList(roomId));
    });

    socket.on('lower-hand', ({ roomId }) => {
        const room = getRoom(roomId);
        if (room.peers.has(socket.id)) room.peers.get(socket.id).handRaised = false;
        io.to(roomId).emit('hand-lowered', { peerId: socket.id });
        io.to(roomId).emit('participants-update', roomPeerList(roomId));
    });

    // ── Polls ──────────────────────────────────────────────
    socket.on('create-poll', ({ roomId, question, options }) => {
        const room = getRoom(roomId);
        room.poll = {
            id:       Date.now(),
            question,
            options:  options.map(o => ({ text: o, votes: 0, voters: [] })),
            creatorId: socket.id,
            creatorName: socket.displayName
        };
        io.to(roomId).emit('poll-update', room.poll);
    });

    socket.on('vote-poll', ({ roomId, optionIndex }) => {
        const room = getRoom(roomId);
        if (!room.poll) return;
        // Remove previous vote if any
        room.poll.options.forEach(o => {
            const idx = o.voters.indexOf(socket.id);
            if (idx !== -1) { o.voters.splice(idx, 1); o.votes--; }
        });
        // Cast new vote
        const opt = room.poll.options[optionIndex];
        if (opt) { opt.votes++; opt.voters.push(socket.id); }
        io.to(roomId).emit('poll-update', room.poll);
    });

    socket.on('end-poll', ({ roomId }) => {
        const room = getRoom(roomId);
        room.poll = null;
        io.to(roomId).emit('poll-ended');
    });

    // ── Screen share events ────────────────────────────────
    socket.on('screen-share-started', ({ roomId }) => {
        socket.to(roomId).emit('peer-screen-share', { peerId: socket.id, active: true });
    });
    socket.on('screen-share-stopped', ({ roomId }) => {
        socket.to(roomId).emit('peer-screen-share', { peerId: socket.id, active: false });
    });

    // ── Disconnect ─────────────────────────────────────────
    socket.on('disconnect', () => {
        const roomId = socket.roomId;
        if (roomId && rooms[roomId]) {
            rooms[roomId].peers.delete(socket.id);
            if (rooms[roomId].peers.size === 0) delete rooms[roomId];
            else io.to(roomId).emit('participants-update', roomPeerList(roomId));
            socket.to(roomId).emit('peer-left', { peerId: socket.id, name: socket.displayName });
        }
        console.log('Disconnected:', socket.id);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pratyaksh Signaling Server → http://0.0.0.0:${PORT}`);
});
