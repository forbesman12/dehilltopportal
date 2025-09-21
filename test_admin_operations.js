/**
 * Test script for admin booking operations
 * Run this to test edit, cancel, and delete functions
 */

const axios = require('axios');

const API_BASE = 'http://localhost:5001/api';

// You'll need to replace this with an actual JWT token from your admin login
const TEST_TOKEN = 'your_jwt_token_here';

const testClient = axios.create({
  baseURL: API_BASE,
  headers: {
    'Authorization': `Bearer ${TEST_TOKEN}`,
    'Content-Type': 'application/json'
  }
});

async function testBookingOperations() {
  console.log('🧪 Testing Admin Booking Operations');
  console.log('=====================================');
  
  try {
    // Test 1: Get all bookings
    console.log('\n📋 Test 1: Fetching all bookings...');
    const bookingsResponse = await testClient.get('/bookings');
    const bookings = bookingsResponse.data.data || [];
    console.log(`✅ Found ${bookings.length} bookings`);
    
    if (bookings.length === 0) {
      console.log('❌ No bookings found to test with');
      return;
    }
    
    const testBooking = bookings[0];
    const bookingId = testBooking.bookingReference || testBooking.bookingId || testBooking._id;
    console.log(`🎯 Using booking ID: ${bookingId}`);
    
    // Test 2: Get specific booking
    console.log('\n📖 Test 2: Fetching specific booking...');
    const specificBookingResponse = await testClient.get(`/bookings/${bookingId}`);
    console.log('✅ Successfully fetched specific booking');
    
    // Test 3: Update booking (if not cancelled)
    if (testBooking.status !== 'cancelled' && testBooking.bookingStatus !== 'cancelled') {
      console.log('\n✏️  Test 3: Updating booking...');
      const updateData = {
        name: testBooking.name || 'Updated Name',
        surname: testBooking.surname || 'Updated Surname', 
        email: testBooking.email || 'updated@example.com',
        phone: testBooking.phone || '+1234567890',
        roomName: 'Updated Room Name',
        totalAmount: 999
      };
      
      const updateResponse = await testClient.put(`/bookings/${bookingId}`, updateData);
      console.log('✅ Successfully updated booking');
      console.log('Updated data:', updateResponse.data.message);
    } else {
      console.log('\n⚠️  Test 3: Skipping update (booking is cancelled)');
    }
    
    // Test 4: Cancel booking (if not already cancelled)
    if (testBooking.status !== 'cancelled' && testBooking.bookingStatus !== 'cancelled') {
      console.log('\n❌ Test 4: Cancelling booking...');
      const cancelData = {
        reason: 'Test cancellation from admin operations test'
      };
      
      const cancelResponse = await testClient.patch(`/bookings/${bookingId}/cancel`, cancelData);
      console.log('✅ Successfully cancelled booking');
      console.log('Cancel response:', cancelResponse.data.message);
    } else {
      console.log('\n⚠️  Test 4: Booking already cancelled');
    }
    
    // Test 5: Delete booking (use a different booking if available)
    if (bookings.length > 1) {
      const deleteBooking = bookings[1];
      const deleteBookingId = deleteBooking.bookingReference || deleteBooking.bookingId || deleteBooking._id;
      
      console.log(`\n🗑️  Test 5: Deleting booking ${deleteBookingId}...`);
      const deleteResponse = await testClient.delete(`/bookings/${deleteBookingId}`);
      console.log('✅ Successfully deleted booking');
      console.log('Delete response:', deleteResponse.data.message);
    } else {
      console.log('\n⚠️  Test 5: Skipping delete (not enough bookings)');
    }
    
    console.log('\n🎉 All tests completed successfully!');
    
  } catch (error) {
    console.error('\n❌ Test failed:', error.message);
    if (error.response) {
      console.error('Response status:', error.response.status);
      console.error('Response data:', error.response.data);
    }
    console.error('Stack trace:', error.stack);
  }
}

// Instructions for running the test
console.log(`
📝 INSTRUCTIONS:
1. Make sure your admin backend server is running on port 5001
2. Log in to your admin panel and get a JWT token from localStorage
3. Replace 'your_jwt_token_here' with your actual token
4. Run: node test_admin_operations.js

To get your JWT token:
1. Open your admin panel in browser
2. Open Developer Tools (F12)
3. Go to Application > Local Storage
4. Copy the value of 'authToken'
5. Paste it as TEST_TOKEN above
`);

if (TEST_TOKEN !== 'your_jwt_token_here') {
  testBookingOperations();
} else {
  console.log('\n⚠️  Please set a valid JWT token first!');
}
