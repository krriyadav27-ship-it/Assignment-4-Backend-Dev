const express = require('express');
const { authenticateToken, authorizeRoles } = require('../middleware/authMiddleware');
const {
  getAllUsers,
  updateUserRole,
  getAllNotes,
  getAuditLogs,
} = require('../controllers/adminController');

const router = express.Router();

// All Admin routes require JWT authentication + 'admin' role (RBAC)
router.use(authenticateToken, authorizeRoles('admin'));

router.get('/users', getAllUsers);
router.patch('/users/:id/role', updateUserRole);
router.get('/notes', getAllNotes);
router.get('/audit-logs', getAuditLogs);

module.exports = router;
