// All ticket CRUD endpoints
const express = require('express');
const { body, validationResult } = require('express-validator');
const Ticket = require('../models/Ticket');
const protect = require('../middleware/auth');
const authorize = require('../middleware/rbac');
const upload = require('../config/upload');
const { calculateDeadlines } = require('../services/slaService');
const { sendTicketCreated, sendTicketAssigned, sendTicketStatusChanged } = require('../services/emailService');
const { getLeastBurdenedAgent } = require('../services/assignmentService');

const router = express.Router();

// All ticket routes require authentication
router.use(protect);

// ──────────────────────────────────────────────
//  POST /tickets  — Create a new ticket
//  Accessible by: all authenticated users
// ──────────────────────────────────────────────
router.post(
  '/',
  [
    body('title').trim().notEmpty().withMessage('Title is required'),
    body('description').trim().notEmpty().withMessage('Description is required'),
    body('priority')
      .optional()
      .isIn(['low', 'medium', 'high', 'urgent'])
      .withMessage('Priority must be low, medium, high, or urgent'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const priority = req.body.priority || 'medium';
      const { responseDeadline, resolutionDeadline } =
        calculateDeadlines(priority);

      const assignedTo = await getLeastBurdenedAgent();

      const ticket = await Ticket.create({
        title: req.body.title,
        description: req.body.description,
        priority,
        createdBy: req.user._id,
        responseDeadline,
        resolutionDeadline,
        assignedTo,
      });

      sendTicketCreated(req.user, ticket);
      if (assignedTo) {
        const User = require('../models/User');
        User.findById(assignedTo).then(agent => {
          if (agent) sendTicketAssigned(agent, ticket);
        }).catch(err => console.error('Agent lookup error:', err.message));
      }

      res.status(201).json(ticket);
    } catch (error) {
      console.error('Create ticket error:', error.message);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// ──────────────────────────────────────────────
//  GET /tickets  — List tickets
//  Business logic:
//    • Customers  → only their own tickets
//    • Agents / Admins → all tickets
// ──────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const filter =
      req.user.role === 'customer' ? { createdBy: req.user._id } : {};

    const tickets = await Ticket.find(filter)
      .populate('createdBy', 'name email')
      .populate('assignedTo', 'name email')
      .sort({ createdAt: -1 });

    res.json(tickets);
  } catch (error) {
    console.error('List tickets error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ──────────────────────────────────────────────
//  GET /tickets/:id  — Get a single ticket
//  Business logic:
//    • Customers  → only if they created it
//    • Agents / Admins → any ticket
// ──────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('createdBy', 'name email')
      .populate('assignedTo', 'name email');

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Customers can only view their own tickets
    if (
      req.user.role === 'customer' &&
      ticket.createdBy._id.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json(ticket);
  } catch (error) {
    console.error('Get ticket error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ──────────────────────────────────────────────
//  PUT /tickets/:id  — Update ticket fields
//  Accessible by:
//    • Customers  → only their own tickets (title, description, priority)
//    • Agents / Admins → any ticket (all mutable fields)
//  NOTE: status changes go through PATCH /tickets/:id/status
// ──────────────────────────────────────────────
router.put(
  '/:id',
  [
    body('title')
      .optional()
      .trim()
      .notEmpty()
      .withMessage('Title cannot be empty'),
    body('description')
      .optional()
      .trim()
      .notEmpty()
      .withMessage('Description cannot be empty'),
    body('priority')
      .optional()
      .isIn(['low', 'medium', 'high', 'urgent'])
      .withMessage('Priority must be low, medium, high, or urgent'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const ticket = await Ticket.findById(req.params.id);
      if (!ticket) {
        return res.status(404).json({ message: 'Ticket not found' });
      }

      // Customers can only update their own tickets
      if (
        req.user.role === 'customer' &&
        ticket.createdBy.toString() !== req.user._id.toString()
      ) {
        return res.status(403).json({ message: 'Access denied' });
      }

      // Fields a customer is allowed to touch
      const customerFields = ['title', 'description', 'priority'];
      // Additional fields for agents / admins
      const staffFields = [...customerFields, 'assignedTo', 'tags'];

      const allowedFields =
        req.user.role === 'customer' ? customerFields : staffFields;

      allowedFields.forEach((field) => {
        if (req.body[field] !== undefined) {
          ticket[field] = req.body[field];
        }
      });

      const updated = await ticket.save();

      res.json(updated);
    } catch (error) {
      console.error('Update ticket error:', error.message);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// ──────────────────────────────────────────────
//  DELETE /tickets/:id  — Delete a ticket
//  Accessible by: admin only
// ──────────────────────────────────────────────
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    await ticket.deleteOne();
    res.json({ message: 'Ticket deleted' });
  } catch (error) {
    console.error('Delete ticket error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ──────────────────────────────────────────────
//  PATCH /tickets/:id/status  — Transition ticket status
//  Accessible by: agent, admin
//
//  State machine (from Ticket.VALID_TRANSITIONS):
//    open        → in_progress, closed
//    in_progress → waiting, resolved, closed
//    waiting     → in_progress, closed
//    resolved    → closed, in_progress
//    closed      → (none — terminal)
// ──────────────────────────────────────────────
router.patch(
  '/:id/status',
  authorize('agent', 'admin'),
  [
    body('status')
      .trim()
      .notEmpty()
      .withMessage('Status is required')
      .isIn(['open', 'in_progress', 'waiting', 'resolved', 'closed'])
      .withMessage(
        'Status must be open, in_progress, waiting, resolved, or closed'
      ),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const ticket = await Ticket.findById(req.params.id);
      if (!ticket) {
        return res.status(404).json({ message: 'Ticket not found' });
      }

      const currentStatus = ticket.status;
      const newStatus = req.body.status;

      // Same status — no-op
      if (currentStatus === newStatus) {
        return res.json(ticket);
      }

      // Enforce state machine
      const allowed = Ticket.VALID_TRANSITIONS[currentStatus] || [];
      if (!allowed.includes(newStatus)) {
        return res.status(400).json({
          message: `Invalid transition: '${currentStatus}' → '${newStatus}'. Allowed: [${allowed.join(', ')}]`,
        });
      }

      ticket.status = newStatus;

      // Record resolution timestamp
      if (newStatus === 'resolved') {
        ticket.resolvedAt = new Date();
      }

      await ticket.save();

      await ticket.populate('createdBy', 'name email');
      sendTicketStatusChanged(ticket.createdBy, ticket);

      res.json(ticket);
    } catch (error) {
      console.error('Status update error:', error.message);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// ──────────────────────────────────────────────
//  POST /tickets/:id/attachments  — Upload files to a ticket
//  Accessible by: ticket creator, agent, admin
// ──────────────────────────────────────────────
router.post(
  '/:id/attachments',
  upload.array('files', 5),
  async (req, res) => {
    try {
      const ticket = await Ticket.findById(req.params.id);
      if (!ticket) {
        return res.status(404).json({ message: 'Ticket not found' });
      }

      // Customers can only attach files to their own tickets
      if (
        req.user.role === 'customer' &&
        ticket.createdBy.toString() !== req.user._id.toString()
      ) {
        return res.status(403).json({ message: 'Access denied' });
      }

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ message: 'No files uploaded' });
      }

      const newAttachments = req.files.map((file) => ({
        filename: file.originalname,
        path: file.path,
        mimetype: file.mimetype,
        size: file.size,
      }));

      ticket.attachments.push(...newAttachments);
      await ticket.save();

      res.json(ticket);
    } catch (error) {
      // Multer file-size / type errors
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: 'File too large. Maximum size is 5 MB.' });
      }
      console.error('Ticket attachment error:', error.message);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

module.exports = router;
