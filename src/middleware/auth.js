const jwt = require('jsonwebtoken');

function getSessionToken(request) {
  const authorization = request.headers.authorization || '';
  const [type, token] = authorization.split(' ');
  if (type === 'Bearer' && token) return token;

  return request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('suara_ti_session='))
    ?.slice('suara_ti_session='.length);
}

function verifyToken(req, res, next) {
  const token = getSessionToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Token tidak ada' });
  }
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Token tidak valid atau kedaluwarsa' });
  }
}

const requireRole = (role) => (req, res, next) =>
  req.user && req.user.role === role
    ? next()
    : res.status(403).json({ error: 'Akses ditolak' });

module.exports = { getSessionToken, verifyToken, requireRole };