const nodemailer = require('nodemailer');

class EmailService {
  constructor() {
    this.transporter = null;
    this.initialized = false;
    // Initialize immediately - no lazy loading
    this.initializeTransporter();
  }

  // Public method to initialize the email service (deprecated - auto-initialized in constructor)
  initialize() {
    console.warn('EmailService.initialize() is deprecated - service is now auto-initialized');
    return this.initialized;
  }

  initializeTransporter() {
    try {
      // Debug: Log environment variables with more detail
      console.log('🔍 Email Service Debug:');
      console.log('  EMAIL_USER type:', typeof process.env.EMAIL_USER);
      console.log('  EMAIL_USER value:', process.env.EMAIL_USER ? `"${process.env.EMAIL_USER}"` : 'NOT SET OR EMPTY');
      console.log('  EMAIL_USER length:', process.env.EMAIL_USER ? process.env.EMAIL_USER.length : 0);
      console.log('  EMAIL_PASS type:', typeof process.env.EMAIL_PASS);
      console.log('  EMAIL_PASS set:', process.env.EMAIL_PASS ? `YES (${process.env.EMAIL_PASS.length} chars)` : 'NOT SET OR EMPTY');
      console.log('  EMAIL_SERVICE:', process.env.EMAIL_SERVICE || 'gmail (default)');
      
      // Check if email credentials are configured with better validation
      const emailUser = process.env.EMAIL_USER?.trim();
      const emailPass = process.env.EMAIL_PASS?.trim();
      
      if (!emailUser || !emailPass || emailUser === '' || emailPass === '') {
        console.log('⚠️  Email service not configured - EMAIL_USER or EMAIL_PASS missing or empty');
        console.log('    EMAIL_USER valid:', !!emailUser);
        console.log('    EMAIL_PASS valid:', !!emailPass);
        this.initialized = false;
        return false;
      }

      this.transporter = nodemailer.createTransport({
        service: process.env.EMAIL_SERVICE || 'gmail',
        host: process.env.EMAIL_HOST || 'smtp.gmail.com',
        port: parseInt(process.env.EMAIL_PORT) || 587,
        secure: false, // true for 465, false for other ports
        family: 4, // Force IPv4 to avoid IPv6 issues
        connectionTimeout: 60000, // 60 seconds
        greetingTimeout: 30000, // 30 seconds
        socketTimeout: 60000, // 60 seconds
        auth: {
          user: emailUser,
          pass: emailPass
        },
        // Additional Gmail specific options
        tls: {
          rejectUnauthorized: false // Allow self-signed certificates in development
        }
      });

      this.initialized = true;
      console.log('✅ Email service initialized successfully with configuration:');
      console.log(`   - Service: ${process.env.EMAIL_SERVICE || 'gmail'}`);
      console.log(`   - Host: ${process.env.EMAIL_HOST || 'smtp.gmail.com'}`);
      console.log(`   - Port: ${parseInt(process.env.EMAIL_PORT) || 587}`);
      console.log(`   - User: ${emailUser}`);
      return true;
    } catch (error) {
      console.error('❌ Email service initialization failed:', error.message);
      console.error('   Full error:', error);
      this.initialized = false;
      return false;
    }
  }

  // Send email with error handling
  async sendEmail(to, subject, htmlContent, textContent = '') {
    try {
      // Check if email service is properly initialized
      if (!this.initialized) {
        console.warn(`⚠️  Email service not configured - Cannot send email to ${to}`);
        return { 
          success: false, 
          error: 'Email service not initialized',
          recipient: to 
        };
      }

      const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: to,
        subject: subject,
        html: htmlContent,
        text: textContent
      };

      const result = await this.transporter.sendMail(mailOptions);
      console.log(`📧 Email sent successfully to ${to}:`, result.messageId);
      
      return { 
        success: true, 
        messageId: result.messageId,
        recipient: to 
      };
    } catch (error) {
      console.error(`❌ Failed to send email to ${to}:`, error.message);
      
      // Log specific error types for debugging
      if (error.code === 'EHOSTUNREACH') {
        console.error('❌ Network connectivity issue - Check internet connection and DNS');
      } else if (error.code === 'EAUTH') {
        console.error('❌ Email authentication failed - Check EMAIL_USER and EMAIL_PASS');
      } else if (error.code === 'ECONNECTION') {
        console.error('❌ Connection failed - SMTP server may be down');
      }
      
      return { 
        success: false, 
        error: error.message,
        code: error.code,
        recipient: to 
      };
    }
  }
  
  // Graceful email sending - doesn't throw errors
  async sendEmailGracefully(to, subject, htmlContent, textContent = '') {
    const result = await this.sendEmail(to, subject, htmlContent, textContent);
    
    if (!result.success) {
      console.warn(`⚠️  Email delivery failed for ${to}, but continuing operation`);
    }
    
    return result;
  }

  // Send welcome email for new admin/staff accounts
  async sendWelcomeEmail(user, tempPassword = null) {
    const subject = `Welcome to Hotel Admin Panel - ${user.firstName} ${user.lastName}`;
    
    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Welcome to Hotel Admin Panel</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: #2c3e50; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background: #f9f9f9; }
          .user-details { background: white; padding: 20px; margin: 20px 0; border-radius: 5px; }
          .footer { text-align: center; padding: 20px; color: #666; font-size: 12px; }
          .highlight { color: #e74c3c; font-weight: bold; }
          .role-badge { background: ${user.role === 'admin' ? '#27ae60' : '#3498db'}; color: white; padding: 5px 10px; border-radius: 3px; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>🏨 Welcome to Hotel Admin Panel</h1>
          </div>
          
          <div class="content">
            <h2>Hello ${user.firstName} ${user.lastName},</h2>
            
            <p>Welcome to the Hotel Booking Admin Panel! Your account has been successfully created.</p>
            
            <div class="user-details">
              <h3>👤 Account Details</h3>
              <p><strong>Name:</strong> ${user.firstName} ${user.lastName}</p>
              <p><strong>Username:</strong> ${user.username}</p>
              <p><strong>Email:</strong> ${user.email}</p>
              <p><strong>Role:</strong> <span class="role-badge">${user.role.toUpperCase()}</span></p>
              <p><strong>Account Created:</strong> ${new Date().toLocaleString()}</p>
            </div>
            
            ${tempPassword ? `
            <div class="user-details">
              <h3>🔐 Login Credentials</h3>
              <p><strong>Temporary Password:</strong> <span class="highlight">${tempPassword}</span></p>
              <p><strong>⚠️ Important:</strong> Please change your password after your first login for security.</p>
            </div>
            ` : ''}
            
            <div class="user-details">
              <h3>🎯 Your Permissions</h3>
              ${user.role === 'admin' ? `
                <ul>
                  <li>✅ Full access to all bookings</li>
                  <li>✅ Confirm and cancel payments</li>
                  <li>✅ Edit booking details</li>
                  <li>✅ Manage staff accounts</li>
                  <li>✅ View audit logs</li>
                  <li>✅ Create new admin/staff accounts</li>
                </ul>
              ` : `
                <ul>
                  <li>✅ View all bookings</li>
                  <li>✅ Confirm and cancel payments</li>
                  <li>❌ Edit booking details (admin only)</li>
                  <li>❌ Manage user accounts (admin only)</li>
                  <li>❌ Create new accounts (admin only)</li>
                </ul>
              `}
            </div>
            
            <div class="user-details">
              <h3>🚀 Getting Started</h3>
              <ol>
                <li>Log in to the admin panel at: <strong>http://localhost:3000</strong></li>
                <li>Use your email and ${tempPassword ? 'temporary ' : ''}password to sign in</li>
                <li>Explore the booking management system</li>
                ${tempPassword ? '<li>Change your password in account settings</li>' : ''}
              </ol>
            </div>
            
            <p>If you have any questions or need assistance, please contact your administrator.</p>
            
            <p>Best regards,<br>Hotel Admin Team</p>
          </div>
          
          <div class="footer">
            <p>This is an automated email. Please do not reply to this message.</p>
            <p>© 2025 Hotel Booking Admin System. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return await this.sendEmail(user.email, subject, htmlContent);
  }

  // Send payment confirmation email
  async sendPaymentConfirmationEmail(booking, adminUser, transactionId) {
    const subject = `🎉 Payment Confirmed - Your Stay is Secured!`;
    
    // Calculate stay duration
    const checkInDate = new Date(booking.checkIn);
    const checkOutDate = new Date(booking.checkOut);
    const stayDuration = Math.ceil((checkOutDate - checkInDate) / (1000 * 60 * 60 * 24));
    
    // Format dates nicely
    const formatDate = (date) => {
      return new Date(date).toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      });
    };
    
    const formatTime = (date) => {
      return new Date(date).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    };
    
    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Payment Confirmation</title>
        <style>
          @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
          
          * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
          }
          
          body {
            font-family: 'Inter', Arial, sans-serif;
            line-height: 1.6;
            color: #374151;
            background-color: #f9fafb;
          }
          
          .email-container {
            max-width: 600px;
            margin: 0 auto;
            background-color: #ffffff;
            box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
          }
          
          .header {
            background: linear-gradient(135deg, #10b981 0%, #059669 100%);
            padding: 40px 30px;
            text-align: center;
            position: relative;
            overflow: hidden;
          }
          
          .header::before {
            content: '';
            position: absolute;
            top: -50%;
            left: -50%;
            width: 200%;
            height: 200%;
            background: url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><pattern id="grain" width="100" height="100" patternUnits="userSpaceOnUse"><circle cx="50" cy="50" r="1" fill="%23ffffff" fill-opacity="0.1"/></pattern></defs><rect width="100" height="100" fill="url(%23grain)"/></svg>') repeat;
            opacity: 0.3;
          }
          
          .header-content {
            position: relative;
            z-index: 1;
          }
          
          .header h1 {
            color: #ffffff;
            font-size: 28px;
            font-weight: 700;
            margin-bottom: 8px;
            text-shadow: 0 2px 4px rgba(0,0,0,0.1);
          }
          
          .header .subtitle {
            color: #d1fae5;
            font-size: 16px;
            font-weight: 500;
          }
          
          .success-badge {
            background: #ffffff;
            color: #059669;
            padding: 12px 24px;
            border-radius: 50px;
            font-weight: 600;
            font-size: 14px;
            margin: 20px auto 0;
            display: inline-block;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
          }
          
          .content {
            padding: 40px 30px;
          }
          
          .greeting {
            font-size: 20px;
            font-weight: 600;
            color: #1f2937;
            margin-bottom: 20px;
          }
          
          .success-message {
            background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%);
            border-left: 4px solid #10b981;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 30px;
          }
          
          .success-message p {
            color: #065f46;
            font-weight: 500;
            margin-bottom: 8px;
          }
          
          .success-message .highlight {
            color: #047857;
            font-weight: 600;
          }
          
          .booking-card {
            background: #ffffff;
            border: 2px solid #e5e7eb;
            border-radius: 12px;
            overflow: hidden;
            margin-bottom: 30px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.05);
          }
          
          .card-header {
            background: #f9fafb;
            padding: 20px 25px;
            border-bottom: 1px solid #e5e7eb;
          }
          
          .card-header h3 {
            color: #1f2937;
            font-size: 18px;
            font-weight: 600;
            margin: 0;
          }
          
          .card-body {
            padding: 25px;
          }
          
          .detail-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 20px;
            margin-bottom: 20px;
          }
          
          .detail-item {
            padding: 16px;
            background: #f8fafc;
            border-radius: 8px;
            border: 1px solid #e2e8f0;
          }
          
          .detail-label {
            font-size: 12px;
            font-weight: 500;
            color: #6b7280;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin-bottom: 4px;
          }
          
          .detail-value {
            font-size: 16px;
            font-weight: 600;
            color: #1f2937;
          }
          
          .detail-value.large {
            font-size: 18px;
          }
          
          .detail-value.success {
            color: #059669;
          }
          
          .full-width {
            grid-column: 1 / -1;
          }
          
          .next-steps {
            background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%);
            border-radius: 12px;
            padding: 25px;
            margin-bottom: 30px;
            border: 1px solid #bfdbfe;
          }
          
          .next-steps h3 {
            color: #1e40af;
            font-size: 18px;
            font-weight: 600;
            margin-bottom: 16px;
            display: flex;
            align-items: center;
          }
          
          .next-steps ul {
            list-style: none;
            padding: 0;
          }
          
          .next-steps li {
            padding: 8px 0;
            color: #1e40af;
            font-weight: 500;
            position: relative;
            padding-left: 24px;
          }
          
          .next-steps li::before {
            content: '✓';
            position: absolute;
            left: 0;
            color: #059669;
            font-weight: 700;
          }
          
          .important-info {
            background: #fef3c7;
            border: 1px solid #f59e0b;
            border-radius: 8px;
            padding: 20px;
            margin-bottom: 30px;
          }
          
          .important-info h4 {
            color: #92400e;
            font-weight: 600;
            margin-bottom: 12px;
            display: flex;
            align-items: center;
          }
          
          .important-info p {
            color: #92400e;
            margin: 8px 0;
          }
          
          .contact-section {
            background: #f8fafc;
            border-radius: 12px;
            padding: 25px;
            text-align: center;
            margin-bottom: 30px;
            border: 1px solid #e2e8f0;
          }
          
          .contact-section h3 {
            color: #1f2937;
            font-weight: 600;
            margin-bottom: 16px;
          }
          
          .contact-details {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 16px;
            margin-top: 16px;
          }
          
          .contact-item {
            text-align: center;
          }
          
          .contact-item .icon {
            font-size: 24px;
            margin-bottom: 8px;
          }
          
          .contact-item .label {
            font-size: 12px;
            color: #6b7280;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin-bottom: 4px;
          }
          
          .contact-item .value {
            font-weight: 600;
            color: #1f2937;
          }
          
          .footer {
            background: #1f2937;
            padding: 30px;
            text-align: center;
          }
          
          .footer p {
            color: #9ca3af;
            font-size: 14px;
            margin: 4px 0;
          }
          
          .footer .brand {
            color: #ffffff;
            font-weight: 600;
            font-size: 16px;
            margin-bottom: 8px;
          }
          
          @media only screen and (max-width: 600px) {
            .email-container {
              margin: 0;
              width: 100%;
            }
            
            .header,
            .content,
            .footer {
              padding-left: 20px;
              padding-right: 20px;
            }
            
            .detail-grid {
              grid-template-columns: 1fr;
              gap: 12px;
            }
            
            .contact-details {
              grid-template-columns: 1fr;
            }
          }
        </style>
      </head>
      <body>
        <div class="email-container">
          <div class="header">
            <div class="header-content">
              <h1>🎉 Payment Confirmed!</h1>
              <p class="subtitle">Your booking has been secured successfully</p>
              <div class="success-badge">✓ PAYMENT VERIFIED</div>
            </div>
          </div>
          
          <div class="content">
            <div class="greeting">
              Dear ${booking.name} ${booking.surname},
            </div>
            
            <div class="success-message">
              <p>🎉 <span class="highlight">Fantastic news!</span> Your payment has been successfully processed and verified.</p>
              <p>Your room reservation is now <span class="highlight">100% confirmed</span> and we're excited to welcome you!</p>
            </div>
            
            <div class="booking-card">
              <div class="card-header">
                <h3>📋 Your Booking Summary</h3>
              </div>
              <div class="card-body">
                <div class="detail-grid">
                  <div class="detail-item">
                    <div class="detail-label">Booking Reference</div>
                    <div class="detail-value">${booking.bookingReference || booking._id.toString().slice(-8)}</div>
                  </div>
                  
                  <div class="detail-item">
                    <div class="detail-label">Room Type</div>
                    <div class="detail-value">${booking.roomName}</div>
                  </div>
                  
                  <div class="detail-item">
                    <div class="detail-label">Check-in</div>
                    <div class="detail-value">${formatDate(booking.checkIn)}</div>
                    <div style="font-size: 14px; color: #6b7280; margin-top: 2px;">from 3:00 PM</div>
                  </div>
                  
                  <div class="detail-item">
                    <div class="detail-label">Check-out</div>
                    <div class="detail-value">${formatDate(booking.checkOut)}</div>
                    <div style="font-size: 14px; color: #6b7280; margin-top: 2px;">by 11:00 AM</div>
                  </div>
                  
                  <div class="detail-item">
                    <div class="detail-label">Duration</div>
                    <div class="detail-value">${stayDuration} night${stayDuration > 1 ? 's' : ''}</div>
                  </div>
                  
                  <div class="detail-item">
                    <div class="detail-label">Total Amount</div>
                    <div class="detail-value large success">₦${booking.totalAmount?.toLocaleString()}</div>
                  </div>
                  
                  <div class="detail-item full-width">
                    <div class="detail-label">Payment Status</div>
                    <div class="detail-value success">✅ CONFIRMED & PAID</div>
                    <div style="font-size: 14px; color: #6b7280; margin-top: 4px;">
                      Transaction ID: ${transactionId}<br>
                      Processed on: ${new Date().toLocaleDateString()} at ${formatTime(new Date())}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            
            <div class="next-steps">
              <h3>🎯 What's Next?</h3>
              <ul>
                <li>Save this email as your booking confirmation</li>
                <li>Arrive at the hotel after 3:00 PM on your check-in date</li>
                <li>Present a valid ID and this confirmation at reception</li>
                <li>Check-out is by 11:00 AM on your departure date</li>
                <li>Contact us if you need any special arrangements</li>
              </ul>
            </div>
            
            <div class="important-info">
              <h4>⚠️ Important Reminders</h4>
              <p><strong>Cancellation Policy:</strong> Changes or cancellations must be made at least 24 hours in advance.</p>
              <p><strong>Check-in Requirements:</strong> Please bring a valid government-issued photo ID.</p>
              <p><strong>Contact Information:</strong> Keep this booking reference handy: <strong>${booking.bookingReference || booking._id.toString().slice(-8)}</strong></p>
            </div>
            
            <div class="contact-section">
              <h3>Need Help? We're Here for You!</h3>
              <p>Our team is available 24/7 to assist you with any questions or requests.</p>
              
              <div class="contact-details">
                <div class="contact-item">
                  <div class="icon">📞</div>
                  <div class="label">Phone</div>
                  <div class="value">+234 (0) 123 456 7890</div>
                </div>
                
                <div class="contact-item">
                  <div class="icon">📧</div>
                  <div class="label">Email</div>
                  <div class="value">reservations@hotel.com</div>
                </div>
                
                <div class="contact-item">
                  <div class="icon">💬</div>
                  <div class="label">WhatsApp</div>
                  <div class="value">+234 (0) 123 456 7890</div>
                </div>
              </div>
            </div>
            
            <div style="text-align: center; padding: 20px 0;">
              <p style="color: #1f2937; font-size: 16px; margin-bottom: 8px;">
                Thank you for choosing us for your stay!
              </p>
              <p style="color: #6b7280; font-size: 14px;">
                We can't wait to welcome you and provide you with an exceptional experience.
              </p>
            </div>
            
            <div style="text-align: center; margin-top: 30px;">
              <p style="color: #1f2937; font-weight: 600; margin-bottom: 4px;">Warm regards,</p>
              <p style="color: #059669; font-weight: 600; font-size: 16px;">The Hotel Team</p>
              <p style="color: #6b7280; font-size: 12px; margin-top: 8px;">
                Confirmed by: ${adminUser.firstName} ${adminUser.lastName} • ${new Date().toLocaleDateString()}
              </p>
            </div>
          </div>
          
          <div class="footer">
            <p class="brand">🏨 Premium Hotel Booking System</p>
            <p>This is an automated confirmation email. Please save this for your records.</p>
            <p>© ${new Date().getFullYear()} Hotel Booking System. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return await this.sendEmail(booking.email, subject, htmlContent);
  }

  // Send booking cancellation email
  async sendCancellationEmail(booking, adminUser, reason = '') {
    const subject = `Booking Cancelled - ${booking._id}`;
    
    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Booking Cancellation</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: #e74c3c; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background: #f9f9f9; }
          .booking-details { background: white; padding: 20px; margin: 20px 0; border-radius: 5px; }
          .footer { text-align: center; padding: 20px; color: #666; font-size: 12px; }
          .warning { background: #f8d7da; color: #721c24; padding: 15px; border-radius: 5px; margin: 10px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>❌ Booking Cancelled</h1>
          </div>
          
          <div class="content">
            <h2>Dear ${booking.name} ${booking.surname},</h2>
            
            <div class="warning">
              <strong>Notice:</strong> Your booking has been cancelled.
            </div>
            
            <div class="booking-details">
              <h3>📋 Cancelled Booking Details</h3>
              <p><strong>Booking ID:</strong> ${booking._id}</p>
              <p><strong>Room:</strong> ${booking.roomName}</p>
              <p><strong>Check-in:</strong> ${new Date(booking.checkIn).toLocaleDateString()}</p>
              <p><strong>Check-out:</strong> ${new Date(booking.checkOut).toLocaleDateString()}</p>
              <p><strong>Total Amount:</strong> '${booking.totalAmount?.toLocaleString()}'</p>
              <p><strong>Cancelled by:</strong> ${adminUser.firstName} ${adminUser.lastName}</p>
              <p><strong>Cancellation Date:</strong> ${new Date().toLocaleString()}</p>
              ${reason ? `<p><strong>Reason:</strong> ${reason}</p>` : ''}
            </div>
            
            <p>If you have any questions about this cancellation, please contact us.</p>
            
            <p>Best regards,<br>Hotel Team</p>
          </div>
          
          <div class="footer">
            <p>This is an automated email. Please do not reply to this message.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return await this.sendEmail(booking.email, subject, htmlContent);
  }

  // Send password reset notification email
  async sendPasswordResetEmail(user, adminUser, tempPassword) {
    const subject = `🔐 Password Reset - Hotel Admin Panel`;
    
    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Password Reset Notification</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: #f39c12; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background: #f9f9f9; }
          .user-details { background: white; padding: 20px; margin: 20px 0; border-radius: 5px; }
          .footer { text-align: center; padding: 20px; color: #666; font-size: 12px; }
          .highlight { color: #e74c3c; font-weight: bold; }
          .warning { background: #fff3cd; color: #856404; padding: 15px; border-radius: 5px; margin: 15px 0; border-left: 4px solid #ffc107; }
          .security-notice { background: #d1ecf1; color: #0c5460; padding: 15px; border-radius: 5px; margin: 15px 0; border-left: 4px solid #17a2b8; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>🔐 Password Reset</h1>
          </div>
          
          <div class="content">
            <h2>Hello ${user.firstName} ${user.lastName},</h2>
            
            <div class="warning">
              <strong>⚠️ Password Reset Notice:</strong> Your password has been reset by an administrator.
            </div>
            
            <p>Your account password has been reset by <strong>${adminUser.firstName} ${adminUser.lastName}</strong> on ${new Date().toLocaleString()}.</p>
            
            <div class="user-details">
              <h3>🔑 New Login Credentials</h3>
              <p><strong>Email:</strong> ${user.email}</p>
              <p><strong>New Temporary Password:</strong> <span class="highlight">${tempPassword}</span></p>
              <p><strong>Reset Date:</strong> ${new Date().toLocaleString()}</p>
              <p><strong>Reset By:</strong> ${adminUser.firstName} ${adminUser.lastName} (${adminUser.role})</p>
            </div>
            
            <div class="security-notice">
              <h3>🛡️ Security Requirements</h3>
              <ul>
                <li><strong>Immediate Action Required:</strong> You must change this temporary password on your next login</li>
                <li><strong>Login URL:</strong> <a href="http://localhost:3000">http://localhost:3000</a></li>
                <li><strong>This is mandatory</strong> - you cannot use the system until you set a new password</li>
              </ul>
            </div>
            
            <div class="user-details">
              <h3>📋 Next Steps</h3>
              <ol>
                <li>Log in using your email and the temporary password above</li>
                <li>You will be prompted to create a new password immediately</li>
                <li>Choose a strong password that meets our security requirements</li>
                <li>Keep your new password secure and do not share it</li>
              </ol>
            </div>
            
            <div class="warning">
              <p><strong>Important:</strong> If you did not request this password reset or believe this was done in error, please contact your administrator immediately.</p>
            </div>
            
            <p>Best regards,<br>Hotel Admin Team</p>
          </div>
          
          <div class="footer">
            <p>This is an automated security notification. Please do not reply to this message.</p>
            <p>© 2025 Hotel Booking Admin System. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return await this.sendEmail(user.email, subject, htmlContent);
  }

  // Test email configuration
  async testEmailConfig() {
    try {
      // Check if service is initialized
      if (!this.initialized) {
        return { success: false, error: 'Email service not initialized - check environment variables' };
      }

      await this.transporter.verify();
      return { success: true, message: 'Email configuration is valid' };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  // Get email service status
  getEmailStatus() {
    return {
      initialized: this.initialized,
      configured: !!this.transporter,
      service: process.env.EMAIL_SERVICE || 'gmail',
      user: process.env.EMAIL_USER || 'Not configured',
      host: process.env.EMAIL_HOST || 'smtp.gmail.com',
      port: parseInt(process.env.EMAIL_PORT) || 587
    };
  }
}

module.exports = new EmailService();
