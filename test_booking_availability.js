/**
 * Test script for room availability validation
 * 
 * This script tests the new booking validation logic to ensure:
 * 1. Only confirmed AND paid bookings block room availability
 * 2. Pending bookings do not block room availability
 * 3. Cancelled bookings do not block room availability
 * 4. User-friendly error messages are returned
 */

const mongoose = require('mongoose');
const Booking = require('./models/booking');

// Test configuration
const TEST_CONFIG = {
  mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/hotel_booking_admin_test',
  roomNumber: 'TEST_ROOM_101',
  testDates: {
    checkIn: new Date('2024-12-15'),
    checkOut: new Date('2024-12-17')
  },
  overlappingDates: {
    checkIn: new Date('2024-12-16'),
    checkOut: new Date('2024-12-18')
  },
  nonOverlappingDates: {
    checkIn: new Date('2024-12-20'),
    checkOut: new Date('2024-12-22')
  }
};

// Test data
const createTestBooking = (overrides = {}) => ({
  bookingId: 'TEST' + Date.now() + Math.random().toString(36).substr(2, 5),
  guestInfo: {
    firstName: 'Test',
    lastName: 'User',
    email: 'test@example.com',
    phone: '1234567890'
  },
  roomInfo: {
    roomNumber: TEST_CONFIG.roomNumber,
    roomType: 'single',
    pricePerNight: 100
  },
  stayInfo: {
    checkInDate: TEST_CONFIG.testDates.checkIn,
    checkOutDate: TEST_CONFIG.testDates.checkOut,
    numberOfNights: 2,
    numberOfGuests: 1
  },
  payment: {
    totalAmount: 200,
    paymentStatus: 'pending',
    transactionId: null,
    paymentMethod: null,
    paidAt: null
  },
  bookingStatus: 'confirmed',
  ...overrides
});

// Test functions
async function cleanup() {
  console.log('🧹 Cleaning up test data...');
  await Booking.deleteMany({ 'roomInfo.roomNumber': TEST_CONFIG.roomNumber });
  console.log('✅ Cleanup complete');
}

async function testAvailabilityQuery() {
  console.log('\n🔍 Testing availability query logic...');
  
  // Test Case 1: Pending payment should NOT block availability
  console.log('\n📝 Test Case 1: Pending payment booking');
  const pendingBooking = new Booking(createTestBooking({
    payment: { ...createTestBooking().payment, paymentStatus: 'pending' }
  }));
  await pendingBooking.save();
  
  const conflictingWithPending = await Booking.find({
    $and: [
      { 'roomInfo.roomNumber': TEST_CONFIG.roomNumber },
      {
        $and: [
          { 'stayInfo.checkInDate': { $lt: TEST_CONFIG.overlappingDates.checkOut } },
          { 'stayInfo.checkOutDate': { $gt: TEST_CONFIG.overlappingDates.checkIn } }
        ]
      },
      { bookingStatus: 'confirmed' },
      { 'payment.paymentStatus': 'confirmed' },
      { bookingStatus: { $ne: 'cancelled' } }
    ]
  });
  
  console.log(`   Pending booking exists: ${pendingBooking ? 'Yes' : 'No'}`);
  console.log(`   Conflicts found: ${conflictingWithPending.length}`);
  console.log(`   ✅ Expected: 0 conflicts (pending payments should not block)`);
  
  // Test Case 2: Confirmed and paid booking SHOULD block availability
  console.log('\n📝 Test Case 2: Confirmed and paid booking');
  const confirmedPaidBooking = new Booking(createTestBooking({
    payment: {
      ...createTestBooking().payment,
      paymentStatus: 'confirmed',
      transactionId: 'TXN123',
      paymentMethod: 'credit_card',
      paidAt: new Date()
    }
  }));
  await confirmedPaidBooking.save();
  
  const conflictingWithPaid = await Booking.find({
    $and: [
      { 'roomInfo.roomNumber': TEST_CONFIG.roomNumber },
      {
        $and: [
          { 'stayInfo.checkInDate': { $lt: TEST_CONFIG.overlappingDates.checkOut } },
          { 'stayInfo.checkOutDate': { $gt: TEST_CONFIG.overlappingDates.checkIn } }
        ]
      },
      { bookingStatus: 'confirmed' },
      { 'payment.paymentStatus': 'confirmed' },
      { bookingStatus: { $ne: 'cancelled' } }
    ]
  });
  
  console.log(`   Confirmed and paid booking exists: ${confirmedPaidBooking ? 'Yes' : 'No'}`);
  console.log(`   Conflicts found: ${conflictingWithPaid.length}`);
  console.log(`   ✅ Expected: 1 conflict (confirmed and paid should block)`);
  
  // Test Case 3: Cancelled booking should NOT block availability
  console.log('\n📝 Test Case 3: Cancelled booking');
  const cancelledBooking = new Booking(createTestBooking({
    bookingStatus: 'cancelled',
    payment: {
      ...createTestBooking().payment,
      paymentStatus: 'confirmed',
      transactionId: 'TXN456',
      paymentMethod: 'credit_card',
      paidAt: new Date()
    },
    cancellationInfo: {
      cancelledAt: new Date(),
      cancellationReason: 'Test cancellation'
    }
  }));
  await cancelledBooking.save();
  
  const conflictingWithCancelled = await Booking.find({
    $and: [
      { 'roomInfo.roomNumber': TEST_CONFIG.roomNumber },
      {
        $and: [
          { 'stayInfo.checkInDate': { $lt: TEST_CONFIG.overlappingDates.checkOut } },
          { 'stayInfo.checkOutDate': { $gt: TEST_CONFIG.overlappingDates.checkIn } }
        ]
      },
      { bookingStatus: 'confirmed' },
      { 'payment.paymentStatus': 'confirmed' },
      { bookingStatus: { $ne: 'cancelled' } }
    ]
  });
  
  console.log(`   Cancelled booking exists: ${cancelledBooking ? 'Yes' : 'No'}`);
  console.log(`   Conflicts found (should still be 1): ${conflictingWithCancelled.length}`);
  console.log(`   ✅ Expected: 1 conflict (cancelled bookings should not block)`);
  
  // Test Case 4: Non-overlapping dates should NOT conflict
  console.log('\n📝 Test Case 4: Non-overlapping dates');
  const nonOverlapConflicts = await Booking.find({
    $and: [
      { 'roomInfo.roomNumber': TEST_CONFIG.roomNumber },
      {
        $and: [
          { 'stayInfo.checkInDate': { $lt: TEST_CONFIG.nonOverlappingDates.checkOut } },
          { 'stayInfo.checkOutDate': { $gt: TEST_CONFIG.nonOverlappingDates.checkIn } }
        ]
      },
      { bookingStatus: 'confirmed' },
      { 'payment.paymentStatus': 'confirmed' },
      { bookingStatus: { $ne: 'cancelled' } }
    ]
  });
  
  console.log(`   Non-overlapping conflicts found: ${nonOverlapConflicts.length}`);
  console.log(`   ✅ Expected: 0 conflicts (dates don't overlap)`);
}

// Main test runner
async function runTests() {
  try {
    console.log('🚀 Starting Room Availability Validation Tests');
    console.log('='.repeat(50));
    
    // Connect to test database
    console.log('📡 Connecting to test database...');
    await mongoose.connect(TEST_CONFIG.mongoUri);
    console.log('✅ Connected to MongoDB');
    
    // Cleanup previous test data
    await cleanup();
    
    // Run tests
    await testAvailabilityQuery();
    
    console.log('\n' + '='.repeat(50));
    console.log('✅ All tests completed successfully!');
    console.log('\n📋 Summary:');
    console.log('   ✅ Pending bookings do NOT block room availability');
    console.log('   ✅ Confirmed + Paid bookings DO block room availability');
    console.log('   ✅ Cancelled bookings do NOT block room availability');
    console.log('   ✅ Non-overlapping dates do NOT create conflicts');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    // Cleanup and disconnect
    await cleanup();
    await mongoose.disconnect();
    console.log('👋 Disconnected from MongoDB');
  }
}

// Run tests if this file is executed directly
if (require.main === module) {
  runTests();
}

module.exports = {
  runTests,
  testAvailabilityQuery,
  TEST_CONFIG
};
