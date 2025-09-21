# WARP.md

This file provides guidance to WARP (warp.dev) when working with code in this repository.

## Overview

This is a Node.js/Express.js backend for a hotel booking administration system. It provides a REST API for managing hotel bookings, users, and administrative functions with comprehensive audit logging and email notifications.

## Technology Stack

- **Backend**: Node.js with Express.js
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: JWT tokens with bcrypt password hashing
- **Email**: Nodemailer with Gmail SMTP
- **Security**: Helmet, CORS, express-rate-limit, express-validator
- **Architecture**: RESTful API with role-based access control (admin/staff)

## Development Commands

### Server Management
```bash
# Start production server
npm start

# Start development server with auto-reload
npm run dev

# Test placeholder (not implemented)
npm test
```

### Environment Setup
```bash
# Copy and configure environment variables
cp .env.example .env

# Install dependencies
npm install

# Seed initial admin user (run once)
node scripts/seedAdmin.js
```

### Database Operations
```bash
# Connect to MongoDB (requires MONGO_URI in .env)
# Database connection is handled automatically on server start

# Check database connection via health endpoint
curl http://localhost:5000/health
```

### Testing & Debugging
```bash
# Test email service (requires admin JWT token)
curl -H "Authorization: Bearer YOUR_JWT_TOKEN" http://localhost:5000/api/test/email

# Test audit logging (requires admin JWT token)  
curl -H "Authorization: Bearer YOUR_JWT_TOKEN" http://localhost:5000/api/test/audit

# Run all system tests (requires admin JWT token)
curl -H "Authorization: Bearer YOUR_JWT_TOKEN" http://localhost:5000/api/test/all
```

## Architecture Overview

### Core Components

**Authentication & Authorization**
- JWT-based authentication with role-based access control
- Two roles: `admin` (full access) and `staff` (limited access)
- Middleware: `auth.js` (token verification), `role.js` (permission checking)
- Rate limiting on auth endpoints (5 requests per 15 minutes)

**Data Models**
- `User`: Admin/staff accounts with role-based permissions
- `Booking`: Hotel reservations with guest info, room details, payment tracking
- `AuditLog`: Comprehensive activity logging for compliance and debugging

**Core Services**
- `EmailService`: Automated emails for welcomes, payment confirmations, cancellations
- Database connection handled via `Config/db.js`
- Audit middleware for automatic activity logging

### API Structure

**Authentication Routes** (`/api/auth/`)
- `POST /login` - User authentication (rate limited)
- `POST /signup` - Admin-only user creation
- `GET /profile` - Current user profile
- `POST /logout` - Session termination (audit logged)
- `PUT /change-password` - Secure password updates

**Booking Routes** (`/api/bookings/`)
- Full CRUD operations for hotel bookings
- Payment status management (confirm/refund)
- Guest information and room assignment tracking

**User Routes** (`/api/users/`)
- Admin-only user management
- Staff account creation and deactivation
- User listing and profile management

**Test Routes** (`/api/test/`)
- Email service testing and diagnostics
- Audit log validation
- System health checks

### Security Features

**Request Security**
- Helmet.js for security headers
- CORS configuration for frontend integration
- Request size limits (10MB)
- IPv4-only email connections to avoid network issues

**Data Validation**
- express-validator for request validation
- Mongoose schema validation with custom rules
- Password complexity requirements (8+ chars, mixed case, numbers, symbols)

**Audit Trail**
- Comprehensive logging of all user actions
- IP address and user agent tracking
- Success/failure status for all operations
- Automated audit log creation via middleware

## Environment Configuration

### Required Variables
```env
# Database
MONGO_URI=mongodb://localhost:27017/hotel_admin

# JWT Configuration  
JWT_SECRET=your-super-secret-jwt-key
JWT_EXPIRE=24h

# Email Service (Gmail)
EMAIL_SERVICE=gmail
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USER=your-email@gmail.com
EMAIL_PASS=your-app-password
EMAIL_FROM=Hotel Admin <your-email@gmail.com>

# Server Configuration
PORT=5000
NODE_ENV=development
FRONTEND_URL=http://localhost:3000

# Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100
```

## Key Business Logic

### Payment Processing Flow
1. Bookings start with `payment.paymentStatus: 'pending'`
2. Admin confirms payment → status becomes `'confirmed'` → email sent to guest
3. Payment failures logged and can be retried
4. Refund calculations based on cancellation timing (48h/24h rules)

### User Management
- Only admins can create new users (admin or staff)
- Staff users require a `createdBy` reference to admin
- User deactivation via `isActive: false` (soft delete)
- Password changes require current password verification

### Audit Logging Strategy
- Every significant action automatically logged via middleware
- Actions categorized: authentication, user management, booking operations, system events
- Flexible `details` field for action-specific data
- Query-optimized indexes for performance

## Common Patterns

### Error Handling
```javascript
// Global error handler covers:
// - Mongoose validation errors
// - Duplicate key errors (11000)
// - JWT token errors
// - CORS violations
// - Development vs production error messages
```

### Authentication Flow
```javascript
// Middleware chain: verifyToken → restrictTo(roles) → route handler
// Adds req.user object with id, username, email, role, firstName, lastName
```

### Audit Logging
```javascript
// Automatic via middleware or manual via logSpecificAction()
// Captures: userId, action, resourceType, resourceId, details, metadata
```

## Deployment Notes

### Production Considerations
- Set `NODE_ENV=production` to limit error message exposure
- Configure proper CORS origins for your frontend domain
- Use strong JWT_SECRET (recommended: 64+ character random string)
- Set up email service with app-specific passwords for Gmail
- Monitor audit logs for security events

### Health Monitoring
- Health check endpoint at `/health` returns server status, uptime, environment
- Email service status available via test endpoints
- Database connectivity checked automatically on startup

## Troubleshooting

### Email Issues
- Check `EMAIL_USER` and `EMAIL_PASS` configuration
- Verify Gmail app password (not regular password)
- Review email service logs in server output
- Use test endpoints to diagnose email connectivity

### Authentication Problems
- Verify JWT_SECRET is properly set
- Check token format: `Authorization: Bearer <token>`
- Confirm user account is active (`isActive: true`)
- Review audit logs for failed login attempts

### Database Connection
- Ensure MongoDB is running and accessible
- Verify MONGO_URI format and credentials
- Check network connectivity if using remote MongoDB
- Monitor server startup logs for connection status
