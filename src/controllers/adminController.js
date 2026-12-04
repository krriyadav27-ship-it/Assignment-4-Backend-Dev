const { getDatabase } = require('../config/database');

const ALLOWED_ROLES = new Set(['user', 'admin']);

/**
 * GET /api/admin/users
 * List all registered users without password hashes (admin only).
 */
function getAllUsers(req, res, next) {
  try {
    const db = getDatabase();
    const users = db
      .prepare('SELECT id, name, email, role, created_at FROM users ORDER BY id ASC')
      .all();

    return res.status(200).json({
      success: true,
      count: users.length,
      data: { users },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/admin/users/:id/role
 * Update a user's role (admin only).
 */
function updateUserRole(req, res, next) {
  try {
    const userId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(userId) || userId <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Invalid user ID.',
      });
    }

    const { role } = req.body || {};
    const normalizedRole = typeof role === 'string' ? role.trim().toLowerCase() : '';
    if (!ALLOWED_ROLES.has(normalizedRole)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Allowed roles are "user" and "admin".',
      });
    }

    const db = getDatabase();
    const existing = db
      .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
      .get(userId);

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(normalizedRole, userId);

    const updatedUser = db
      .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
      .get(userId);

    return res.status(200).json({
      success: true,
      message: `Updated role for ${updatedUser.email} to "${updatedUser.role}".`,
      data: { user: updatedUser },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/notes
 * View all notes across all users (admin only).
 */
function getAllNotes(req, res, next) {
  try {
    const db = getDatabase();
    const notes = db
      .prepare(`
        SELECT
          n.id,
          n.user_id AS userId,
          u.name AS authorName,
          u.email AS authorEmail,
          n.title,
          n.content,
          n.is_pinned AS isPinned,
          n.created_at AS createdAt,
          n.updated_at AS updatedAt
        FROM notes n
        JOIN users u ON u.id = n.user_id
        ORDER BY n.updated_at DESC, n.id DESC
      `)
      .all()
      .map((row) => ({ ...row, isPinned: Boolean(row.isPinned) }));

    return res.status(200).json({
      success: true,
      count: notes.length,
      data: { notes },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/audit-logs
 * Inspect event-driven audit logs emitted by EventEmitter (admin only).
 */
function getAuditLogs(req, res, next) {
  try {
    const rawLimit = Number.parseInt(req.query.limit || '50', 10);
    const limit = Number.isNaN(rawLimit) ? 50 : Math.min(Math.max(rawLimit, 1), 200);

    const db = getDatabase();
    const logs = db
      .prepare(`
        SELECT id, event_name AS eventName, actor_id AS actorId, actor_email AS actorEmail, details, created_at AS createdAt
        FROM audit_logs
        ORDER BY id DESC
        LIMIT ?
      `)
      .all(limit)
      .map((entry) => ({
        ...entry,
        details: entry.details ? JSON.parse(entry.details) : null,
      }));

    return res.status(200).json({
      success: true,
      count: logs.length,
      data: { logs },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAllUsers,
  updateUserRole,
  getAllNotes,
  getAuditLogs,
};
