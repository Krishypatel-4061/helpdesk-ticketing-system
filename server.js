// Entry point — starts Express server
const express = require('express');
const path = require('path');
const dotenv = require('dotenv');
const cors = require('cors');
const morgan = require('morgan');
const connectDB = require('./config/db');

// Load env vars
dotenv.config();

// Connect to database
connectDB();

const app = express();

// --------------- Middleware ---------------
app.use(cors());
app.use(express.json()); // Parse JSON request bodies
app.use(express.urlencoded({ extended: false }));

// Serve uploaded files statically
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// HTTP request logger (dev mode only)
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// --------------- Routes ---------------
app.use('/auth', require('./routes/auth'));
app.use('/tickets', require('./routes/tickets'));
app.use('/tickets/:ticketId/comments', require('./routes/comments'));
app.use('/admin', require('./routes/admin'));

// Health-check endpoint
app.get('/', (req, res) => {
  res.json({ message: 'Ticketing System API is running' });
});

// --------------- Global error handler ---------------
const multer = require('multer');

app.use((err, _req, res, _next) => {
  // Multer errors (file too large, wrong type, etc.)
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File too large. Maximum size is 5 MB.' });
    }
    return res.status(400).json({ message: err.message });
  }

  // Custom file-filter error (thrown as a plain Error)
  if (err.message && err.message.startsWith('File type not allowed')) {
    return res.status(400).json({ message: err.message });
  }

  // Fallback
  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'Server error' });
});

// --------------- Start server ---------------
const PORT = process.env.PORT || 5001;

app.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
});