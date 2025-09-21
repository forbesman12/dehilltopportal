/**
 * Diagnostic script to identify booking schema and server issues
 * Run this to troubleshoot admin operations
 */

const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

async function diagnoseBooksings() {
  console.log('🔍 Booking System Diagnostics');
  console.log('===============================');
  
  try {
    // Connect to MongoDB
    console.log('\n🔗 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ Connected to MongoDB:', process.env.MONGO_URI);
    
    // Get direct access to the bookings collection
    const db = mongoose.connection.db;
    const bookingsCollection = db.collection('bookings');
    
    // Count total bookings
    const totalBookings = await bookingsCollection.countDocuments();
    console.log(`📊 Total bookings in database: ${totalBookings}`);
    
    if (totalBookings === 0) {
      console.log('❌ No bookings found in database');
      return;
    }
    
    // Sample a few bookings to analyze schema
    console.log('\n🔬 Analyzing booking schemas...');
    const sampleBookings = await bookingsCollection.find({}).limit(3).toArray();
    
    sampleBookings.forEach((booking, index) => {
      console.log(`\n📋 Booking ${index + 1} (ID: ${booking._id}):`);
      
      // Detect schema type
      const hasGuestInfo = booking.guestInfo !== undefined;
      const hasRoomInfo = booking.roomInfo !== undefined;
      const hasPaymentNested = booking.payment !== undefined;
      const hasFlatFields = booking.name !== undefined || booking.email !== undefined;
      
      if (hasGuestInfo && hasRoomInfo && hasPaymentNested) {
        console.log('   📘 Schema Type: ADMIN (Nested Structure)');
        console.log('   👤 Guest:', booking.guestInfo?.firstName, booking.guestInfo?.lastName);
        console.log('   📧 Email:', booking.guestInfo?.email);
        console.log('   🏠 Room:', booking.roomInfo?.roomNumber);
        console.log('   💰 Amount:', booking.payment?.totalAmount);
        console.log('   📅 Status:', booking.bookingStatus);
      } else if (hasFlatFields) {
        console.log('   📗 Schema Type: CLIENT (Flat Structure)');
        console.log('   👤 Guest:', booking.name, booking.surname);
        console.log('   📧 Email:', booking.email);
        console.log('   🏠 Room:', booking.roomName);
        console.log('   💰 Amount:', booking.totalAmount);
        console.log('   📅 Status:', booking.status);
        console.log('   🔖 Reference:', booking.bookingReference);
      } else {
        console.log('   ❓ Schema Type: UNKNOWN/MIXED');
      }
      
      // Show all top-level fields
      console.log('   🗂️  Fields:', Object.keys(booking).join(', '));
    });
    
    // Check for mixed schemas
    const clientSchemaCount = await bookingsCollection.countDocuments({ name: { $exists: true } });
    const adminSchemaCount = await bookingsCollection.countDocuments({ 'guestInfo.firstName': { $exists: true } });
    
    console.log('\n📊 Schema Distribution:');
    console.log(`   📗 Client Schema: ${clientSchemaCount} bookings`);
    console.log(`   📘 Admin Schema: ${adminSchemaCount} bookings`);
    console.log(`   ❓ Other/Unknown: ${totalBookings - clientSchemaCount - adminSchemaCount} bookings`);
    
    if (clientSchemaCount > 0 && adminSchemaCount > 0) {
      console.log('   ⚠️  MIXED SCHEMAS DETECTED - This may cause issues');
    }
    
    // Check server status
    console.log('\n🖥️  Server Status Check:');
    const axios = require('axios');
    
    try {
      const healthResponse = await axios.get('http://localhost:5001/health');
      console.log('✅ Admin Backend Server: RUNNING');
      console.log('   📊 Uptime:', Math.round(healthResponse.data.uptime), 'seconds');
    } catch (error) {
      console.log('❌ Admin Backend Server: NOT RESPONDING');
      console.log('   Make sure server is running on port 5001');
    }
    
    // Check environment variables
    console.log('\n🔧 Environment Configuration:');
    console.log('   📊 NODE_ENV:', process.env.NODE_ENV || 'not set');
    console.log('   🔗 MONGO_URI:', process.env.MONGO_URI ? 'configured' : 'not set');
    console.log('   🔑 JWT_SECRET:', process.env.JWT_SECRET ? 'configured' : 'not set');
    console.log('   📧 EMAIL_USER:', process.env.EMAIL_USER || 'not set');
    
    console.log('\n✅ Diagnostics completed');
    
    // Provide recommendations
    console.log('\n💡 Recommendations:');
    if (clientSchemaCount > 0 && adminSchemaCount > 0) {
      console.log('   🔧 Consider migrating all bookings to a single schema format');
    }
    console.log('   📝 Test admin operations using the test_admin_operations.js script');
    console.log('   🔍 Check server logs for any error details');
    
  } catch (error) {
    console.error('❌ Diagnostic failed:', error.message);
    console.error('Stack trace:', error.stack);
  } finally {
    await mongoose.disconnect();
  }
}

diagnoseBooksings();
