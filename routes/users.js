const express = require('express');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { verifyToken } = require('../middleware/auth');
const { restrictTo } = require('../middleware/role');
const emailService = require('../services/emailService');
const { generateTempPassword } = require('../utils/passwordUtils');

const router = express.Router();

// All user routes require authentication
router.use(verifyToken);

// Get all users (admin only)
router.get('/', restrictTo('admin'), async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'view_users',
      resourceType: 'system',
      resourceId: 'users_list',
      details: { usersCount: users.length },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });
    
    res.status(200).json({
      success: true,
      data: users,
      message: `Found ${users.length} users`
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch users'
    });
  }
});

// Get user by ID (admin only)
router.get('/:id', restrictTo('admin'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('-password');
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'view_user',
      resourceType: 'user',
      resourceId: req.params.id,
      details: { targetUser: user.toSafeObject() },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });
    
    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    console.error('Error fetching user:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch user'
    });
  }
});

// Update user (admin only)
router.put('/:id', restrictTo('admin'), [
  body('firstName').optional().isLength({ min: 1, max: 50 }).trim(),
  body('lastName').optional().isLength({ min: 1, max: 50 }).trim(),
  body('email').optional().isEmail().normalizeEmail(),
  body('role').optional().isIn(['admin', 'staff']),
  body('isActive').optional().isBoolean(),
  body('password').optional()
    .isLength({ min: 8 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must be at least 8 characters and contain uppercase, lowercase, number, and special character')
], async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }
    
    const userId = req.params.id;
    const updates = req.body;
    
    // Prevent self-role change and self-deactivation
    if (userId === req.user.id) {
      if (updates.role && updates.role !== req.user.role) {
        return res.status(400).json({
          success: false,
          message: 'Cannot change your own role'
        });
      }
      
      if (updates.isActive === false) {
        return res.status(400).json({
          success: false,
          message: 'Cannot deactivate your own account'
        });
      }
    }
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    const originalData = user.toSafeObject();
    
    // Handle password update separately if provided
    let passwordChanged = false;
    if (updates.password) {
      // Set the password directly on the user object to trigger pre-save hook
      user.password = updates.password;
      user.mustChangePassword = false; // Admin set password, user doesn't need to change
      user.passwordResetBy = req.user.id;
      user.passwordResetAt = new Date();
      await user.save();
      passwordChanged = true;
      
      // Remove password from updates to avoid double processing
      delete updates.password;
    }
    
    // Update other user fields if any remain
    let updatedUser;
    if (Object.keys(updates).length > 0) {
      updatedUser = await User.findByIdAndUpdate(
        userId,
        updates,
        { new: true, runValidators: true }
      ).select('-password');
    } else {
      // If only password was updated, refresh the user object
      updatedUser = await User.findById(userId).select('-password');
    }
    
    // Log the user update action
    const auditDetails = {
      originalData,
      updatedData: updatedUser.toSafeObject(),
      changes: updates
    };
    
    if (passwordChanged) {
      auditDetails.passwordChanged = true;
      auditDetails.passwordChangedBy = req.user.email;
    }
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: passwordChanged ? 'password_change_admin' : 'update_user',
      resourceType: 'user',
      resourceId: userId,
      details: auditDetails,
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });
    
    // Send notification email if password was changed
    if (passwordChanged) {
      try {
        await emailService.sendPasswordResetEmail(updatedUser, req.user, updates.password || '[Hidden]');
        
        await AuditLog.logAction({
          userId: req.user.id,
          userInfo: req.user,
          action: 'email_sent',
          resourceType: 'user',
          resourceId: userId,
          details: { 
            emailType: 'password_change_notification', 
            recipient: updatedUser.email,
            triggeredBy: 'admin_user_update'
          },
          metadata: {
            ipAddress: req.ip,
            userAgent: req.get('User-Agent'),
            endpoint: req.originalUrl,
            method: req.method
          },
          success: true
        });
      } catch (emailError) {
        console.error('Password change notification email failed:', emailError);
        // Continue - don't fail the update if email fails
      }
    }
    
    res.status(200).json({
      success: true,
      data: updatedUser,
      message: 'User updated successfully'
    });
  } catch (error) {
    console.error('Error updating user:', error);
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'update_user',
      resourceType: 'user',
      resourceId: req.params.id,
      details: { error: error.message },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: false,
      errorMessage: error.message
    });
    
    res.status(500).json({
      success: false,
      message: 'Failed to update user'
    });
  }
});

// Reset user password (admin only)
router.put('/:id/reset-password', restrictTo('admin'), [
  body('generateNew').optional().isBoolean().withMessage('generateNew must be a boolean'),
  body('newPassword').optional()
    .isLength({ min: 8 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('New password must be at least 8 characters and contain uppercase, lowercase, number, and special character')
], async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }
    
    const userId = req.params.id;
    const { generateNew, newPassword } = req.body;
    
    // Prevent self-password reset (admin should use change-password instead)
    if (userId === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'Cannot reset your own password. Use change-password endpoint instead.'
      });
    }
    
    // Find the target user
    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    // Generate password or use provided one
    let tempPassword;
    if (generateNew || !newPassword) {
      tempPassword = generateTempPassword(12);
    } else {
      tempPassword = newPassword;
    }
    
    // Update user with new password and force password change
    targetUser.password = tempPassword;
    targetUser.mustChangePassword = true;
    targetUser.passwordResetBy = req.user.id;
    targetUser.passwordResetAt = new Date();
    
    await targetUser.save();
    
    // Log the password reset action
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'password_reset',
      resourceType: 'user',
      resourceId: userId,
      details: {
        targetUser: {
          username: targetUser.username,
          email: targetUser.email,
          role: targetUser.role
        },
        resetMethod: generateNew || !newPassword ? 'generated' : 'admin_provided',
        mustChangePassword: true
      },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });
    
    // Send password reset email to the user
    try {
      await emailService.sendPasswordResetEmail(targetUser, req.user, tempPassword);
      
      await AuditLog.logAction({
        userId: req.user.id,
        userInfo: req.user,
        action: 'email_sent',
        resourceType: 'user',
        resourceId: userId,
        details: { 
          emailType: 'password_reset', 
          recipient: targetUser.email,
          sentBy: req.user.email
        },
        metadata: {
          ipAddress: req.ip,
          userAgent: req.get('User-Agent'),
          endpoint: req.originalUrl,
          method: req.method
        },
        success: true
      });
    } catch (emailError) {
      console.error('Password reset email failed:', emailError);
      
      await AuditLog.logAction({
        userId: req.user.id,
        userInfo: req.user,
        action: 'email_sent',
        resourceType: 'user',
        resourceId: userId,
        details: { 
          emailType: 'password_reset', 
          recipient: targetUser.email,
          error: emailError.message
        },
        metadata: {
          ipAddress: req.ip,
          userAgent: req.get('User-Agent'),
          endpoint: req.originalUrl,
          method: req.method
        },
        success: false,
        errorMessage: emailError.message
      });
      
      // Continue even if email fails - password was still reset
    }
    
    res.status(200).json({
      success: true,
      message: 'User password reset successfully',
      data: {
        user: targetUser.toSafeObject(),
        passwordResetAt: targetUser.passwordResetAt,
        mustChangePassword: true,
        emailSent: true // Assume success unless email completely fails
      }
    });
    
  } catch (error) {
    console.error('Error resetting user password:', error);
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'password_reset',
      resourceType: 'user',
      resourceId: req.params.id,
      details: { error: error.message },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: false,
      errorMessage: error.message
    });
    
    res.status(500).json({
      success: false,
      message: 'Failed to reset user password'
    });
  }
});

// Delete user (admin only)
router.delete('/:id', restrictTo('admin'), async (req, res) => {
  try {
    const userId = req.params.id;
    
    // Prevent self-deletion
    if (userId === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete your own account'
      });
    }
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    const userData = user.toSafeObject();
    
    await User.findByIdAndDelete(userId);
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'delete_user',
      resourceType: 'user',
      resourceId: userId,
      details: { deletedUser: userData },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });
    
    res.status(200).json({
      success: true,
      message: 'User deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting user:', error);
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'delete_user',
      resourceType: 'user',
      resourceId: req.params.id,
      details: { error: error.message },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: false,
      errorMessage: error.message
    });
    
    res.status(500).json({
      success: false,
      message: 'Failed to delete user'
    });
  }
});

module.exports = router;
