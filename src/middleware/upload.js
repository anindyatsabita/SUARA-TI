const multer = require('multer');
const path = require('path');
const crypto = require('crypto');

const uploadsDirectory = path.resolve(__dirname, '../../uploads');
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDirectory),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + crypto.randomBytes(6).toString('hex');
    cb(null, unique + path.extname(file.originalname).toLowerCase());
  },
});

const allowed = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.pdf', 'application/pdf'],
]);

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    cb(allowed.get(extension) === file.mimetype ? null : new Error('Tipe file tidak didukung'),
      allowed.get(extension) === file.mimetype);
  },
});

module.exports = upload;