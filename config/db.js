// MongoDB connection code
// A conceptual example for /config/db.js
const mongoose = require('mongoose');

const connectDB = async () => {
  try {
    // Mongoose (the driver) uses the process.env.MONGO_URI (the link)
    await mongoose.connect(process.env.MONGO_URI);
    console.log('MongoDB Connected...');
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
};

module.exports = connectDB;