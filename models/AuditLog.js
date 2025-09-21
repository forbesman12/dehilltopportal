const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User ID is required']
  },
  userInfo: {
    username: {
      type: String,
      required: true
    },
    email: {
      type: String,
      required: true
    },
    role: {
      type: String,
      required: true
    }
  },
  action: {
    type: String,
    required: [true, 'Action is required'],
    enum: [
      // Authentication actions
      'login',
      'logout',
      'failed_login',
      
      // User management actions
      'user_created',
      'user_updated',
      'user_deleted',
      'view_users',
      'view_user',
      'update_user',
      'delete_user',
      
      // Booking actions
      'booking_viewed',
      'booking_updated',
      'booking_created',
      'booking_cancelled',
      'view_bookings',
      'view_booking',
      
      // Payment actions
      'payment_confirmed',
      'payment_refunded',
      'payment_failed',
      
      // System actions
      'email_sent',
      'system_backup',
      'config_changed',
      'system_action'
    ]
  },
  resourceType: {
    type: String,
    enum: ['user', 'booking', 'payment', 'system'],
    required: true
  },
  resourceId: {
    type: String, // Can be booking ID, user ID, etc.
    required: function() {
      return ['user', 'booking', 'payment'].includes(this.resourceType);
    }
  },
  details: {
    type: mongoose.Schema.Types.Mixed, // Flexible object for action-specific details
    required: false
  },
  metadata: {
    ipAddress: String,
    userAgent: String,
    endpoint: String,
    method: String
  },
  success: {
    type: Boolean,
    required: true,
    default: true
  },
  errorMessage: {
    type: String
  }
}, {
  timestamps: true
});

// Indexes for performance and queries
auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ resourceType: 1, resourceId: 1 });
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ success: 1 });

// Static method to log an action
auditLogSchema.statics.logAction = async function({
  userId,
  userInfo,
  action,
  resourceType,
  resourceId,
  details = {},
  metadata = {},
  success = true,
  errorMessage = null
}) {
  try {
    const logEntry = new this({
      userId,
      userInfo,
      action,
      resourceType,
      resourceId,
      details,
      metadata,
      success,
      errorMessage
    });
    
    await logEntry.save();
    return logEntry;
  } catch (error) {
    console.error('Failed to create audit log:', error);
    // Don't throw error to prevent breaking the main operation
  }
};

// Static method to get recent activity
auditLogSchema.statics.getRecentActivity = function(limit = 50) {
  return this.find()
    .populate('userId', 'username email role')
    .sort({ createdAt: -1 })
    .limit(limit);
};

module.exports = mongoose.model('AuditLog', auditLogSchema);
