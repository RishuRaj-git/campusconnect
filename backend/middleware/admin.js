const { getUserStatus } = require('./auth');

async function adminOnly(req, res, next) {
  try {
    // Reuse req.user.isAdmin already verified by authMiddleware (saves a DB query)
    if (req.user && typeof req.user.isAdmin === 'boolean') {
      if (!req.user.isAdmin) return res.status(403).json({ error: 'Admin only.' });
      return next();
    }
    const status = await getUserStatus(req.user.id);
    if (!status.exists || !status.isAdmin) return res.status(403).json({ error: 'Admin only.' });
    if (status.isBanned) return res.status(403).json({ error: 'Account suspended.' });
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = adminOnly;
