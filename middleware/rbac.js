// Role-Based Access Control middleware
//
// Usage:
//   const authorize = require('../middleware/rbac');
//   router.delete('/tickets/:id', protect, authorize('admin'), handler);
//   router.patch('/tickets/:id/status', protect, authorize('agent', 'admin'), handler);

/**
 * Returns an Express middleware that checks whether the authenticated
 * user's role is included in the allowed list.
 *
 * Must be used AFTER the `protect` (auth) middleware so that `req.user`
 * is already populated.
 *
 * @param  {...string} roles  One or more allowed roles (e.g. 'admin', 'agent')
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res
        .status(401)
        .json({ message: 'Not authorized, user not authenticated' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Role '${req.user.role}' is not authorized to access this resource`,
      });
    }

    next();
  };
};

module.exports = authorize;
