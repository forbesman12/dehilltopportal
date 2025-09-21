const express = require('express');
const { verifyToken } = require('../middleware/auth');
const { restrictTo } = require('../middleware/role');
const AuditLog = require('../models/AuditLog');
const emailService = require('../services/emailService');

const router = express.Router();

// Test email service
router.get('/email', verifyToken, restrictTo('admin'), async (req, res) => {
  try {
    // Get email service status
    const emailStatus = emailService.getEmailStatus();
    
    // Test email configuration
    const configTest = await emailService.testEmailConfig();
    
    // Try to send a test email
    let testEmailResult = null;
    if (configTest.success) {
      testEmailResult = await emailService.sendEmailGracefully(
        process.env.EMAIL_USER,
        'Test Email - Hotel Admin System',
        `
        <h2>🧪 Test Email</h2>
        <p>This is a test email from the Hotel Admin System.</p>
        <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
        <p><strong>Sent by:</strong> ${req.user.firstName} ${req.user.lastName} (${req.user.email})</p>
        <hr>
        <p><em>If you received this email, the email service is working correctly!</em></p>
        `,
        'This is a test email from the Hotel Admin System. If you received this email, the email service is working correctly!'
      );
    }
    
    res.status(200).json({
      success: true,
      data: {
        emailStatus,
        configTest,
        testEmailResult
      }
    });
  } catch (error) {
    console.error('Email test error:', error);
    res.status(500).json({
      success: false,
      message: 'Email test failed',
      error: error.message
    });
  }
});

// Test audit log functionality
router.get('/audit', verifyToken, restrictTo('admin'), async (req, res) => {
  try {
    // Test creating different types of audit logs
    const testResults = [];
    
    // Test 1: System action (view_users)
    try {
      const systemLog = await AuditLog.logAction({
        userId: req.user.id,
        userInfo: req.user,
        action: 'view_users',
        resourceType: 'system',
        resourceId: 'test_users_list',
        details: { testData: 'System action test' },
        metadata: {
          ipAddress: req.ip,
          userAgent: req.get('User-Agent'),
          endpoint: '/test/audit',
          method: 'GET'
        },
        success: true
      });
      
      testResults.push({
        test: 'System Action (view_users)',
        status: 'success',
        logId: systemLog?._id
      });
    } catch (error) {
      testResults.push({
        test: 'System Action (view_users)',
        status: 'failed',
        error: error.message
      });
    }
    
    // Test 2: User action (view_user)
    try {
      const userLog = await AuditLog.logAction({
        userId: req.user.id,
        userInfo: req.user,
        action: 'view_user',
        resourceType: 'user',
        resourceId: req.user.id,
        details: { testData: 'User action test' },
        metadata: {
          ipAddress: req.ip,
          userAgent: req.get('User-Agent'),
          endpoint: '/test/audit',
          method: 'GET'
        },
        success: true
      });
      
      testResults.push({
        test: 'User Action (view_user)',
        status: 'success',
        logId: userLog?._id
      });
    } catch (error) {
      testResults.push({
        test: 'User Action (view_user)',
        status: 'failed',
        error: error.message
      });
    }
    
    // Test 3: Booking action (view_bookings)
    try {
      const bookingLog = await AuditLog.logAction({
        userId: req.user.id,
        userInfo: req.user,
        action: 'view_bookings',
        resourceType: 'system',
        resourceId: 'test_bookings_list',
        details: { testData: 'Booking action test' },
        metadata: {
          ipAddress: req.ip,
          userAgent: req.get('User-Agent'),
          endpoint: '/test/audit',
          method: 'GET'
        },
        success: true
      });
      
      testResults.push({
        test: 'Booking Action (view_bookings)',
        status: 'success',
        logId: bookingLog?._id
      });
    } catch (error) {
      testResults.push({
        test: 'Booking Action (view_bookings)',
        status: 'failed',
        error: error.message
      });
    }
    
    // Get recent audit logs
    const recentLogs = await AuditLog.find()
      .populate('userId', 'username email role')
      .sort({ createdAt: -1 })
      .limit(10);
    
    res.status(200).json({
      success: true,
      data: {
        testResults,
        recentLogsCount: recentLogs.length,
        recentLogs: recentLogs.map(log => ({
          id: log._id,
          action: log.action,
          resourceType: log.resourceType,
          resourceId: log.resourceId,
          success: log.success,
          createdAt: log.createdAt,
          user: log.userId ? {
            username: log.userId.username,
            email: log.userId.email,
            role: log.userId.role
          } : log.userInfo
        }))
      }
    });
    
  } catch (error) {
    console.error('Audit test error:', error);
    res.status(500).json({
      success: false,
      message: 'Audit test failed',
      error: error.message
    });
  }
});

// Combined test endpoint
router.get('/all', verifyToken, restrictTo('admin'), async (req, res) => {
  try {
    // Test audit log
    const auditTest = await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'system_backup',
      resourceType: 'system',
      resourceId: 'test_system',
      details: { testRun: true, timestamp: new Date() },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: '/test/all',
        method: 'GET'
      },
      success: true
    });
    
    // Test email service status
    const emailStatus = emailService.getEmailStatus();
    const emailConfigTest = await emailService.testEmailConfig();
    
    res.status(200).json({
      success: true,
      message: 'All systems tested successfully!',
      data: {
        auditLog: {
          testCreated: !!auditTest,
          logId: auditTest?._id
        },
        emailService: {
          configured: emailStatus.configured,
          configValid: emailConfigTest.success,
          error: emailConfigTest.error || null
        },
        timestamp: new Date().toISOString()
      }
    });
    
  } catch (error) {
    console.error('Combined test error:', error);
    res.status(500).json({
      success: false,
      message: 'Test failed',
      error: error.message
    });
  }
});

module.exports = router;
