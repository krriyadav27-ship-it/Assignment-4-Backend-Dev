const { getDatabase } = require('../config/database');

/**
 * GET /api/chat/messages?room=general&limit=50
 * Fetch persisted chat history for a room (JWT protected).
 */
function getRoomMessages(req, res, next) {
  try {
    const rawRoom = typeof req.query.room === 'string' ? req.query.room.trim() : 'general';
    const room = rawRoom.replace(/[^a-zA-Z0-9_-]/g, '') || 'general';

    const rawLimit = Number.parseInt(req.query.limit || '50', 10);
    const limit = Number.isNaN(rawLimit) ? 50 : Math.min(Math.max(rawLimit, 1), 100);

    const db = getDatabase();
    const messages = db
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

    return res.status(200).json({
      success: true,
      room,
      count: messages.length,
      data: { messages },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getRoomMessages,
};
