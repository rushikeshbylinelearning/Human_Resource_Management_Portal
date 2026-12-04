const express = require('express');
const router = express.Router();
const holidayController = require('../controllers/holidayController');
const authenticateToken = require('../middleware/authenticateToken');
const { requireFinePermission } = require('../middleware/requireFinePermission');
const requireHolidaysManage = requireFinePermission('holidays.manage');

// Middleware to check if user is admin or HR
const isAdminOrHr = (req, res, next) => {
    if (!req.user || (req.user.role !== 'Admin' && req.user.role !== 'HR')) {
        return res.status(403).json({ 
            error: 'Forbidden',
            message: 'Only administrators and HR can manage holidays',
            userRole: req.user?.role || 'unknown'
        });
    }
    next();
};

// Admin routes - require authentication and admin/HR role
router.get('/admin', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.getAllHolidays);
router.post('/admin', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.createHoliday);
router.post('/admin/bulk', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.bulkUploadHolidays);
router.put('/admin/:id', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.updateHoliday);
router.put('/admin/:id/override', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.applyManualOverride);
router.delete('/admin/:id', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.deleteHoliday);
router.put('/admin/:id/move', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.moveHoliday);
router.get('/admin/:id/history', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.getEditHistory);
router.post('/admin/:id/lock', [authenticateToken, isAdminOrHr, requireHolidaysManage], holidayController.toggleLockHoliday);

// Employee routes - require authentication only
router.get('/leaves', authenticateToken, holidayController.getEmployeeHolidays);

module.exports = router;
