// Multer configuration for file uploads
//
// Usage:
//   const upload = require('../config/upload');
//   router.post('/upload', upload.array('files', 5), handler);

const path = require('path');
const multer = require('multer');

// ---------- Storage ----------
const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    cb(null, path.join(__dirname, '..', 'uploads'));
  },
  filename(_req, file, cb) {
    // <timestamp>-<random>-<original name>  → avoids collisions
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${uniqueSuffix}-${file.originalname}`);
  },
});

// ---------- File filter ----------
const ALLOWED_MIMETYPES = [
  'image/jpeg',
  'image/png',
  'application/pdf',
  'text/plain',
];

const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.pdf', '.txt'];

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (
    ALLOWED_MIMETYPES.includes(file.mimetype) &&
    ALLOWED_EXTENSIONS.includes(ext)
  ) {
    cb(null, true);
  } else {
    cb(
      new Error(
        `File type not allowed. Accepted: ${ALLOWED_EXTENSIONS.join(', ')}`
      ),
      false
    );
  }
}

// ---------- Export configured multer instance ----------
const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
  },
});

module.exports = upload;
