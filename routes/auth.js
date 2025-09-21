const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { verifyToken } = require('../middleware/auth');
const { restrictTo } = require('../middleware/role');
const { logSpecificAction } = require('../middleware/audit');
const emailService = require('../services/emailService');
const { generateTempPassword } = require('../utils/passwordUtils');

const router = express.Router();

// Stricter rate limiting for auth routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // limit each IP to 5 requests per windowMs
  message: {
    success: false,
    message: 'Too many authentication attempts, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Login route - accessible to all existing users
router.post('/login', authLimiter, [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email'),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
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

    const { email, password } = req.body;
    console.log(`[LOGIN ATTEMPT] Email: ${email}`);

    // Find user by email
    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      console.log(`[LOGIN FAIL] User not found for email: ${email}`);
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials. Please check your email and password.'
      });
    }
    console.log(`[LOGIN DEBUG] Found user:`, {
      id: user._id,
      email: user.email,
      username: user.username,
      isActive: user.isActive,
      role: user.role
    });

    // Check if user is active
    if (!user.isActive) {
      console.log(`[LOGIN FAIL] Account deactivated for email: ${email}`);
      return res.status(401).json({
        success: false,
        message: 'Account has been deactivated'
      });
    }

    // Compare password
    const isValidPassword = await user.comparePassword(password);
    console.log(`[LOGIN DEBUG] Password valid: ${isValidPassword}`);
    if (!isValidPassword) {
      console.log(`[LOGIN FAIL] Invalid password for email: ${email}`);
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials. Please check your email and password.'
      });
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    // Generate JWT token
    const token = jwt.sign(
      { 
        id: user._id,
        email: user.email,
        role: user.role,
        username: user.username
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || '24h' }
    );

    // Log successful login
    await AuditLog.logAction({
      userId: user._id,
      userInfo: { username: user.username, email: user.email, role: user.role },
      action: 'login',
      resourceType: 'system',
      resourceId: user._id.toString(),
      details: { success: true, loginTime: new Date() },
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
      message: 'Login successful',
      data: {
        token,
        user: user.toSafeObject(),
        mustChangePassword: user.mustChangePassword || false
      }
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Login failed'
    });
  }
});

// Signup route - restricted to admins only
router.post('/signup', verifyToken, restrictTo('admin'), [
  body('username')
    .isLength({ min: 3, max: 30 })
    .trim()
    .withMessage('Username must be between 3 and 30 characters'),
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email'),
  body('password')
    .optional()
    .isLength({ min: 8 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must be at least 8 characters and contain uppercase, lowercase, number, and special character'),
  body('generateTempPassword')
    .optional()
    .isBoolean()
    .withMessage('generateTempPassword must be a boolean'),
  body('firstName')
    .isLength({ min: 1, max: 50 })
    .trim()
    .withMessage('First name is required and cannot exceed 50 characters'),
  body('lastName')
    .isLength({ min: 1, max: 50 })
    .trim()
    .withMessage('Last name is required and cannot exceed 50 characters'),
  body('role')
    .isIn(['admin', 'staff'])
    .withMessage('Role must be either admin or staff')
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

    const { username, email, password, firstName, lastName, role, generateTempPassword } = req.body;
    
    // Generate temporary password if requested or if no password provided
    let finalPassword;
    let tempPasswordGenerated = false;
    
    if (generateTempPassword || !password) {
      finalPassword = generateTempPassword(12);
      tempPasswordGenerated = true;
    } else {
      finalPassword = password;
    }

    // Check if user already exists
    const existingUser = await User.findOne({
      $or: [{ email }, { username }]
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: existingUser.email === email ? 'Email already registered' : 'Username already taken'
      });
    }

    // Create new user
    const newUser = new User({
      username,
      email,
      password: finalPassword,
      firstName,
      lastName,
      role,
      createdBy: req.user.id,
      mustChangePassword: tempPasswordGenerated // Force password change if temp password was generated
    });

    await newUser.save();

    // Log user creation
    await logSpecificAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'user_created',
      resourceType: 'user',
      resourceId: newUser._id.toString(),
      details: {
        createdUser: {
          username: newUser.username,
          email: newUser.email,
          role: newUser.role
        },
        tempPasswordGenerated,
        mustChangePassword: tempPasswordGenerated
      },
      req
    });

    // Send welcome email
    try {
      await emailService.sendWelcomeEmail(newUser, tempPasswordGenerated ? finalPassword : null);
      
      await logSpecificAction({
        userId: req.user.id,
        userInfo: req.user,
        action: 'email_sent',
        resourceType: 'user',
        resourceId: newUser._id.toString(),
        details: { emailType: 'welcome', recipient: newUser.email },
        req
      });
    } catch (emailError) {
      console.error('Welcome email failed:', emailError);
      // Don't fail the user creation if email fails
    }

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      data: {
        user: newUser.toSafeObject()
      }
    });

  } catch (error) {
    console.error('Signup error:', error);
    
    // Handle duplicate key error
    if (error.code === 11000) {
      const field = Object.keys(error.keyValue)[0];
      return res.status(400).json({
        success: false,
        message: `${field} already exists`
      });
    }
    
    res.status(500).json({
      success: false,
      message: 'User creation failed'
    });
  }
});

// Get current user profile
router.get('/profile', verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    res.status(200).json({
      success: true,
      data: {
        user: user.toSafeObject()
      }
    });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch profile'
    });
  }
});

// Logout (mainly for audit logging)
router.post('/logout', verifyToken, async (req, res) => {
  try {
    // Log logout action
    await logSpecificAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'logout',
      resourceType: 'system',
      resourceId: req.user.id,
      details: { logoutTime: new Date() },
      req
    });

    res.status(200).json({
      success: true,
      message: 'Logout successful'
    });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({
      success: false,
      message: 'Logout failed'
    });
  }
});

// Change password
router.put('/change-password', verifyToken, [
  body('currentPassword')
    .notEmpty()
    .withMessage('Current password is required'),
  body('newPassword')
    .isLength({ min: 8 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('New password must be at least 8 characters and contain uppercase, lowercase, number, and special character')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { currentPassword, newPassword } = req.body;

    // Get user with password
    const user = await User.findById(req.user.id).select('+password');
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Verify current password
    const isValidPassword = await user.comparePassword(currentPassword);
    
    if (!isValidPassword) {
      await logSpecificAction({
        userId: req.user.id,
        userInfo: req.user,
        action: 'user_updated',
        resourceType: 'user',
        resourceId: req.user.id,
        details: { action: 'password_change_failed', reason: 'Invalid current password' },
        req
      });
      
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect'
      });
    }

    // Update password and clear force change flag
    user.password = newPassword;
    user.mustChangePassword = false;
    await user.save();

    // Log password change
    await logSpecificAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'user_updated',
      resourceType: 'user',
      resourceId: req.user.id,
      details: { action: 'password_changed' },
      req
    });

    res.status(200).json({
      success: true,
      message: 'Password changed successfully'
    });

  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to change password'
    });
  }
});

module.exports = router;
