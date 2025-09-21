const express = require('express');
const { body, validationResult } = require('express-validator');
const Booking = require('../models/booking');
const AuditLog = require('../models/AuditLog');
const { verifyToken } = require('../middleware/auth');
const { restrictTo } = require('../middleware/role');
const emailService = require('../services/emailService');

const router = express.Router();

// All booking routes require authentication
router.use(verifyToken);

// Create new booking (admin and staff can create)
router.post('/', [
  body('guestInfo.firstName').notEmpty().withMessage('Guest first name is required'),
  body('guestInfo.lastName').notEmpty().withMessage('Guest last name is required'),
  body('guestInfo.email').isEmail().withMessage('Valid email is required'),
  body('guestInfo.phone').notEmpty().withMessage('Phone number is required'),
  body('roomInfo.roomNumber').notEmpty().withMessage('Room number is required'),
  body('roomInfo.roomType').isIn(['single', 'double', 'suite', 'deluxe']).withMessage('Invalid room type'),
  body('roomInfo.pricePerNight').isNumeric().withMessage('Price per night must be a number'),
  body('stayInfo.checkInDate').isISO8601().withMessage('Valid check-in date is required'),
  body('stayInfo.checkOutDate').isISO8601().withMessage('Valid check-out date is required'),
  body('stayInfo.numberOfGuests').isInt({ min: 1, max: 10 }).withMessage('Number of guests must be between 1 and 10'),
  body('payment.totalAmount').isNumeric().withMessage('Total amount must be a number')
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

    const bookingData = req.body;
    
    // Check for room availability - only check for confirmed AND paid bookings
    const checkInDate = new Date(bookingData.stayInfo?.checkInDate || bookingData.checkIn);
    const checkOutDate = new Date(bookingData.stayInfo?.checkOutDate || bookingData.checkOut);
    const roomNumber = bookingData.roomInfo?.roomNumber || bookingData.roomId?.toString() || bookingData.roomName;
    
    if (roomNumber) {
      console.log(`Checking room availability for room: ${roomNumber}, dates: ${checkInDate.toDateString()} to ${checkOutDate.toDateString()}`);
      
      // Query for conflicting bookings - only confirmed and paid bookings count
      const conflictingBookings = await Booking.find({
        $and: [
          {
            $or: [
              // Admin schema structure
              { 'roomInfo.roomNumber': roomNumber },
              // Client schema structure - match by roomName or roomId
              { 'roomName': roomNumber },
              { 'roomId': parseInt(roomNumber) || roomNumber }
            ]
          },
          {
            $or: [
              // Admin schema date structure
              {
                $and: [
                  { 'stayInfo.checkInDate': { $lt: checkOutDate } },
                  { 'stayInfo.checkOutDate': { $gt: checkInDate } }
                ]
              },
              // Client schema date structure
              {
                $and: [
                  { checkIn: { $lt: checkOutDate } },
                  { checkOut: { $gt: checkInDate } }
                ]
              }
            ]
          },
          // Only check confirmed bookings
          {
            $or: [
              { bookingStatus: 'confirmed' },
              { status: 'Confirmed' }
            ]
          },
          // Only check paid bookings
          {
            $or: [
              { 'payment.paymentStatus': 'confirmed' },
              { status: 'Confirmed' } // In client schema, 'Confirmed' status means paid
            ]
          },
          // Exclude cancelled bookings
          {
            $and: [
              { bookingStatus: { $ne: 'cancelled' } },
              { status: { $ne: 'cancelled' } }
            ]
          }
        ]
      });
      
      console.log(`Found ${conflictingBookings.length} conflicting confirmed and paid bookings`);
      
      if (conflictingBookings.length > 0) {
        const conflictDetails = conflictingBookings.map(booking => {
          const guestName = booking.name ? `${booking.name} ${booking.surname}` : 
                           `${booking.guestInfo?.firstName} ${booking.guestInfo?.lastName}`;
          const bookingCheckIn = booking.checkIn || booking.stayInfo?.checkInDate;
          const bookingCheckOut = booking.checkOut || booking.stayInfo?.checkOutDate;
          
          return {
            bookingId: booking.bookingId || booking.bookingReference,
            guest: guestName,
            checkIn: bookingCheckIn,
            checkOut: bookingCheckOut
          };
        });
        
        console.log('Conflicting booking details:', conflictDetails);
        
        return res.status(409).json({
          success: false,
          message: 'This room is already booked and paid for these dates.',
          error: 'ROOM_UNAVAILABLE',
          details: {
            requestedRoom: roomNumber,
            requestedDates: {
              checkIn: checkInDate,
              checkOut: checkOutDate
            },
            conflictingBookings: conflictDetails
          }
        });
      }
    }
    
    // Generate unique booking ID
    const bookingId = 'HB' + Date.now() + Math.random().toString(36).substr(2, 5).toUpperCase();
    
    // Create booking object
    const newBooking = new Booking({
      bookingId,
      guestInfo: bookingData.guestInfo,
      roomInfo: bookingData.roomInfo,
      stayInfo: {
        ...bookingData.stayInfo,
        checkInDate: new Date(bookingData.stayInfo.checkInDate),
        checkOutDate: new Date(bookingData.stayInfo.checkOutDate)
      },
      payment: {
        ...bookingData.payment,
        paymentStatus: bookingData.payment.paymentStatus || 'pending'
      },
      bookingStatus: bookingData.bookingStatus || 'confirmed',
      specialRequests: bookingData.specialRequests || '',
      lastModifiedBy: req.user.id
    });

    // Save booking
    const savedBooking = await newBooking.save();

    // Log the action
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'booking_created',
      resourceType: 'booking',
      resourceId: savedBooking._id.toString(),
      details: {
        bookingId: savedBooking.bookingId,
        guestInfo: savedBooking.guestInfo,
        totalAmount: savedBooking.payment.totalAmount,
        checkInDate: savedBooking.stayInfo.checkInDate,
        checkOutDate: savedBooking.stayInfo.checkOutDate
      },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });

    // Send booking confirmation email (optional)
    try {
      if (emailService.sendBookingConfirmationEmail) {
        await emailService.sendBookingConfirmationEmail(savedBooking);
        console.log(`📧 Booking confirmation email sent to ${savedBooking.guestInfo.email}`);
      }
    } catch (emailError) {
      console.error('❌ Failed to send booking confirmation email:', emailError);
    }

    res.status(201).json({
      success: true,
      data: savedBooking,
      message: 'Booking created successfully'
    });

  } catch (error) {
    console.error('Error creating booking:', error);
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'booking_created',
      resourceType: 'booking',
      resourceId: null,
      details: { error: error.message, bookingData: req.body },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: false,
      errorMessage: error.message
    });

    res.status(500).json({
      success: false,
      message: 'Failed to create booking'
    });
  }
});

// Get all bookings (admin and staff can view)
router.get('/', async (req, res) => {
  try {
    const { 
      status, 
      paymentStatus, 
      roomId,
      email,
      name,
      fromDate,
      toDate,
      page = 1, 
      limit = 10, 
      sortBy = 'createdAt', 
      sortOrder = 'desc', 
      month 
    } = req.query;
    
    let query = {};
    
    // Build query conditions array for proper AND logic
    const conditions = [];
    
    // Payment Status filtering (Pending Payment vs Confirmed)
    if (paymentStatus) {
      if (paymentStatus === 'pending') {
        conditions.push({
          $or: [
            {
              $and: [
                { 'payment.paymentStatus': 'pending' }, // Admin schema
                { 'payment.paymentStatus': { $ne: 'cancelled' } } // Exclude cancelled
              ]
            },
            {
              $and: [
                { status: 'Pending Payment' }, // Client schema
                { status: { $ne: 'Cancelled' } } // Exclude cancelled
              ]
            }
          ]
        });
      } else if (paymentStatus === 'confirmed') {
        conditions.push({
          $or: [
            {
              $and: [
                { 'payment.paymentStatus': 'confirmed' }, // Admin schema
                { bookingStatus: { $ne: 'cancelled' } } // Exclude cancelled bookings
              ]
            },
            {
              $and: [
                { status: 'Confirmed' }, // Client schema
                { status: { $ne: 'Cancelled' } } // Exclude cancelled
              ]
            }
          ]
        });
      } else if (paymentStatus === 'cancelled') {
        conditions.push({
          $or: [
            { 'payment.paymentStatus': 'cancelled' }, // Admin schema
            {
              $and: [
                { status: 'Cancelled' }, // Client schema
                { refundStatus: { $ne: 'refunded' } } // Exclude refunded ones
              ]
            }
          ]
        });
      } else if (paymentStatus === 'refunded') {
        conditions.push({
          $or: [
            { 'payment.paymentStatus': 'refunded' }, // Admin schema
            {
              $and: [
                { status: 'Cancelled' }, // Client schema
                { refundStatus: 'refunded' } // Only refunded ones
              ]
            }
          ]
        });
      }
    }
    
    // Booking Status filtering (confirmed, cancelled, completed, etc.)
    if (status) {
      if (status === 'confirmed') {
        conditions.push({
          $or: [
            { bookingStatus: 'confirmed' }, // Admin schema
            { status: 'Confirmed' } // Client schema (for bookings, this means both confirmed AND paid)
          ]
        });
      } else if (status === 'cancelled') {
        conditions.push({
          $or: [
            { bookingStatus: 'cancelled' }, // Admin schema
            { status: 'Cancelled' } // Client schema
          ]
        });
      } else if (status === 'completed') {
        conditions.push({
          $or: [
            { bookingStatus: 'completed' }, // Admin schema
            { status: 'Completed' } // Client schema
          ]
        });
      } else if (status === 'no-show') {
        conditions.push({
          $or: [
            { bookingStatus: 'no-show' }, // Admin schema
            { status: 'No Show' } // Client schema
          ]
        });
      }
    }
    
    // Room filtering
    if (roomId) {
      conditions.push({
        $or: [
          { 'roomInfo.roomNumber': roomId }, // Admin schema
          { roomId: parseInt(roomId) || roomId }, // Client schema - numeric
          { roomName: roomId } // Client schema - string
        ]
      });
    }
    
    // Email filtering
    if (email) {
      conditions.push({
        $or: [
          { 'guestInfo.email': { $regex: email, $options: 'i' } }, // Admin schema
          { email: { $regex: email, $options: 'i' } } // Client schema
        ]
      });
    }
    
    // Name filtering (guest name search)
    if (name) {
      conditions.push({
        $or: [
          // Admin schema - search in nested guestInfo fields
          { 'guestInfo.firstName': { $regex: name, $options: 'i' } },
          { 'guestInfo.lastName': { $regex: name, $options: 'i' } },
          // Client schema - search in flat fields
          { 'name': { $regex: name, $options: 'i' } },
          { 'surname': { $regex: name, $options: 'i' } }
        ]
      });
    }
    
    // Date range filtering
    if (fromDate || toDate) {
      const dateFilter = {};
      if (fromDate) dateFilter.$gte = new Date(fromDate);
      if (toDate) dateFilter.$lte = new Date(toDate);
      
      conditions.push({
        $or: [
          { 'stayInfo.checkInDate': dateFilter }, // Admin schema
          { checkIn: dateFilter } // Client schema
        ]
      });
    }
    
    // Combine all conditions
    if (conditions.length > 0) {
      query.$and = conditions;
    }
    
    // Month filtering for calendar view
    if (month) {
      const [year, monthNum] = month.split('-');
      if (year && monthNum) {
        const startDate = new Date(parseInt(year), parseInt(monthNum) - 1, 1);
        const endDate = new Date(parseInt(year), parseInt(monthNum), 0, 23, 59, 59);
        
        console.log(`Monthly filter applied: ${month}, Date range: ${startDate.toISOString()} to ${endDate.toISOString()}`);
        
        // Query for bookings that overlap with the month - handle both schemas
        const monthQuery = {
          $or: [
            // Client schema overlaps
            {
              $and: [
                { checkIn: { $exists: true } },
                {
                  $or: [
                    { checkIn: { $gte: startDate, $lte: endDate } },
                    { checkOut: { $gte: startDate, $lte: endDate } },
                    { $and: [{ checkIn: { $lte: startDate } }, { checkOut: { $gte: endDate } }] }
                  ]
                }
              ]
            },
            // Admin schema overlaps
            {
              $and: [
                { 'stayInfo.checkInDate': { $exists: true } },
                {
                  $or: [
                    { 'stayInfo.checkInDate': { $gte: startDate, $lte: endDate } },
                    { 'stayInfo.checkOutDate': { $gte: startDate, $lte: endDate } },
                    { $and: [{ 'stayInfo.checkInDate': { $lte: startDate } }, { 'stayInfo.checkOutDate': { $gte: endDate } }] }
                  ]
                }
              ]
            }
          ]
        };
        
        // Add month query to conditions
        conditions.push(monthQuery);
        query.$and = conditions;
      }
    }
    
    const options = {
      page: parseInt(page),
      limit: parseInt(limit),
      sort: { [sortBy]: sortOrder === 'desc' ? -1 : 1 }
    };
    
    // For monthly calendar view, get all bookings without pagination
    let bookings;
    if (month) {
      bookings = await Booking.find(query)
        .sort(options.sort)
        .exec();
    } else {
      bookings = await Booking.find(query)
        .sort(options.sort)
        .skip((options.page - 1) * options.limit)
        .limit(options.limit)
        .exec();
    }
    
    const total = await Booking.countDocuments(query);
    
    // Transform all bookings to work with frontend - use raw MongoDB queries to avoid schema conflicts
    const transformedBookings = [];
    
    for (const booking of bookings) {
      try {
        // Get raw booking data directly from MongoDB to avoid schema conflicts
        const rawBooking = await Booking.collection.findOne({ _id: booking._id });
        
        // Safety check for rawBooking
        if (!rawBooking) {
          console.warn(`Warning: Could not find raw booking data for ID: ${booking._id}`);
          continue;
        }
        
        if (rawBooking) {
          // Check if this has client schema (flat) or admin schema (nested)
          const isClientSchema = rawBooking.name && rawBooking.surname;
          
          if (isClientSchema) {
            // Client schema - flat structure
            const checkInDate = new Date(rawBooking.checkIn);
            const checkOutDate = new Date(rawBooking.checkOut);
            const validCheckIn = !isNaN(checkInDate) ? checkInDate : new Date();
            const validCheckOut = !isNaN(checkOutDate) ? checkOutDate : new Date(Date.now() + 86400000);
            
            transformedBookings.push({
              _id: rawBooking._id,
              bookingId: rawBooking.bookingReference || rawBooking._id.toString().slice(-8),
              bookingReference: rawBooking.bookingReference,
              
              // Guest information
              guestName: `${rawBooking.name} ${rawBooking.surname}`,
              customerName: `${rawBooking.name} ${rawBooking.surname}`,
              guestEmail: rawBooking.email,
              email: rawBooking.email,
              guestPhone: rawBooking.phone,
              phone: rawBooking.phone,
              
              // Room information
              roomName: rawBooking.roomName,
              roomType: rawBooking.roomName,
              roomNumber: rawBooking.roomId?.toString() || 'N/A',
              
              // Stay information
              checkInDate: validCheckIn,
              checkIn: validCheckIn,
              checkOutDate: validCheckOut,
              checkOut: validCheckOut,
              numberOfNights: Math.ceil((validCheckOut - validCheckIn) / (1000 * 60 * 60 * 24)) || 1,
              numberOfGuests: 1,
              guests: 1,
              
              // Payment information
              totalAmount: rawBooking.totalAmount,
              amount: rawBooking.totalAmount,
              paymentStatus: rawBooking.status === 'Cancelled' && rawBooking.refundStatus === 'refunded' ? 'refunded' :
                            rawBooking.status === 'Cancelled' ? 'cancelled' :
                            rawBooking.status === 'Confirmed' ? 'confirmed' : 'pending',
              transactionId: rawBooking.paymentVerification?.paymentReference,
              paymentMethod: rawBooking.paymentMethod === 'reserve' ? 'bank_transfer' : rawBooking.paymentMethod,
              paidAt: rawBooking.paymentVerification?.verifiedAt,
              
              // Booking status
              status: rawBooking.status === 'Confirmed' ? 'confirmed' : 
                     rawBooking.status === 'Pending Payment' ? 'pending' : 
                     rawBooking.status === 'Cancelled' ? 'cancelled' : 
                     rawBooking.status === 'Payment Failed' ? 'failed' : 'pending',
              bookingStatus: rawBooking.status === 'Confirmed' ? 'confirmed' : 
                            rawBooking.status === 'Pending Payment' ? 'pending' : 
                            rawBooking.status === 'Cancelled' ? 'cancelled' : 
                            rawBooking.status === 'Payment Failed' ? 'failed' : 'pending',
              specialRequests: rawBooking.specialRequest || '',
              adminNotes: rawBooking.paymentVerification?.verificationNotes || '',
              
              // Timestamps
              createdAt: rawBooking.createdAt,
              updatedAt: rawBooking.updatedAt,
              bookingDate: rawBooking.createdAt
            });
          } else {
            // Admin schema - nested structure (fallback)
            transformedBookings.push({
              _id: rawBooking._id,
              bookingId: rawBooking.bookingId,
              guestName: `${rawBooking.guestInfo?.firstName || 'Unknown'} ${rawBooking.guestInfo?.lastName || 'Guest'}`,
              customerName: `${rawBooking.guestInfo?.firstName || 'Unknown'} ${rawBooking.guestInfo?.lastName || 'Guest'}`,
              guestEmail: rawBooking.guestInfo?.email || 'No email',
              email: rawBooking.guestInfo?.email || 'No email',
              guestPhone: rawBooking.guestInfo?.phone || 'No phone',
              phone: rawBooking.guestInfo?.phone || 'No phone',
              roomName: `${rawBooking.roomInfo?.roomType || 'Unknown'} - Room ${rawBooking.roomInfo?.roomNumber || 'N/A'}`,
              roomType: rawBooking.roomInfo?.roomType || 'Unknown',
              roomNumber: rawBooking.roomInfo?.roomNumber || 'N/A',
              checkInDate: rawBooking.stayInfo?.checkInDate || new Date(),
              checkIn: rawBooking.stayInfo?.checkInDate || new Date(),
              checkOutDate: rawBooking.stayInfo?.checkOutDate || new Date(),
              checkOut: rawBooking.stayInfo?.checkOutDate || new Date(),
              totalAmount: rawBooking.payment?.totalAmount || 0,
              amount: rawBooking.payment?.totalAmount || 0,
              paymentStatus: rawBooking.payment?.paymentStatus || 'pending',
              status: rawBooking.bookingStatus || 'pending',
              bookingStatus: rawBooking.bookingStatus || 'pending',
              createdAt: rawBooking.createdAt,
              updatedAt: rawBooking.updatedAt,
              bookingDate: rawBooking.createdAt
            });
          }
        }
      } catch (err) {
        console.error('Error transforming booking:', err);
        // Fallback for problematic bookings
        transformedBookings.push({
          _id: booking._id,
          bookingId: booking._id.toString().slice(-8),
          guestName: 'Error loading data',
          customerName: 'Error loading data',
          email: 'N/A',
          roomName: 'N/A',
          totalAmount: 0,
          paymentStatus: 'unknown',
          status: 'unknown',
          createdAt: booking.createdAt || new Date()
        });
      }
    }
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'view_bookings',
      resourceType: 'booking',
      resourceId: 'bookings_list',
      details: { 
        query,
        bookingsCount: bookings.length,
        totalBookings: total,
        pagination: options
      },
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
      data: transformedBookings,
      pagination: {
        current: options.page,
        pages: Math.ceil(total / options.limit),
        total: total,
        hasNext: options.page * options.limit < total,
        hasPrev: options.page > 1
      }
    });
  } catch (error) {
    console.error('Error fetching bookings:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch bookings'
    });
  }
});

// Get booking by ID (admin and staff can view)
router.get('/:id', async (req, res) => {
  try {
    const bookingId = req.params.id;
    console.log('Fetching booking with ID:', bookingId);
    
    let booking;
    
    // Smart booking lookup: try business reference first, then ObjectId as fallback
    // First try by bookingReference
    booking = await Booking.collection.findOne({ bookingReference: bookingId });
    console.log('Found booking by reference:', !!booking);
    
    // If not found by reference and the ID looks like a valid ObjectId, try ObjectId lookup
    if (!booking && require('mongoose').Types.ObjectId.isValid(bookingId)) {
      console.log('Trying ObjectId lookup as fallback');
      try {
        booking = await Booking.findById(bookingId);
        console.log('Found booking by ObjectId:', !!booking);
      } catch (objectIdError) {
        console.warn('ObjectId lookup failed:', objectIdError.message);
      }
    }
    
    if (!booking) {
      console.error('Booking not found with ID:', bookingId);
      return res.status(404).json({
        success: false,
        message: `Booking not found with ID: ${bookingId}`
      });
    }
    
    console.log('Found booking for view:', { _id: booking._id, bookingReference: booking.bookingReference });
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'view_booking',
      resourceType: 'booking',
      resourceId: booking.bookingReference || booking._id?.toString() || req.params.id,
      details: { bookingData: booking.toObject ? booking.toObject() : booking },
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
      data: booking
    });
  } catch (error) {
    console.error('Error fetching booking:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch booking'
    });
  }
});

// Confirm payment (admin and staff can confirm)
router.patch('/:id/confirm-payment', [
  body('transactionId').notEmpty().withMessage('Transaction ID is required'),
  body('notes').optional().isLength({ max: 500 }).withMessage('Notes cannot exceed 500 characters')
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
    
    const { transactionId, notes } = req.body;
    const bookingId = req.params.id;
    
    console.log('Payment confirmation request for booking ID:', bookingId);
    
    // Use raw MongoDB query to avoid schema conflicts between admin and client backends
    const mongoose = require('mongoose');
    
    // Smart booking lookup: try business reference first, then ObjectId as fallback
    let bookingDoc;
    
    // First, try to find by business reference (bookingReference field)
    bookingDoc = await Booking.collection.findOne({ bookingReference: bookingId });
    console.log('Found booking by reference:', !!bookingDoc);
    
    // If not found by reference and the ID looks like a valid ObjectId, try ObjectId lookup
    if (!bookingDoc && mongoose.Types.ObjectId.isValid(bookingId)) {
      console.log('Trying ObjectId lookup as fallback');
      try {
        bookingDoc = await Booking.collection.findOne({ _id: new mongoose.Types.ObjectId(bookingId) });
        console.log('Found booking by ObjectId:', !!bookingDoc);
      } catch (objectIdError) {
        console.warn('ObjectId conversion failed:', objectIdError.message);
      }
    }
    
    if (!bookingDoc) {
      console.error('Booking not found with ID:', bookingId);
      return res.status(404).json({
        success: false,
        message: `Booking not found with ID: ${bookingId}`
      });
    }
    
    console.log('Found booking:', { _id: bookingDoc._id, bookingReference: bookingDoc.bookingReference });
    
    // STRICT VALIDATION: Check if provided transaction ID matches the booking reference
    const expectedReference = bookingDoc.bookingReference;
    if (!expectedReference) {
      return res.status(400).json({
        success: false,
        message: 'Booking reference not found for this booking'
      });
    }
    
    if (transactionId !== expectedReference) {
      return res.status(400).json({
        success: false,
        message: `Invalid booking reference. Expected: ${expectedReference}, but received: ${transactionId}`
      });
    }
    
    // Check current payment status
    const currentPaymentStatus = bookingDoc.status === 'Confirmed' ? 'confirmed' : 'pending';
    
    if (currentPaymentStatus === 'confirmed') {
      return res.status(400).json({
        success: false,
        message: 'Payment is already confirmed'
      });
    }
    
    const originalStatus = currentPaymentStatus;
    
    // Update booking directly in MongoDB using raw operations for client schema
    const updateFields = {
      status: 'Confirmed',
      'payment.paymentStatus': 'confirmed',
      'paymentVerification.paymentReference': transactionId,
      'paymentVerification.verifiedBy': req.user.id,
      'paymentVerification.verifiedAt': new Date(),
      updatedAt: new Date()
    };
    
    if (notes) {
      updateFields['paymentVerification.verificationNotes'] = notes;
    }
    
    // Update using the actual booking's MongoDB _id (not the input parameter)
    const result = await Booking.collection.updateOne(
      { _id: bookingDoc._id },
      { $set: updateFields }
    );
    
    console.log('Update result:', { modifiedCount: result.modifiedCount, matchedCount: result.matchedCount });
    
    if (result.modifiedCount === 0) {
      return res.status(500).json({
        success: false,
        message: 'Failed to update booking payment status'
      });
    }
    
    // Get updated booking for response using the actual booking's _id
    const updatedBooking = await Booking.collection.findOne({ _id: bookingDoc._id });
    console.log('Retrieved updated booking:', { _id: updatedBooking?._id, status: updatedBooking?.status });
    
    // Log the action using the booking's reference for audit trail
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'payment_confirmed',
      resourceType: 'booking',
      resourceId: bookingDoc.bookingReference || bookingDoc._id.toString(),
      details: {
        originalStatus,
        newStatus: 'Confirmed',
        transactionId,
        notes,
        bookingInfo: {
          guestName: `${updatedBooking.name} ${updatedBooking.surname}`,
          email: updatedBooking.email,
          roomName: updatedBooking.roomName,
          totalAmount: updatedBooking.totalAmount
        }
      },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });
    
    // Send confirmation email
    try {
      // Create a booking-like object for email service
      const bookingForEmail = {
        name: updatedBooking.name,
        surname: updatedBooking.surname,
        email: updatedBooking.email,
        roomName: updatedBooking.roomName,
        totalAmount: updatedBooking.totalAmount,
        checkIn: updatedBooking.checkIn,
        checkOut: updatedBooking.checkOut,
        bookingReference: updatedBooking.bookingReference,
        _id: updatedBooking._id
      };
      
      console.log('📧 Attempting to send payment confirmation email...');
      console.log('Booking data for email:', {
        email: bookingForEmail.email,
        name: `${bookingForEmail.name} ${bookingForEmail.surname}`,
        roomName: bookingForEmail.roomName,
        bookingReference: bookingForEmail.bookingReference
      });
      console.log('Admin user data:', {
        firstName: req.user.firstName,
        lastName: req.user.lastName,
        email: req.user.email
      });
      
      const emailResult = await emailService.sendPaymentConfirmationEmail(bookingForEmail, req.user, transactionId);
      
      if (emailResult && emailResult.success) {
        console.log(`✅ Payment confirmation email sent successfully to ${updatedBooking.email}`);
        console.log('Email result:', emailResult);
      } else {
        console.error(`❌ Email sending failed for ${updatedBooking.email}:`, emailResult);
      }
    } catch (emailError) {
      console.error('❌ Failed to send confirmation email - Full error details:');
      console.error('Error message:', emailError.message);
      console.error('Error code:', emailError.code);
      console.error('Error stack:', emailError.stack);
      console.error('Full error object:', emailError);
    }
    
    res.status(200).json({
      success: true,
      data: updatedBooking,
      message: 'Payment confirmed successfully'
    });
  } catch (error) {
    console.error('Error confirming payment:', error);
    console.error('Stack trace:', error.stack);
    
    // Log the failed payment confirmation attempt
    try {
      await AuditLog.logAction({
        userId: req.user.id,
        userInfo: req.user,
        action: 'payment_confirmed',
        resourceType: 'booking',
        resourceId: req.params.id,
        details: { 
          error: error.message,
          errorStack: error.stack,
          requestBody: req.body,
          bookingId: req.params.id
        },
        metadata: {
          ipAddress: req.ip,
          userAgent: req.get('User-Agent'),
          endpoint: req.originalUrl,
          method: req.method
        },
        success: false,
        errorMessage: error.message
      });
    } catch (auditError) {
      console.error('Failed to log audit for payment confirmation error:', auditError);
    }
    
    // Provide specific error message based on error type
    let errorMessage = 'Failed to confirm payment';
    let statusCode = 500;
    
    if (error.message && error.message.includes('not found')) {
      errorMessage = 'Booking not found';
      statusCode = 404;
    } else if (error.message && error.message.includes('Invalid booking reference')) {
      errorMessage = error.message;
      statusCode = 400;
    } else if (error.name === 'ValidationError') {
      errorMessage = 'Validation error: ' + error.message;
      statusCode = 400;
    }
    
    res.status(statusCode).json({
      success: false,
      message: errorMessage,
      ...(process.env.NODE_ENV === 'development' && { error: error.message })
    });
  }
});

// Cancel booking (admin and staff can cancel)
router.patch('/:id/cancel', [
  body('reason').optional().isLength({ max: 500 }).withMessage('Reason cannot exceed 500 characters')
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
    
    const { reason } = req.body;
    const bookingId = req.params.id;
    
    // Use raw MongoDB operations to handle schema differences
    const mongoose = require('mongoose');
    let bookingDoc;
    
    // Smart booking lookup: try business reference first, then ObjectId
    bookingDoc = await Booking.collection.findOne({ bookingReference: bookingId });
    if (!bookingDoc && mongoose.Types.ObjectId.isValid(bookingId)) {
      bookingDoc = await Booking.collection.findOne({ _id: new mongoose.Types.ObjectId(bookingId) });
    }
    
    if (!bookingDoc) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }
    
    // Check current status
    const currentStatus = bookingDoc.status || bookingDoc.bookingStatus;
    if (currentStatus === 'cancelled' || currentStatus === 'Cancelled') {
      return res.status(400).json({
        success: false,
        message: 'Booking is already cancelled'
      });
    }
    
    // Determine payment status for cancellation logic
    const isClientSchema = bookingDoc.name !== undefined;
    let currentPaymentStatus;
    let bookingStatusForLogic;
    
    if (isClientSchema) {
      // Client schema: status field determines both booking and payment status
      bookingStatusForLogic = bookingDoc.status;
      currentPaymentStatus = bookingDoc.status === 'Confirmed' ? 'paid' : 
                            bookingDoc.status === 'Pending Payment' ? 'unpaid' : 'unpaid';
    } else {
      // Admin schema: separate fields for booking and payment status
      bookingStatusForLogic = bookingDoc.bookingStatus;
      currentPaymentStatus = bookingDoc.payment?.paymentStatus === 'confirmed' ? 'paid' : 'unpaid';
    }
    
    console.log(`Cancelling booking - Status: ${bookingStatusForLogic}, Payment: ${currentPaymentStatus}`);
    
    // Prepare update fields for cancellation based on specific cases
    const updateFields = {
      updatedAt: new Date()
    };
    
    let cancellationMessage = 'Booking canceled successfully.';
    let refundRequired = false;
    
    // Case 1: Admin cancels a "pending" booking (status: pending, payment_status: unpaid)
    if ((bookingStatusForLogic === 'pending' || bookingStatusForLogic === 'Pending Payment') && currentPaymentStatus === 'unpaid') {
      console.log('Case 1: Cancelling pending booking with unpaid status');
      if (isClientSchema) {
        updateFields.status = 'Cancelled';
      } else {
        updateFields.bookingStatus = 'cancelled';
        updateFields['payment.paymentStatus'] = 'unpaid'; // Keep as unpaid, no refund needed
      }
      cancellationMessage = 'Booking canceled successfully.';
      refundRequired = false;
    }
    // Case 2: Admin cancels a "confirmed" booking (status: confirmed, payment_status: paid)
    else if ((bookingStatusForLogic === 'confirmed' || bookingStatusForLogic === 'Confirmed') && currentPaymentStatus === 'paid') {
      console.log('Case 2: Cancelling confirmed booking with paid status');
      if (isClientSchema) {
        updateFields.status = 'Cancelled';
        // For client schema, we'll add a refund flag to indicate refund processing
        updateFields.refundStatus = 'refunded';
      } else {
        updateFields.bookingStatus = 'cancelled';
        updateFields['payment.paymentStatus'] = 'refunded';
      }
      cancellationMessage = 'Booking canceled, refund in progress.';
      refundRequired = true;
    }
    // Case 3: Admin cancels a "paid" booking (status: paid, payment_status: paid)
    else if ((bookingStatusForLogic === 'paid' || bookingStatusForLogic === 'Paid') && currentPaymentStatus === 'paid') {
      console.log('Case 3: Cancelling paid booking with paid status');
      if (isClientSchema) {
        updateFields.status = 'Cancelled';
        updateFields.refundStatus = 'refunded';
      } else {
        updateFields.bookingStatus = 'cancelled';
        updateFields['payment.paymentStatus'] = 'refunded';
      }
      cancellationMessage = 'Booking canceled, refund in progress.';
      refundRequired = true;
    }
    // Default case: Any other status combination
    else {
      console.log('Default case: Generic cancellation');
      if (isClientSchema) {
        updateFields.status = 'Cancelled';
      } else {
        updateFields.bookingStatus = 'cancelled';
        // Determine refund status based on payment
        if (currentPaymentStatus === 'paid') {
          updateFields['payment.paymentStatus'] = 'refunded';
          refundRequired = true;
          cancellationMessage = 'Booking canceled, refund in progress.';
        } else {
          updateFields['payment.paymentStatus'] = 'cancelled';
          cancellationMessage = 'Booking canceled successfully.';
        }
      }
    }
    
    // Handle cancellation info for both schemas
    if (isClientSchema) {
      // Client schema - add flat cancellation fields
      updateFields.cancelledBy = req.user.id;
      updateFields.cancelledAt = new Date();
      updateFields.cancellationReason = reason || 'Cancelled by admin';
    } else {
      // Admin schema - add nested cancellation info
      updateFields['cancellationInfo.cancelledBy'] = req.user.id;
      updateFields['cancellationInfo.cancelledAt'] = new Date();
      updateFields['cancellationInfo.cancellationReason'] = reason || 'Cancelled by admin';
    }
    
    // Update the booking
    const result = await Booking.collection.updateOne(
      { _id: bookingDoc._id },
      { $set: updateFields }
    );
    
    if (result.modifiedCount === 0) {
      return res.status(500).json({
        success: false,
        message: 'Failed to cancel booking'
      });
    }
    
    // Get updated booking for response
    const updatedBooking = await Booking.collection.findOne({ _id: bookingDoc._id });
    
    // Prepare booking data for audit and email
    const bookingData = {
      ...bookingDoc,
      guestName: bookingDoc.name ? `${bookingDoc.name} ${bookingDoc.surname}` : 
                `${bookingDoc.guestInfo?.firstName} ${bookingDoc.guestInfo?.lastName}`,
      email: bookingDoc.email || bookingDoc.guestInfo?.email,
      roomName: bookingDoc.roomName || bookingDoc.roomInfo?.roomNumber,
      totalAmount: bookingDoc.totalAmount || bookingDoc.payment?.totalAmount
    };
    
    // Log the action
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'booking_cancelled',
      resourceType: 'booking',
      resourceId: bookingDoc.bookingReference || bookingDoc._id.toString(),
      details: {
        originalStatus: currentStatus,
        originalPaymentStatus: currentPaymentStatus,
        newStatus: 'cancelled',
        refundRequired: refundRequired,
        cancellationType: bookingStatusForLogic === 'pending' || bookingStatusForLogic === 'Pending Payment' ? 'Case 1' :
                         bookingStatusForLogic === 'confirmed' || bookingStatusForLogic === 'Confirmed' ? 'Case 2' :
                         bookingStatusForLogic === 'paid' || bookingStatusForLogic === 'Paid' ? 'Case 3' : 'Default',
        reason: reason || 'Cancelled by admin',
        bookingInfo: bookingData
      },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });
    
    // Send cancellation email
    try {
      if (bookingData.email) {
        await emailService.sendCancellationEmail(bookingData, req.user, reason || 'Cancelled by admin');
        console.log(`📧 Cancellation email sent to ${bookingData.email}`);
      }
    } catch (emailError) {
      console.error('❌ Failed to send cancellation email:', emailError);
    }
    
    res.status(200).json({
      success: true,
      data: updatedBooking,
      message: cancellationMessage
    });
  } catch (error) {
    console.error('Error cancelling booking:', error);
    console.error('Error stack:', error.stack);
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'booking_cancelled',
      resourceType: 'booking',
      resourceId: req.params.id,
      details: { 
        error: error.message,
        stack: error.stack,
        reason: req.body.reason
      },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: false,
      errorMessage: error.message
    });
    
    res.status(500).json({
      success: false,
      message: 'Failed to cancel booking',
      ...(process.env.NODE_ENV === 'development' && { error: error.message })
    });
  }
});

// Edit booking details (admin only)
router.put('/:id', restrictTo('admin'), [
  body('roomName').optional().isLength({ min: 1, max: 100 }).trim(),
  body('name').optional().isLength({ min: 1, max: 50 }).trim(),
  body('surname').optional().isLength({ min: 1, max: 50 }).trim(),
  body('email').optional().isEmail().normalizeEmail(),
  body('phone').optional().isLength({ min: 10, max: 15 }),
  body('checkIn').optional().isISO8601().toDate(),
  body('checkOut').optional().isISO8601().toDate(),
  body('totalAmount').optional().isNumeric()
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
    
    const bookingId = req.params.id;
    const flatUpdates = req.body;
    
    // Use raw MongoDB operations to handle schema differences
    const mongoose = require('mongoose');
    let bookingDoc;
    
    // Smart booking lookup: try business reference first, then ObjectId
    bookingDoc = await Booking.collection.findOne({ bookingReference: bookingId });
    if (!bookingDoc && mongoose.Types.ObjectId.isValid(bookingId)) {
      bookingDoc = await Booking.collection.findOne({ _id: new mongoose.Types.ObjectId(bookingId) });
    }
    
    if (!bookingDoc) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }
    
    // Create update object handling both flat and nested schema formats
    const updateFields = {};
    
    // Map flat frontend data to backend format (if we detect client schema)
    const isClientSchema = bookingDoc.name !== undefined; // Client schema has flat fields
    
    if (isClientSchema) {
      // Handle flat client schema updates
      if (flatUpdates.name) updateFields.name = flatUpdates.name;
      if (flatUpdates.surname) updateFields.surname = flatUpdates.surname;
      if (flatUpdates.email) updateFields.email = flatUpdates.email;
      if (flatUpdates.phone) updateFields.phone = flatUpdates.phone;
      if (flatUpdates.address) updateFields.address = flatUpdates.address;
      if (flatUpdates.roomName) updateFields.roomName = flatUpdates.roomName;
      if (flatUpdates.checkIn) updateFields.checkIn = new Date(flatUpdates.checkIn);
      if (flatUpdates.checkOut) updateFields.checkOut = new Date(flatUpdates.checkOut);
      if (flatUpdates.totalAmount) updateFields.totalAmount = parseFloat(flatUpdates.totalAmount);
      if (flatUpdates.specialRequest) updateFields.specialRequest = flatUpdates.specialRequest;
    } else {
      // Handle nested admin schema updates
      if (flatUpdates.name || flatUpdates.surname || flatUpdates.email || flatUpdates.phone) {
        updateFields.guestInfo = {};
        if (flatUpdates.name) updateFields['guestInfo.firstName'] = flatUpdates.name;
        if (flatUpdates.surname) updateFields['guestInfo.lastName'] = flatUpdates.surname;
        if (flatUpdates.email) updateFields['guestInfo.email'] = flatUpdates.email;
        if (flatUpdates.phone) updateFields['guestInfo.phone'] = flatUpdates.phone;
      }
      
      if (flatUpdates.roomName) {
        updateFields['roomInfo.roomNumber'] = flatUpdates.roomName;
        updateFields['roomInfo.roomType'] = flatUpdates.roomName;
      }
      
      if (flatUpdates.checkIn || flatUpdates.checkOut) {
        if (flatUpdates.checkIn) updateFields['stayInfo.checkInDate'] = new Date(flatUpdates.checkIn);
        if (flatUpdates.checkOut) updateFields['stayInfo.checkOutDate'] = new Date(flatUpdates.checkOut);
      }
      
      if (flatUpdates.totalAmount) {
        updateFields['payment.totalAmount'] = parseFloat(flatUpdates.totalAmount);
      }
      
      if (flatUpdates.specialRequest) updateFields.specialRequests = flatUpdates.specialRequest;
    }
    
    // Add update timestamp and user
    updateFields.updatedAt = new Date();
    updateFields.lastModifiedBy = req.user.id;
    
    // Perform the update using raw MongoDB operations
    const result = await Booking.collection.updateOne(
      { _id: bookingDoc._id },
      { $set: updateFields }
    );
    
    if (result.modifiedCount === 0) {
      return res.status(500).json({
        success: false,
        message: 'Failed to update booking'
      });
    }
    
    // Get the updated booking
    const updatedBooking = await Booking.collection.findOne({ _id: bookingDoc._id });
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'booking_updated',
      resourceType: 'booking',
      resourceId: bookingDoc.bookingReference || bookingDoc._id.toString(),
      details: {
        originalData: bookingDoc,
        updatedData: updatedBooking,
        changes: flatUpdates,
        updateFields
      },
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
      data: updatedBooking,
      message: 'Booking updated successfully'
    });
    
  } catch (error) {
    console.error('Error updating booking:', error);
    console.error('Error stack:', error.stack);
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'booking_updated',
      resourceType: 'booking',
      resourceId: req.params.id,
      details: { 
        error: error.message,
        stack: error.stack,
        requestBody: req.body
      },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: false,
      errorMessage: error.message
    });
    
    res.status(500).json({
      success: false,
      message: 'Failed to update booking',
      ...(process.env.NODE_ENV === 'development' && { error: error.message })
    });
  }
});

// Delete booking (admin only)
router.delete('/:id', restrictTo('admin'), async (req, res) => {
  try {
    const bookingId = req.params.id;
    
    // Use raw MongoDB query to handle both schemas
    const mongoose = require('mongoose');
    let bookingDoc;
    
    // Try to find by business reference first, then ObjectId
    bookingDoc = await Booking.collection.findOne({ bookingReference: bookingId });
    if (!bookingDoc && mongoose.Types.ObjectId.isValid(bookingId)) {
      bookingDoc = await Booking.collection.findOne({ _id: new mongoose.Types.ObjectId(bookingId) });
    }
    
    if (!bookingDoc) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }
    
    const bookingData = {
      ...bookingDoc,
      guestName: bookingDoc.name ? `${bookingDoc.name} ${bookingDoc.surname}` : 'Unknown Guest',
      email: bookingDoc.email || 'No email'
    };
    
    // Delete the booking using the actual MongoDB _id
    const result = await Booking.collection.deleteOne({ _id: bookingDoc._id });
    
    if (result.deletedCount === 0) {
      return res.status(500).json({
        success: false,
        message: 'Failed to delete booking'
      });
    }
    
    // Log the action
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'booking_deleted',
      resourceType: 'booking',
      resourceId: bookingDoc.bookingReference || bookingDoc._id.toString(),
      details: {
        deletedBooking: bookingData,
        reason: 'Admin deletion'
      },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: true
    });
    
    // Send cancellation email (since booking is being removed)
    try {
      if (bookingData.email && bookingData.email !== 'No email') {
        await emailService.sendCancellationEmail(bookingData, req.user, 'Booking deleted by admin');
        console.log(`📧 Deletion notification email sent to ${bookingData.email}`);
      }
    } catch (emailError) {
      console.error('❌ Failed to send deletion notification email:', emailError);
    }
    
    res.status(200).json({
      success: true,
      message: 'Booking deleted successfully',
      data: { id: bookingId }
    });
    
  } catch (error) {
    console.error('Error deleting booking:', error);
    
    await AuditLog.logAction({
      userId: req.user.id,
      userInfo: req.user,
      action: 'booking_deleted',
      resourceType: 'booking',
      resourceId: req.params.id,
      details: { error: error.message },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
        endpoint: req.originalUrl,
        method: req.method
      },
      success: false,
      errorMessage: error.message
    });
    
    res.status(500).json({
      success: false,
      message: 'Failed to delete booking'
    });
  }
});

// Get audit logs for a specific booking (admin only)
router.get('/:id/audit', restrictTo('admin'), async (req, res) => {
  try {
    const auditLogs = await AuditLog.find({ resourceId: req.params.id })
      .populate('userId', 'username email firstName lastName')
      .sort({ timestamp: -1 });
    
    res.status(200).json({
      success: true,
      data: auditLogs
    });
  } catch (error) {
    console.error('Error fetching audit logs:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch audit logs'
    });
  }
});

module.exports = router;
