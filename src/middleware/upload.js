const path = require("path");
const multer = require("multer");

const MAX_BYTES = 4 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ALLOWED = new Map([
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".pdf", "application/pdf"],
]);

function extensionOf(file) {
  return path.extname(file.originalname || "").toLowerCase();
}

function mimeTypeFor(filename) {
  const extension = path.extname(filename || "").toLowerCase();
  return ALLOWED.get(extension) || "image/jpeg";
}

function signatureMatches(extension, content) {
  if (!Buffer.isBuffer(content)) return false;
  if (extension === ".pdf") return content.subarray(0, 5).toString("ascii") === "%PDF-";
  if (extension === ".png") return content.length >= PNG_MAGIC.length && content.subarray(0, 8).equals(PNG_MAGIC);
  if (extension === ".jpg" || extension === ".jpeg") {
    return content.length >= 3 && content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff;
  }
  return false;
}

function validateAttachment(file) {
  if (!file) return null;
  const extension = extensionOf(file);
  if (ALLOWED.get(extension) !== file.mimetype) {
    throw Object.assign(new Error("Tipe file tidak didukung"), { status: 400 });
  }
  if (!signatureMatches(extension, file.buffer)) {
    throw Object.assign(new Error("Format lampiran tidak cocok dengan isi file."), { status: 400 });
  }
  return extension;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
  fileFilter: (req, file, cb) => {
    const accepted = ALLOWED.get(extensionOf(file)) === file.mimetype;
    cb(accepted ? null : new Error("Tipe file tidak didukung"), accepted);
  },
});

module.exports = upload;
module.exports.validateAttachment = validateAttachment;
module.exports.MAX_BYTES = MAX_BYTES;
module.exports.mimeTypeFor = mimeTypeFor;
