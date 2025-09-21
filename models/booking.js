const mongoose = require('mongoose');

const bookingSchema = new mongoose.Schema({
  bookingId: {
    type: String,
    unique: true,
    required: true,
    index: true
  },
  guestInfo: {
    firstName: {
      type: String,
      required: [true, 'Guest first name is required'],
      trim: true,
      maxlength: [50, 'First name cannot exceed 50 characters']
    },
    lastName: {
      type: String,
      required: [true, 'Guest last name is required'],
      trim: true,
      maxlength: [50, 'Last name cannot exceed 50 characters']
    },
    email: {
      type: String,
      required: [true, 'Guest email is required'],
      lowercase: true,
      trim: true,
      match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please enter a valid email']
    },
    phone: {
      type: String,
      required: [true, 'Guest phone is required'],
      trim: true
    }
  },
  roomInfo: {
    roomNumber: {
      type: String,
      required: [true, 'Room number is required'],
      trim: true
    },
    roomType: {
      type: String,
      required: [true, 'Room type is required'],
      enum: ['single', 'double', 'suite', 'deluxe']
    },
    pricePerNight: {
      type: Number,
      required: [true, 'Price per night is required'],
      min: [0, 'Price cannot be negative']
    }
  },
  stayInfo: {
    checkInDate: {
      type: Date,
      required: [true, 'Check-in date is required']
    },
    checkOutDate: {
      type: Date,
      required: [true, 'Check-out date is required']
    },
    numberOfNights: {
      type: Number,
      required: true,
      min: [1, 'Number of nights must be at least 1']
    },
    numberOfGuests: {
      type: Number,
      required: [true, 'Number of guests is required'],
      min: [1, 'Number of guests must be at least 1'],
      max: [10, 'Number of guests cannot exceed 10']
    }
  },
  payment: {
    totalAmount: {
      type: Number,
      required: [true, 'Total amount is required'],
      min: [0, 'Amount cannot be negative']
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'failed', 'refunded'],
      default: 'pending',
      required: true
    },
    transactionId: {
      type: String,
      sparse: true // Only required when payment is confirmed
    },
    paymentMethod: {
      type: String,
      enum: ['credit_card', 'debit_card', 'bank_transfer', 'cash'],
      required: function() {
        return this.payment.paymentStatus === 'confirmed';
      }
    },
    paidAt: {
      type: Date
    }
  },
  bookingStatus: {
    type: String,
    enum: ['confirmed', 'cancelled', 'completed', 'no-show'],
    default: 'confirmed',
    required: true
  },
  specialRequests: {
    type: String,
    maxlength: [500, 'Special requests cannot exceed 500 characters']
  },
  adminNotes: {
    type: String,
    maxlength: [1000, 'Admin notes cannot exceed 1000 characters']
  },
  cancellationInfo: {
    cancelledAt: Date,
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    cancellationReason: {
      type: String,
      maxlength: [500, 'Cancellation reason cannot exceed 500 characters']
    }
  },
  lastModifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

// Indexes for performance
bookingSchema.index({ bookingId: 1 });
bookingSchema.index({ 'guestInfo.email': 1 });
bookingSchema.index({ 'stayInfo.checkInDate': 1 });
bookingSchema.index({ 'stayInfo.checkOutDate': 1 });
bookingSchema.index({ 'payment.paymentStatus': 1 });
bookingSchema.index({ bookingStatus: 1 });
bookingSchema.index({ createdAt: -1 });

// Validation: Check-out date must be after check-in date
bookingSchema.pre('save', function(next) {
  if (this.stayInfo.checkOutDate <= this.stayInfo.checkInDate) {
    next(new Error('Check-out date must be after check-in date'));
  }
  
  // Calculate number of nights
  const timeDiff = this.stayInfo.checkOutDate.getTime() - this.stayInfo.checkInDate.getTime();
  this.stayInfo.numberOfNights = Math.ceil(timeDiff / (1000 * 3600 * 24));
  
  next();
});

// Static method to find bookings by status
bookingSchema.statics.findByStatus = function(status) {
  return this.find({ bookingStatus: status });
};

// Static method to find bookings by payment status
bookingSchema.statics.findByPaymentStatus = function(status) {
  return this.find({ 'payment.paymentStatus': status });
};

// Method to calculate refund amount (if applicable)
bookingSchema.methods.calculateRefund = function() {
  if (this.payment.paymentStatus !== 'confirmed') {
    return 0;
  }
  
  const now = new Date();
  const checkInDate = this.stayInfo.checkInDate;
  const hoursUntilCheckIn = (checkInDate.getTime() - now.getTime()) / (1000 * 3600);
  
  // Refund policy: 100% if cancelled 48+ hours before, 50% if 24-48 hours, 0% if less than 24 hours
  if (hoursUntilCheckIn >= 48) {
    return this.payment.totalAmount;
  } else if (hoursUntilCheckIn >= 24) {
    return this.payment.totalAmount * 0.5;
  } else {
    return 0;
  }
};

module.exports = mongoose.model('Booking', bookingSchema);
