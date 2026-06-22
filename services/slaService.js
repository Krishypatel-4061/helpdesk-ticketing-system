// SLA deadline calculation logic
//
// Defines response and resolution targets per priority level.
// All durations are in HOURS.
//
// ┌──────────┬──────────────────┬───────────────────┐
// │ Priority │ Response Target  │ Resolution Target │
// ├──────────┼──────────────────┼───────────────────┤
// │ urgent   │ 1 hour           │ 4 hours           │
// │ high     │ 4 hours          │ 8 hours           │
// │ medium   │ 8 hours          │ 24 hours          │
// │ low      │ 24 hours         │ 72 hours          │
// └──────────┴──────────────────┴───────────────────┘

const SLA_TARGETS = {
  urgent: { responseHours: 1, resolutionHours: 4 },
  high: { responseHours: 4, resolutionHours: 8 },
  medium: { responseHours: 8, resolutionHours: 24 },
  low: { responseHours: 24, resolutionHours: 72 },
};

/**
 * Given a priority and an optional creation date, return
 * { responseDeadline, resolutionDeadline } as Date objects.
 *
 * @param {string} priority  - One of: urgent, high, medium, low
 * @param {Date}   [from]    - Base timestamp (defaults to now)
 * @returns {{ responseDeadline: Date, resolutionDeadline: Date }}
 */
function calculateDeadlines(priority, from = new Date()) {
  const targets = SLA_TARGETS[priority];
  if (!targets) {
    throw new Error(`Unknown priority "${priority}" — cannot calculate SLA`);
  }

  const base = new Date(from);

  const responseDeadline = new Date(
    base.getTime() + targets.responseHours * 60 * 60 * 1000
  );
  const resolutionDeadline = new Date(
    base.getTime() + targets.resolutionHours * 60 * 60 * 1000
  );

  return { responseDeadline, resolutionDeadline };
}

/**
 * Check whether a ticket has breached its SLA deadlines.
 *
 * @param {Object} ticket - A Ticket document
 * @returns {{ responseBreached: boolean, resolutionBreached: boolean }}
 */
function checkBreach(ticket) {
  const now = new Date();

  // A ticket is only checked for breaches if it isn't already closed/resolved
  const terminalStatuses = ['resolved', 'closed'];
  const isTerminal = terminalStatuses.includes(ticket.status);

  const responseBreached =
    ticket.responseDeadline && !isTerminal && now > ticket.responseDeadline;

  // For resolution breach, if ticket is resolved, compare resolvedAt
  let resolutionBreached = false;
  if (ticket.resolutionDeadline) {
    if (isTerminal && ticket.resolvedAt) {
      resolutionBreached = ticket.resolvedAt > ticket.resolutionDeadline;
    } else if (!isTerminal) {
      resolutionBreached = now > ticket.resolutionDeadline;
    }
  }

  return { responseBreached, resolutionBreached };
}

module.exports = {
  SLA_TARGETS,
  calculateDeadlines,
  checkBreach,
};
