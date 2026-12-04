const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { getDatabase } = require('../config/database');
const { appEmitter, EVENTS } = require('../events/appEmitter');

/**
 * Verify JWT Bearer token on protected routes and attach current user to req.user.
 */
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    appEmitter.emit(EVENTS.AUTH_UNAUTHORIZED, {
      path: req.originalUrl,
      reason: 'Missing or malformed Authorization header',
    });
    return res.status(401).json({
      success: false,
      message: 'Access denied. Please provide a valid Bearer token.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    appEmitter.emit(EVENTS.AUTH_UNAUTHORIZED, {
      path: req.originalUrl,
      reason: 'Empty Bearer token',
    });
    return res.status(401).json({
      success: false,
      message: 'Access denied. Token is empty.',
    });
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    const db = getDatabase();
    const user = db
      .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
      .get(decoded.id);

    if (!user) {
      appEmitter.emit(EVENTS.AUTH_UNAUTHORIZED, {
        path: req.originalUrl,
        reason: 'Token references a non-existent user',
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid token. User no longer exists.',
      });
    }

    req.user = user;
    return next();
  } catch (err) {
    appEmitter.emit(EVENTS.AUTH_UNAUTHORIZED, {
      path: req.originalUrl,
      reason: err.message,
    });
    return res.status(401).json({
      success: false,
      message: err.name === 'TokenExpiredError'
        ? 'Token has expired. Please log in again.'
        : 'Invalid authentication token.',
    });
  }
}

/**
 * Role-Based Access Control (RBAC) middleware factory.
 * Restricts route access to users whose role is in allowedRoles.
 */
function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      appEmitter.emit(EVENTS.AUTH_FORBIDDEN, {
        userId: req.user.id,
        email: req.user.email,
        role: req.user.role,
        path: req.originalUrl,
      });
      return res.status(403).json({
        success: false,
        message: `Forbidden. Requires role: ${allowedRoles.join(' or ')}.`,
      });
    }

    return next();
  };
}

module.exports = {
  authenticateToken,
  authorizeRoles,
};
