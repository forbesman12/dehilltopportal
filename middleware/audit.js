const AuditLog = require('../models/AuditLog');

// Middleware to capture audit information
const auditMiddleware = (req, res, next) => {
  // Store original res.json method
  const originalJson = res.json;
  
  // Override res.json to capture response
  res.json = function(data) {
    // Log the action after response is sent
    setImmediate(async () => {
      if (req.user && res.statusCode >= 200 && res.statusCode < 500) {
        await logAction(req, res, data);
      }
    });
    
    // Call original res.json
    return originalJson.call(this, data);
  };
  
  next();
};

// Function to log actions
const logAction = async (req, res, responseData) => {
  try {
    const action = mapEndpointToAction(req.method, req.route?.path || req.path);
    const resourceType = getResourceType(req.path);
    const resourceId = getResourceId(req);
    
    const auditData = {
      userId: req.user.id,
      userInfo: {
        username: req.user.username,
        email: req.user.email,
        role: req.user.role
      },
      action,
      resourceType,
      resourceId,
      details: {
        method: req.method,
        endpoint: req.originalUrl,
        requestBody: sanitizeRequestBody(req.body),
        queryParams: req.query,
        responseStatus: res.statusCode,
        success: res.statusCode >= 200 && res.statusCode < 400
      },
      metadata: {
        ipAddress: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: res.statusCode >= 200 && res.statusCode < 400,
      errorMessage: res.statusCode >= 400 ? responseData?.message || 'Error occurred' : null
    };

    await AuditLog.logAction(auditData);
  } catch (error) {
    console.error('Audit logging failed:', error);
    // Don't break the main request flow
  }
};

// Map HTTP method and endpoint to action
const mapEndpointToAction = (method, path) => {
  const routes = {
    'GET:/': 'booking_viewed',
    'PUT:/confirm-payment': 'payment_confirmed',
    'PUT:/cancel': 'booking_cancelled',
    'PUT:/:id': 'booking_updated',
    'DELETE:/:id': 'booking_cancelled'
  };
  
  // Check if it's a user route
  if (path && path.includes('/users')) {
    switch (method) {
      case 'GET': return 'user_viewed';
      case 'POST': return 'user_created';
      case 'PUT': return 'user_updated';
      case 'DELETE': return 'user_deleted';
      default: return 'user_action';
    }
  }
  
  // Check if it's a booking route
  if (path && path.includes('/bookings')) {
    const key = `${method}:${path}`;
    return routes[key] || 'booking_viewed';
  }
  
  return 'system_action';
};

// Get resource type from path
const getResourceType = (path) => {
  if (path.includes('/bookings')) return 'booking';
  if (path.includes('/users')) return 'user';
  if (path.includes('/auth')) return 'system';
  return 'system';
};

// Extract resource ID from request
const getResourceId = (req) => {
  // Try to get ID from URL params
  if (req.params?.id) {
    return req.params.id;
  }
  
  // Try to get booking ID from request body
  if (req.body?.bookingId) {
    return req.body.bookingId;
  }
  
  // Try to get user ID from request body
  if (req.body?.userId) {
    return req.body.userId;
  }
  
  return null;
};

// Sanitize request body to remove sensitive information
const sanitizeRequestBody = (body) => {
  if (!body || typeof body !== 'object') return body;
  
  const sanitized = { ...body };
  
  // Remove sensitive fields
  const sensitiveFields = ['password', 'token', 'creditCard', 'cvv'];
  sensitiveFields.forEach(field => {
    if (sanitized[field]) {
      sanitized[field] = '[REDACTED]';
    }
  });
  
  return sanitized;
};

// Function to manually log specific actions (for use in routes)
const logSpecificAction = async ({
  userId,
  userInfo,
  action,
  resourceType,
  resourceId,
  details = {},
  req = null
}) => {
  try {
    const auditData = {
      userId,
      userInfo,
      action,
      resourceType,
      resourceId,
      details,
      metadata: req ? {
        ipAddress: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      } : {},
      success: true
    };
    
    await AuditLog.logAction(auditData);
  } catch (error) {
    console.error('Manual audit logging failed:', error);
  }
};

module.exports = auditMiddleware;
module.exports.logSpecificAction = logSpecificAction;
