const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { getDatabase } = require('../config/database');
const { appEmitter, EVENTS } = require('../events/appEmitter');

/**
 * Sanitize chat room names to safe alphanumeric/hyphen/underscore identifiers.
 */
function sanitizeRoomName(rawRoom) {
  if (typeof rawRoom !== 'string') {
    return 'general';
  }
  const cleaned = rawRoom.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned || 'general';
}

/**
 * Extract JWT token from Socket.IO handshake auth, headers, or query.
 */
function extractSocketToken(handshake) {
  if (handshake.auth && typeof handshake.auth.token === 'string') {
    return handshake.auth.token.replace(/^Bearer\s+/i, '').trim();
  }
  const authHeader = handshake.headers && handshake.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (handshake.query && typeof handshake.query.token === 'string') {
    return handshake.query.token.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

/**
 * Fetch recent persisted messages for a room.
 */
function loadRoomHistory(room, limit = 30) {
  const db = getDatabase();
  return db
    .prepare(`
      SELECT
        id,
        room,
        sender_id AS senderId,
        sender_name AS senderName,
        sender_role AS senderRole,
        content,
        created_at AS createdAt
      FROM messages
      WHERE room = ?
      ORDER BY id DESC
      LIMIT ?
    `)
    .all(room, limit)
    .reverse();
}

/**
 * Configure JWT-authenticated Socket.IO real-time chat.
 */
function setupChatSocket(io) {
  const connectedSockets = new Map();

  function getRoomOnlineUsers(room) {
    const uniqueUsers = new Map();
    for (const info of connectedSockets.values()) {
      if (info.room === room) {
        uniqueUsers.set(info.id, {
          id: info.id,
          name: info.name,
          role: info.role,
        });
      }
    }
    return Array.from(uniqueUsers.values());
  }

  // Verify JWT before allowing socket connection
  io.use((socket, next) => {
    const token = extractSocketToken(socket.handshake);
    if (!token) {
      return next(new Error('Authentication error: JWT token required.'));
    }

    try {
      const decoded = jwt.verify(token, config.jwtSecret);
      const db = getDatabase();
      const user = db
        .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
        .get(decoded.id);

      if (!user) {
        return next(new Error('Authentication error: User not found.'));
      }

      socket.user = user;
      return next();
    } catch (_err) {
      return next(new Error('Authentication error: Invalid or expired token.'));
    }
  });

  io.on('connection', (socket) => {
    const initialRoom = sanitizeRoomName(socket.handshake.query?.room || 'general');

    // Join personal notification channel and initial chat room
    socket.join(`user:${socket.user.id}`);
    socket.join(initialRoom);

    connectedSockets.set(socket.id, {
      id: socket.user.id,
      name: socket.user.name,
      email: socket.user.email,
      role: socket.user.role,
      room: initialRoom,
    });

    appEmitter.emit(EVENTS.CHAT_USER_CONNECTED, {
      userId: socket.user.id,
      name: socket.user.name,
      email: socket.user.email,
      role: socket.user.role,
      socketId: socket.id,
    });

    // Send recent history of the joined room to this client
    socket.emit('room_history', {
      room: initialRoom,
      messages: loadRoomHistory(initialRoom),
    });

    // Broadcast updated presence to the room
    io.to(initialRoom).emit('online_users', {
      room: initialRoom,
      users: getRoomOnlineUsers(initialRoom),
    });

    socket.to(initialRoom).emit('user_joined', {
      room: initialRoom,
      user: {
        id: socket.user.id,
        name: socket.user.name,
        role: socket.user.role,
      },
      timestamp: new Date().toISOString(),
    });

    socket.on('join_room', (payload, ack) => {
      const targetRoom = sanitizeRoomName(
        typeof payload === 'string' ? payload : payload?.room
      );
      const current = connectedSockets.get(socket.id);
      const previousRoom = current ? current.room : initialRoom;

      if (previousRoom !== targetRoom) {
        socket.leave(previousRoom);
        socket.join(targetRoom);
        connectedSockets.set(socket.id, {
          ...current,
          room: targetRoom,
        });

        socket.to(previousRoom).emit('user_left', {
          room: previousRoom,
          user: { id: socket.user.id, name: socket.user.name },
          timestamp: new Date().toISOString(),
        });
        io.to(previousRoom).emit('online_users', {
          room: previousRoom,
          users: getRoomOnlineUsers(previousRoom),
        });
      }

      const history = loadRoomHistory(targetRoom);
      socket.emit('room_history', { room: targetRoom, messages: history });

      io.to(targetRoom).emit('online_users', {
        room: targetRoom,
        users: getRoomOnlineUsers(targetRoom),
      });

      socket.to(targetRoom).emit('user_joined', {
        room: targetRoom,
        user: {
          id: socket.user.id,
          name: socket.user.name,
          role: socket.user.role,
        },
        timestamp: new Date().toISOString(),
      });

      if (typeof ack === 'function') {
        ack({ success: true, room: targetRoom });
      }
    });

    socket.on('send_message', (payload, ack) => {
      const current = connectedSockets.get(socket.id);
      const room = sanitizeRoomName(payload?.room || current?.room || 'general');
      const content = typeof payload?.content === 'string' ? payload.content.trim() : '';

      if (!content) {
        if (typeof ack === 'function') {
          ack({ success: false, message: 'Message content cannot be empty.' });
        }
        return;
      }

      if (content.length > 2000) {
        if (typeof ack === 'function') {
          ack({ success: false, message: 'Message cannot exceed 2000 characters.' });
        }
        return;
      }

      const db = getDatabase();
      const result = db
        .prepare(`
          INSERT INTO messages (room, sender_id, sender_name, sender_role, content)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(room, socket.user.id, socket.user.name, socket.user.role, content);

      const savedMessage = db
        .prepare(`
          SELECT
            id,
            room,
            sender_id AS senderId,
            sender_name AS senderName,
            sender_role AS senderRole,
            content,
            created_at AS createdAt
          FROM messages
          WHERE id = ?
        `)
        .get(result.lastInsertRowid);

      appEmitter.emit(EVENTS.CHAT_MESSAGE_SENT, {
        userId: socket.user.id,
        name: socket.user.name,
        email: socket.user.email,
        room,
        messageId: savedMessage.id,
        preview: content.slice(0, 80),
      });

      io.to(room).emit('receive_message', savedMessage);

      if (typeof ack === 'function') {
        ack({ success: true, data: savedMessage });
      }
    });

    socket.on('typing', (payload) => {
      const current = connectedSockets.get(socket.id);
      const room = sanitizeRoomName(payload?.room || current?.room || 'general');
      socket.to(room).emit('user_typing', {
        room,
        userId: socket.user.id,
        name: socket.user.name,
        isTyping: true,
      });
    });

    socket.on('stop_typing', (payload) => {
      const current = connectedSockets.get(socket.id);
      const room = sanitizeRoomName(payload?.room || current?.room || 'general');
      socket.to(room).emit('user_typing', {
        room,
        userId: socket.user.id,
        name: socket.user.name,
        isTyping: false,
      });
    });

    socket.on('disconnect', () => {
      const current = connectedSockets.get(socket.id);
      connectedSockets.delete(socket.id);

      if (current) {
        socket.to(current.room).emit('user_left', {
          room: current.room,
          user: { id: current.id, name: current.name },
          timestamp: new Date().toISOString(),
        });
        io.to(current.room).emit('online_users', {
          room: current.room,
          users: getRoomOnlineUsers(current.room),
        });
      }

      appEmitter.emit(EVENTS.CHAT_USER_DISCONNECTED, {
        userId: socket.user.id,
        name: socket.user.name,
        email: socket.user.email,
        socketId: socket.id,
      });
    });
  });
}

module.exports = {
  setupChatSocket,
};
