// Admin-only endpoints
//
// All routes are mounted at /admin and require the 'admin' role.

const express = require('express');
const Ticket = require('../models/Ticket');
const User = require('../models/User');
const protect = require('../middleware/auth');
const authorize = require('../middleware/rbac');
const { checkBreach, SLA_TARGETS } = require('../services/slaService');

const router = express.Router();

// All admin routes require authentication + admin role
router.use(protect);
router.use(authorize('admin'));

// ──────────────────────────────────────────────
//  GET /admin/analytics/overview
//
//  Returns high-level ticket statistics:
//    • totalTickets
//    • openTickets     (status = open)
//    • inProgress      (status = in_progress)
//    • waiting         (status = waiting)
//    • resolved        (status = resolved)
//    • closed          (status = closed)
//    • resolvedToday   (resolvedAt is today)
//    • totalUsers      (registered user count)
// ──────────────────────────────────────────────
router.get('/analytics/overview', async (_req, res) => {
  try {
    // Run all queries in parallel
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const [
      totalTickets,
      openTickets,
      inProgress,
      waiting,
      resolved,
      closed,
      resolvedToday,
      totalUsers,
    ] = await Promise.all([
      Ticket.countDocuments(),
      Ticket.countDocuments({ status: 'open' }),
      Ticket.countDocuments({ status: 'in_progress' }),
      Ticket.countDocuments({ status: 'waiting' }),
      Ticket.countDocuments({ status: 'resolved' }),
      Ticket.countDocuments({ status: 'closed' }),
      Ticket.countDocuments({
        resolvedAt: { $gte: todayStart, $lte: todayEnd },
      }),
      User.countDocuments(),
    ]);

    // Priority breakdown
    const [urgent, high, medium, low] = await Promise.all([
      Ticket.countDocuments({ priority: 'urgent' }),
      Ticket.countDocuments({ priority: 'high' }),
      Ticket.countDocuments({ priority: 'medium' }),
      Ticket.countDocuments({ priority: 'low' }),
    ]);

    res.json({
      tickets: {
        total: totalTickets,
        open: openTickets,
        inProgress,
        waiting,
        resolved,
        closed,
        resolvedToday,
      },
      priority: { urgent, high, medium, low },
      users: { total: totalUsers },
    });
  } catch (error) {
    console.error('Analytics overview error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ──────────────────────────────────────────────
//  GET /admin/analytics/sla-breaches
//
//  Finds tickets that have exceeded their SLA deadlines.
//  Only non-terminal tickets (not resolved/closed) are checked
//  for live breaches. Resolved tickets are checked against
//  their resolvedAt timestamp.
//
//  Query params:
//    ?type=response|resolution|all  (default: all)
// ──────────────────────────────────────────────
router.get('/analytics/sla-breaches', async (req, res) => {
  try {
    const breachType = req.query.type || 'all';
    const now = new Date();

    // Build a MongoDB query for tickets that are potentially breached.
    // We fetch candidates and then refine in-memory with checkBreach()
    // so the logic stays in one place (slaService).
    const candidateFilter = {
      $or: [
        // Open tickets past response deadline
        {
          status: { $nin: ['resolved', 'closed'] },
          responseDeadline: { $lt: now },
        },
        // Open tickets past resolution deadline
        {
          status: { $nin: ['resolved', 'closed'] },
          resolutionDeadline: { $lt: now },
        },
        // Resolved tickets that resolved after their deadline
        {
          status: { $in: ['resolved', 'closed'] },
          resolvedAt: { $exists: true },
          $expr: { $gt: ['$resolvedAt', '$resolutionDeadline'] },
        },
      ],
    };

    const candidates = await Ticket.find(candidateFilter)
      .populate('createdBy', 'name email')
      .populate('assignedTo', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    // Refine with the checkBreach() function
    const breaches = candidates
      .map((ticket) => {
        const { responseBreached, resolutionBreached } = checkBreach(ticket);
        return {
          ticket,
          responseBreached,
          resolutionBreached,
        };
      })
      .filter(({ responseBreached, resolutionBreached }) => {
        if (breachType === 'response') return responseBreached;
        if (breachType === 'resolution') return resolutionBreached;
        return responseBreached || resolutionBreached; // 'all'
      });

    res.json({
      total: breaches.length,
      filter: breachType,
      slaTargets: SLA_TARGETS,
      breaches: breaches.map(({ ticket, responseBreached, resolutionBreached }) => ({
        _id: ticket._id,
        title: ticket.title,
        status: ticket.status,
        priority: ticket.priority,
        createdBy: ticket.createdBy,
        assignedTo: ticket.assignedTo,
        responseDeadline: ticket.responseDeadline,
        resolutionDeadline: ticket.resolutionDeadline,
        resolvedAt: ticket.resolvedAt,
        createdAt: ticket.createdAt,
        responseBreached,
        resolutionBreached,
      })),
    });
  } catch (error) {
    console.error('SLA breaches error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ──────────────────────────────────────────────
//  PUT /admin/users/:id/role
//
//  Updates a user's role.
//  Body: { role: 'customer' | 'agent' | 'admin' }
// ──────────────────────────────────────────────
router.put('/users/:id/role', async (req, res) => {
  try {
    const { role } = req.body;
    if (!['customer', 'agent', 'admin'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role' });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    user.role = role;
    await user.save();

    res.json({ message: 'User role updated', user: { _id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    console.error('Update user role error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
