const { getDatabase } = require('../config/database');
const { appEmitter, EVENTS } = require('../events/appEmitter');

/**
 * Format a database note row into a consistent API object.
 */
function formatNote(row) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    content: row.content,
    isPinned: Boolean(row.is_pinned),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Parse and validate a positive integer route parameter.
 */
function parseNoteId(rawId) {
  const id = Number.parseInt(rawId, 10);
  if (Number.isNaN(id) || id <= 0 || String(id) !== String(rawId)) {
    return null;
  }
  return id;
}

/**
 * POST /api/notes
 * Create a new note owned by the authenticated user.
 */
function createNote(req, res, next) {
  try {
    const { title, content, isPinned } = req.body || {};

    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Note title is required.',
      });
    }

    if (!content || typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Note content is required.',
      });
    }

    const db = getDatabase();
    const pinnedFlag = isPinned ? 1 : 0;

    const result = db
      .prepare(`
        INSERT INTO notes (user_id, title, content, is_pinned)
        VALUES (?, ?, ?, ?)
      `)
      .run(req.user.id, title.trim(), content.trim(), pinnedFlag);

    const createdRow = db
      .prepare('SELECT * FROM notes WHERE id = ?')
      .get(result.lastInsertRowid);

    appEmitter.emit(EVENTS.NOTE_CREATED, {
      userId: req.user.id,
      email: req.user.email,
      noteId: createdRow.id,
      title: createdRow.title,
    });

    return res.status(201).json({
      success: true,
      message: 'Note created successfully.',
      data: {
        note: formatNote(createdRow),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/notes
 * Retrieve all notes belonging to the authenticated user (with optional search).
 */
function getNotes(req, res, next) {
  try {
    const db = getDatabase();
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    let rows;
    if (search) {
      const pattern = `%${search}%`;
      rows = db
        .prepare(`
          SELECT * FROM notes
          WHERE user_id = ? AND (title LIKE ? OR content LIKE ?)
          ORDER BY is_pinned DESC, updated_at DESC, id DESC
        `)
        .all(req.user.id, pattern, pattern);
    } else {
      rows = db
        .prepare(`
          SELECT * FROM notes
          WHERE user_id = ?
          ORDER BY is_pinned DESC, updated_at DESC, id DESC
        `)
        .all(req.user.id);
    }

    return res.status(200).json({
      success: true,
      count: rows.length,
      data: {
        notes: rows.map(formatNote),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/notes/:id
 * Retrieve a single note by ID (requires ownership or admin role).
 */
function getNoteById(req, res, next) {
  try {
    const noteId = parseNoteId(req.params.id);
    if (!noteId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid note ID.',
      });
    }

    const db = getDatabase();
    const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId);

    if (!row) {
      return res.status(404).json({
        success: false,
        message: 'Note not found.',
      });
    }

    if (row.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not have permission to view this note.',
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        note: formatNote(row),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/notes/:id
 * Update an existing note (owner only).
 */
function updateNote(req, res, next) {
  try {
    const noteId = parseNoteId(req.params.id);
    if (!noteId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid note ID.',
      });
    }

    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId);

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Note not found.',
      });
    }

    if (existing.user_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only update your own notes.',
      });
    }

    const { title, content, isPinned } = req.body || {};
    const hasTitle = title !== undefined;
    const hasContent = content !== undefined;
    const hasPinned = isPinned !== undefined;

    if (!hasTitle && !hasContent && !hasPinned) {
      return res.status(400).json({
        success: false,
        message: 'Provide at least one field to update (title, content, or isPinned).',
      });
    }

    if (hasTitle && (typeof title !== 'string' || !title.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Title must be a non-empty string.',
      });
    }

    if (hasContent && (typeof content !== 'string' || !content.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Content must be a non-empty string.',
      });
    }

    const nextTitle = hasTitle ? title.trim() : existing.title;
    const nextContent = hasContent ? content.trim() : existing.content;
    const nextPinned = hasPinned ? (isPinned ? 1 : 0) : existing.is_pinned;

    db.prepare(`
      UPDATE notes
      SET title = ?, content = ?, is_pinned = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextTitle, nextContent, nextPinned, noteId);

    const updated = db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId);

    appEmitter.emit(EVENTS.NOTE_UPDATED, {
      userId: req.user.id,
      email: req.user.email,
      noteId: updated.id,
      title: updated.title,
    });

    return res.status(200).json({
      success: true,
      message: 'Note updated successfully.',
      data: {
        note: formatNote(updated),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/notes/:id
 * Delete a note (owner or admin).
 */
function deleteNote(req, res, next) {
  try {
    const noteId = parseNoteId(req.params.id);
    if (!noteId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid note ID.',
      });
    }

    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId);

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Note not found.',
      });
    }

    if (existing.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not have permission to delete this note.',
      });
    }

    db.prepare('DELETE FROM notes WHERE id = ?').run(noteId);

    appEmitter.emit(EVENTS.NOTE_DELETED, {
      userId: req.user.id,
      email: req.user.email,
      noteId,
    });

    return res.status(200).json({
      success: true,
      message: 'Note deleted successfully.',
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createNote,
  getNotes,
  getNoteById,
  updateNote,
  deleteNote,
};
