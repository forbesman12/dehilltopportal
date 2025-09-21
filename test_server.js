const express = require('express');
require('dotenv').config();

const app = express();

app.use(express.json());

// Test basic routes first
app.get('/health', (req, res) => {
  res.json({ status: 'OK', message: 'Minimal server working' });
});

// Try loading auth routes
try {
  console.log('Loading auth routes...');
  app.use('/api/auth', require('./routes/auth'));
  console.log('✅ Auth routes loaded');
} catch (error) {
  console.error('❌ Auth routes failed:', error.message);
}

// Try loading booking routes
try {
  console.log('Loading booking routes...');
  app.use('/api/bookings', require('./routes/bookings'));
  console.log('✅ Booking routes loaded');
} catch (error) {
  console.error('❌ Booking routes failed:', error.message);
}

// Try loading user routes
try {
  console.log('Loading user routes...');
  app.use('/api/users', require('./routes/users'));
  console.log('✅ User routes loaded');
} catch (error) {
  console.error('❌ User routes failed:', error.message);
}

const PORT = 5001; // Use different port for testing

app.listen(PORT, () => {
  console.log(`🧪 Test server running on port ${PORT}`);
}).on('error', (error) => {
  console.error('❌ Server startup failed:', error.message);
});
