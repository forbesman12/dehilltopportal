const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const bcrypt = require('bcryptjs');

async function run() {
  try {
    const mongoUri = process.env.MONGO_URI;
    if (!mongoUri) {
      console.error('MONGO_URI is not set in environment');
      process.exit(1);
    }

    await mongoose.connect(mongoUri, {
      // Removed deprecated options: useNewUrlParser, useUnifiedTopology
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });

    // Hardcoded admin credentials
    const adminEmail = 'admin@example.com';
    const adminUsername = 'admin';
    const adminPassword = 'Admin@1234';
    const adminFirstName = 'System';
    const adminLastName = 'Admin';

    // Hash password before upsert
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(adminPassword, salt);

    const adminData = {
      username: adminUsername,
      email: adminEmail,
      password: hashedPassword,
      firstName: adminFirstName,
      lastName: adminLastName,
      role: 'admin',
    };

    const admin = await User.findOneAndUpdate(
      { email: adminEmail },
      adminData,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Fetch the admin user from DB to verify
    const dbAdmin = await User.findOne({ email: adminEmail });
    if (dbAdmin) {
      console.log('Seed admin in DB:');
      console.log({
        username: dbAdmin.username,
        email: dbAdmin.email,
        role: dbAdmin.role,
        id: dbAdmin._id
      });
    } else {
      console.error('Admin user not found in DB after upsert!');
    }
    console.log('IMPORTANT: Login with email admin@example.com and password Admin@1234. Change the password after first login.');
    process.exit(0);
  } catch (err) {
    console.error('Failed to seed admin:', err);
    process.exit(1);
  }
}

run();

