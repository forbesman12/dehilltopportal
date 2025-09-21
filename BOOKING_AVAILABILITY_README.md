# Room Availability Validation

## Overview
This document describes the room availability validation system implemented to prevent double bookings in the hotel booking system.

## Problem Statement
Previously, the booking system allowed multiple bookings for the same room and dates without any availability checking. This could lead to:
- Double bookings of the same room
- Customer service issues
- Revenue conflicts
- Poor customer experience

## Solution
The system now validates room availability before creating new bookings by checking for existing **confirmed AND paid** bookings that overlap with the requested dates.

## Key Features

### 1. Selective Booking Validation
The system only considers bookings that are:
- **Confirmed** (`bookingStatus: 'confirmed'` OR `status: 'Confirmed'`)
- **Paid** (`payment.paymentStatus: 'confirmed'` OR `status: 'Confirmed'`)
- **Not cancelled** (`bookingStatus ≠ 'cancelled'` AND `status ≠ 'cancelled'`)

### 2. Flexible Schema Support
The validation works with both booking schemas:
- **Admin Schema**: Nested structure with `stayInfo`, `roomInfo`, `payment` objects
- **Client Schema**: Flat structure with direct fields like `checkIn`, `checkOut`, `roomName`

### 3. Date Overlap Detection
Uses mathematical date comparison to detect overlapping stays:
```javascript
existingCheckIn < newCheckOut AND existingCheckOut > newCheckIn
```

### 4. User-Friendly Error Messages
Returns clear error messages when conflicts are detected:
```json
{
  "success": false,
  "message": "This room is already booked and paid for these dates.",
  "error": "ROOM_UNAVAILABLE",
  "details": {
    "requestedRoom": "Room 101",
    "requestedDates": {
      "checkIn": "2024-12-15T00:00:00.000Z",
      "checkOut": "2024-12-17T00:00:00.000Z"
    },
    "conflictingBookings": [...]
  }
}
```

## Implementation Details

### Backend Changes (`routes/bookings.js`)
Added room availability validation in the booking creation endpoint:

```javascript
// Check for room availability - only check for confirmed AND paid bookings
const conflictingBookings = await Booking.find({
  $and: [
    // Room matching (supports both schemas)
    {
      $or: [
        { 'roomInfo.roomNumber': roomNumber },  // Admin schema
        { 'roomName': roomNumber },             // Client schema
        { 'roomId': parseInt(roomNumber) || roomNumber }
      ]
    },
    // Date overlap detection
    {
      $or: [
        // Admin schema dates
        {
          $and: [
            { 'stayInfo.checkInDate': { $lt: checkOutDate } },
            { 'stayInfo.checkOutDate': { $gt: checkInDate } }
          ]
        },
        // Client schema dates
        {
          $and: [
            { checkIn: { $lt: checkOutDate } },
            { checkOut: { $gt: checkInDate } }
          ]
        }
      ]
    },
    // Only confirmed bookings
    {
      $or: [
        { bookingStatus: 'confirmed' },
        { status: 'Confirmed' }
      ]
    },
    // Only paid bookings
    {
      $or: [
        { 'payment.paymentStatus': 'confirmed' },
        { status: 'Confirmed' }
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
```

### Frontend Changes (`context/BookingContext.jsx`)
Updated error handling to display user-friendly messages:

```javascript
if (responseData.error === 'ROOM_UNAVAILABLE') {
  throw new Error(responseData.message || 'This room is already booked and paid for these dates.');
}
```

## Booking States and Availability

| Booking Status | Payment Status | Blocks Availability? | Reason |
|---------------|----------------|---------------------|---------|
| confirmed | confirmed | ✅ Yes | Fully confirmed and paid booking |
| confirmed | pending | ❌ No | Not yet paid, may not complete |
| confirmed | failed | ❌ No | Payment failed, booking invalid |
| confirmed | refunded | ❌ No | Payment was refunded |
| cancelled | any | ❌ No | Booking was cancelled |
| completed | confirmed | ✅ Yes | Guest has already stayed |
| no-show | any | ❌ No | Guest didn't show up |

## Testing
Run the test suite to verify the validation logic:

```bash
node test_booking_availability.js
```

The test suite verifies:
- ✅ Pending bookings do NOT block availability
- ✅ Confirmed + Paid bookings DO block availability  
- ✅ Cancelled bookings do NOT block availability
- ✅ Non-overlapping dates do NOT create conflicts

## Error Handling
- **409 Conflict**: Room unavailable due to existing confirmed and paid booking
- **400 Bad Request**: Invalid booking data or validation errors
- **500 Internal Server Error**: Database or server errors

## Future Enhancements
1. **Room capacity management**: Support for multiple guests in the same room type
2. **Overbooking policies**: Allow controlled overbooking with waitlist management  
3. **Time-based validation**: Consider check-in/check-out times for same-day transitions
4. **Rate limiting**: Prevent rapid booking attempts for the same room
5. **Real-time updates**: WebSocket notifications when room availability changes

## Monitoring and Logs
The system logs all availability checks:
```
Checking room availability for room: Room101, dates: Sun Dec 15 2024 to Tue Dec 17 2024
Found 1 conflicting confirmed and paid bookings
Conflicting booking details: [...]
```

Monitor these logs to:
- Track booking attempt patterns
- Identify popular rooms/dates
- Debug availability issues
- Analyze customer behavior
