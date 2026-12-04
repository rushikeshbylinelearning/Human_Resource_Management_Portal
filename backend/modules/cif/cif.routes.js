const express = require('express');
const router = express.Router();
const cifController = require('./cif.controller');
const authenticateToken = require('../../middleware/authenticateToken');
const uploadCIFAttachmentGridFS = require('../../middleware/uploadCIFAttachmentGridFS');
const { requireFinePermission } = require('../../middleware/requireFinePermission');

// Phase 3 RBAC: fine-grained gates (applied after router-level Admin/HR gate)
const requireCifView = requireFinePermission('cif.view');
const requireCifManage = requireFinePermission('cif.manage');
const requireCifExport = requireFinePermission('cif.export');
const requireCifArchive = requireFinePermission('cif.archive');

// Role check middleware - only Admin and HR
const checkCIFAccess = (req, res, next) => {
  const allowedRoles = ['Admin', 'HR'];
  
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ error: 'Access denied. Admin or HR role required.' });
  }
  
  next();
};

// Apply auth and role check to all routes
router.use(authenticateToken);
router.use(checkCIFAccess);

// Routes
router.get('/', requireCifView, cifController.getCIFList);
router.get('/stats', requireCifView, cifController.getCIFStats);

// Phase 3/5: Analytics & Advanced Features — export/archive via fine perms (no phantom super_admin)
router.get('/analytics', requireCifView, cifController.getCIFAnalytics);
router.get('/risk-heatmap', requireCifView, cifController.getRiskHeatmap);
router.get('/export', requireCifExport, cifController.exportCIF);
router.post('/archive-old', requireCifArchive, cifController.archiveOldRecords);

router.get('/employees-with-cif', requireCifView, cifController.getEmployeesWithCIF);
router.get('/employee/:employeeId', requireCifView, cifController.getEmployeeDetails);
router.get('/employee-summary/:employeeId', requireCifView, cifController.getEmployeeSummary);
router.get('/:id', requireCifView, cifController.getCIFById);
router.get('/:id/audit', requireCifView, cifController.getAuditLogs);

// Attachment routes
router.post('/:cifId/attachments', requireCifManage, uploadCIFAttachmentGridFS, cifController.uploadAttachments);
router.get('/:cifId/attachments', requireCifView, cifController.getAttachments);
router.get('/attachments/:attachmentId/download', requireCifView, cifController.downloadAttachment);
router.delete('/attachments/:attachmentId', requireCifManage, cifController.deleteAttachment);

router.post('/', requireCifManage, cifController.createCIF);
router.put('/:id', requireCifManage, cifController.updateCIF);
router.patch('/:id/status', requireCifManage, cifController.changeStatus);
router.delete('/:id', requireCifManage, cifController.deleteCIF);

module.exports = router;
