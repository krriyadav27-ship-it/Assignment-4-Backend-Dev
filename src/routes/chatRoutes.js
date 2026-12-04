const express = require('express');
const { authenticateToken } = require('../middleware/authMiddleware');
const { getRoomMessages } = require('../controllers/chatController');

const router = express.Router();

router.use(authenticateToken);
router.get('/messages', getRoomMessages);

module.exports = router;
