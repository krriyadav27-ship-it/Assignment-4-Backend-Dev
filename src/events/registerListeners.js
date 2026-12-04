const { appEmitter, EVENTS } = require('./appEmitter');
const { getDatabase } = require('../config/database');

let listenersRegistered = false;

/**
 * Persist an event record into the audit_logs table.
 */
function recordAuditLog(eventName, actorId, actorEmail, details) {
  try {
    const db = getDatabase();
    const stmt = db.prepare(`
      INSERT INTO audit_logs (event_name, actor_id, actor_email, details)
      VALUES (?, ?, ?, ?)
    `);
    stmt.run(
      eventName,
      actorId ?? null,
      actorEmail ?? null,
      details ? JSON.stringify(details) : null
    );
  } catch (err) {
    console.error(`[EVENT][AUDIT_ERROR] Failed to persist ${eventName}:`, err.message);
  }
}

/**
 * Register all application EventEmitter listeners once at startup.
 * Optionally pushes real-time notifications to the user's Socket.IO room.
 */
function registerListeners(io = null) {
  if (listenersRegistered) {
    return;
  }
  listenersRegistered = true;

  appEmitter.on(EVENTS.USER_REGISTERED, ({ userId, name, email, role }) => {
    console.log(`[EVENT][${EVENTS.USER_REGISTERED}] New ${role} registered: ${name} <${email}> (id=${userId})`);
    recordAuditLog(EVENTS.USER_REGISTERED, userId, email, { name, role });
  });

  appEmitter.on(EVENTS.USER_LOGGED_IN, ({ userId, email, role }) => {
    console.log(`[EVENT][${EVENTS.USER_LOGGED_IN}] User logged in: ${email} (role=${role})`);
    recordAuditLog(EVENTS.USER_LOGGED_IN, userId, email, { role });
  });

  appEmitter.on(EVENTS.AUTH_FAILED, ({ email, reason }) => {
    console.warn(`[EVENT][${EVENTS.AUTH_FAILED}] Failed login for ${email || 'unknown'}: ${reason}`);
    recordAuditLog(EVENTS.AUTH_FAILED, null, email || null, { reason });
  });

  appEmitter.on(EVENTS.AUTH_UNAUTHORIZED, ({ path, reason }) => {
    console.warn(`[EVENT][${EVENTS.AUTH_UNAUTHORIZED}] Blocked unauthenticated access to ${path}: ${reason}`);
    recordAuditLog(EVENTS.AUTH_UNAUTHORIZED, null, null, { path, reason });
  });

  appEmitter.on(EVENTS.AUTH_FORBIDDEN, ({ userId, email, role, path }) => {
    console.warn(`[EVENT][${EVENTS.AUTH_FORBIDDEN}] RBAC denied ${email} (role=${role}) on ${path}`);
    recordAuditLog(EVENTS.AUTH_FORBIDDEN, userId, email, { role, path });
  });

  appEmitter.on(EVENTS.NOTE_CREATED, ({ userId, email, noteId, title }) => {
    console.log(`[EVENT][${EVENTS.NOTE_CREATED}] Note #${noteId} ("${title}") created by ${email}`);
    recordAuditLog(EVENTS.NOTE_CREATED, userId, email, { noteId, title });
    if (io) {
      io.to(`user:${userId}`).emit('notification', {
        type: EVENTS.NOTE_CREATED,
        message: `Note "${title}" created`,
        noteId,
        timestamp: new Date().toISOString(),
      });
    }
  });

  appEmitter.on(EVENTS.NOTE_UPDATED, ({ userId, email, noteId, title }) => {
    console.log(`[EVENT][${EVENTS.NOTE_UPDATED}] Note #${noteId} ("${title}") updated by ${email}`);
    recordAuditLog(EVENTS.NOTE_UPDATED, userId, email, { noteId, title });
  });

  appEmitter.on(EVENTS.NOTE_DELETED, ({ userId, email, noteId }) => {
    console.log(`[EVENT][${EVENTS.NOTE_DELETED}] Note #${noteId} deleted by ${email}`);
    recordAuditLog(EVENTS.NOTE_DELETED, userId, email, { noteId });
  });

  appEmitter.on(EVENTS.CHAT_USER_CONNECTED, ({ userId, name, email, role, socketId }) => {
    console.log(`[SOCKET][CONNECTED] ${name} (${role}) connected (socket=${socketId})`);
    recordAuditLog(EVENTS.CHAT_USER_CONNECTED, userId, email, { socketId });
  });

  appEmitter.on(EVENTS.CHAT_USER_DISCONNECTED, ({ userId, name, email, socketId }) => {
    console.log(`[SOCKET][DISCONNECTED] ${name} disconnected (socket=${socketId})`);
    recordAuditLog(EVENTS.CHAT_USER_DISCONNECTED, userId, email, { socketId });
  });

  appEmitter.on(EVENTS.CHAT_MESSAGE_SENT, ({ userId, name, email, room, messageId, preview }) => {
    console.log(`[CHAT][#${room}] ${name}: ${preview}`);
    recordAuditLog(EVENTS.CHAT_MESSAGE_SENT, userId, email, { room, messageId });
  });
}

module.exports = {
  registerListeners,
};
