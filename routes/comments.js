// Comment endpoints
//
// All routes are nested under a ticket:
//   POST   /tickets/:ticketId/comments           — add comment (optionally with files)
//   GET    /tickets/:ticketId/comments           — list comments for a ticket
//   GET    /tickets/:ticketId/comments/:id       — get single comment
//   DELETE /tickets/:ticketId/comments/:id       — delete comment (author / admin)
//   POST   /tickets/:ticketId/comments/:id/attachments — upload files to existing comment

const express = require('express');
const { body, validationResult } = require('express-validator');
const Comment = require('../models/Comment');
const Ticket = require('../models/Ticket');
const protect = require('../middleware/auth');
const authorize = require('../middleware/rbac');
const upload = require('../config/upload');
const { sendNewComment } = require('../services/emailService');

// mergeParams: true lets us access :ticketId from the parent router
const router = express.Router({ mergeParams: true });

// All comment routes require authentication
router.use(protect);

// ---------- Helpers ----------

/**
 * Build a file-metadata object from a multer file for storing in the
 * comment's `attachments` array.
 */
const toAttachment = (file) => ({
  filename: file.originalname,
  path: file.path,
  mimetype: file.mimetype,
  size: file.size,
});

/**
 * Multer error handler — translates multer-specific errors into
 * user-friendly JSON responses.
 */
const handleMulterError = (err, req, res, next) => {
  if (err) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File too large. Maximum size is 5 MB.' });
    }
    return res.status(400).json({ message: err.message });
  }
  next();
};

// ──────────────────────────────────────────────
//  POST /tickets/:ticketId/comments
//  Create a comment, optionally with file attachments.
//  • Agents/Admins may set isInternal = true (internal notes).
//  • Customers can only create public comments.
// ──────────────────────────────────────────────
router.post(
  '/',
  upload.array('files', 5),
  handleMulterError,
  [
    body('body').trim().notEmpty().withMessage('Comment body is required'),
    body('isInternal')
      .optional()
      .isBoolean()
      .withMessage('isInternal must be a boolean'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      // Verify the ticket exists
      const ticket = await Ticket.findById(req.params.ticketId);
      if (!ticket) {
        return res.status(404).json({ message: 'Ticket not found' });
      }

      // Customers can only comment on their own tickets
      if (
        req.user.role === 'customer' &&
        ticket.createdBy.toString() !== req.user._id.toString()
      ) {
        return res.status(403).json({ message: 'Access denied' });
      }

      // Customers cannot create internal comments
      let isInternal = req.body.isInternal === 'true' || req.body.isInternal === true;
      if (req.user.role === 'customer' && isInternal) {
        return res
          .status(403)
          .json({ message: 'Customers cannot create internal comments' });
      }

      const attachments = (req.files || []).map(toAttachment);

      const comment = await Comment.create({
        ticket: req.params.ticketId,
        author: req.user._id,
        body: req.body.body,
        isInternal,
        attachments,
      });

      // Populate author before responding
      await comment.populate('author', 'name email role');

      // Send email if public comment
      if (!isInternal) {
        // Collect recipients: ticket creator + assigned agent (if any)
        await ticket.populate('createdBy', 'email');
        await ticket.populate('assignedTo', 'email');
        
        const recipients = [ticket.createdBy.email];
        if (ticket.assignedTo) {
          recipients.push(ticket.assignedTo.email);
        }
        
        // Don't send to the person who made the comment
        const uniqueRecipients = [...new Set(recipients)].filter(
          (email) => email !== req.user.email
        );

        if (uniqueRecipients.length > 0) {
          sendNewComment(uniqueRecipients, ticket, comment);
        }
      }

      res.status(201).json(comment);
    } catch (error) {
      console.error('Create comment error:', error.message);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// ──────────────────────────────────────────────
//  GET /tickets/:ticketId/comments
//  List all comments for a ticket.
//  • Customers see only public comments (isInternal: false).
//  • Agents/Admins see everything.
// ──────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.ticketId);
    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Customers can only view comments on their own tickets
    if (
      req.user.role === 'customer' &&
      ticket.createdBy.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const filter = { ticket: req.params.ticketId };

    // Hide internal comments from customers
    if (req.user.role === 'customer') {
      filter.isInternal = false;
    }

    const comments = await Comment.find(filter)
      .populate('author', 'name email role')
      .sort({ createdAt: 1 });

    res.json(comments);
  } catch (error) {
    console.error('List comments error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ──────────────────────────────────────────────
//  GET /tickets/:ticketId/comments/:id
//  Get a single comment.
// ──────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const comment = await Comment.findById(req.params.id).populate(
      'author',
      'name email role'
    );

    if (!comment) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    // Verify comment belongs to this ticket
    if (comment.ticket.toString() !== req.params.ticketId) {
      return res.status(404).json({ message: 'Comment not found on this ticket' });
    }

    // Customers cannot see internal comments
    if (req.user.role === 'customer' && comment.isInternal) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json(comment);
  } catch (error) {
    console.error('Get comment error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ──────────────────────────────────────────────
//  POST /tickets/:ticketId/comments/:id/attachments
//  Upload files to an existing comment.
//  Accessible by: comment author, agent, admin
// ──────────────────────────────────────────────
router.post(
  '/:id/attachments',
  upload.array('files', 5),
  handleMulterError,
  async (req, res) => {
    try {
      const comment = await Comment.findById(req.params.id);
      if (!comment) {
        return res.status(404).json({ message: 'Comment not found' });
      }

      if (comment.ticket.toString() !== req.params.ticketId) {
        return res.status(404).json({ message: 'Comment not found on this ticket' });
      }

      // Only the comment author, agents, or admins can add attachments
      if (
        req.user.role === 'customer' &&
        comment.author.toString() !== req.user._id.toString()
      ) {
        return res.status(403).json({ message: 'Access denied' });
      }

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ message: 'No files uploaded' });
      }

      const newAttachments = req.files.map(toAttachment);
      comment.attachments.push(...newAttachments);
      await comment.save();

      await comment.populate('author', 'name email role');

      res.json(comment);
    } catch (error) {
      console.error('Comment attachment error:', error.message);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// ──────────────────────────────────────────────
//  DELETE /tickets/:ticketId/comments/:id
//  Delete a comment.
//  Accessible by: comment author, admin
// ──────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    if (comment.ticket.toString() !== req.params.ticketId) {
      return res.status(404).json({ message: 'Comment not found on this ticket' });
    }

    // Only the author or an admin can delete
    if (
      req.user.role !== 'admin' &&
      comment.author.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: 'Access denied' });
    }

    await comment.deleteOne();
    res.json({ message: 'Comment deleted' });
  } catch (error) {
    console.error('Delete comment error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
