const axios = require('axios');

const sendEmail = async ({ to, subject, body }) => {
  try {
    // Replace with your messaging system’s API
    await axios.post('YOUR_MESSAGING_API_URL', { to, subject, text: body });
    console.log('Email sent');
  } catch (err) {
    console.error('Email error:', err);
  }
};

module.exports = sendEmail;