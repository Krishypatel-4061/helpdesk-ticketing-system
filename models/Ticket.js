// Mongoose schema for tickets
const mongoose = require('mongoose');

const ticketSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: ['open', 'in_progress', 'waiting', 'resolved', 'closed'],
      default: 'open',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'urgent'],
      default: 'medium',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    attachments: [
      {
        filename: String,
        path: String,
        mimetype: String,
        size: Number,
      },
    ],
    tags: [
      {
        type: String,
      },
    ],
    responseDeadline: {
      type: Date,
    },
    resolutionDeadline: {
      type: Date,
    },
    resolvedAt: {
      type: Date,
    },
  },
  {
    timestamps: true, // createdAt + updatedAt handled automatically
  }
);

// ---------- Status Transition State Machine ----------
//
//  open ──► in_progress ──► waiting ──► resolved ──► closed
//   │           │              │            │
//   │           └──────────────┘            │
//   │           (back to in_progress)       │
//   └───────────────────────────────────────┘
//                  (direct close)
//
// The map below encodes every valid "from → [to]" transition.

ticketSchema.statics.VALID_TRANSITIONS = {
  open: ['in_progress', 'closed'],
  in_progress: ['waiting', 'resolved', 'closed'],
  waiting: ['in_progress', 'closed'],
  resolved: ['closed', 'in_progress'], // re-open if customer disagrees
  closed: [], // terminal — no transitions out
};

module.exports = mongoose.model('Ticket', ticketSchema);