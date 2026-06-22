const User = require('../models/User');
const Ticket = require('../models/Ticket');

/**
 * Finds the agent with the lowest number of active tickets (open or in_progress)
 * and returns their ObjectId. Returns null if no agents are found.
 * 
 * @returns {Promise<mongoose.Types.ObjectId|null>}
 */
exports.getLeastBurdenedAgent = async () => {
  try {
    // Find all users with the 'agent' role
    const agents = await User.find({ role: 'agent' }).lean();
    
    if (!agents || agents.length === 0) {
      return null;
    }

    // Aggregate active tickets count per agent
    const ticketCounts = await Ticket.aggregate([
      {
        $match: {
          status: { $in: ['open', 'in_progress'] },
          assignedTo: { $ne: null }
        }
      },
      {
        $group: {
          _id: '$assignedTo',
          count: { $sum: 1 }
        }
      }
    ]);

    // Map counts to a dictionary for quick lookup
    const countMap = {};
    ticketCounts.forEach(t => {
      countMap[t._id.toString()] = t.count;
    });

    // Find the agent with the lowest count
    let leastBurdened = null;
    let minCount = Infinity;

    for (const agent of agents) {
      const count = countMap[agent._id.toString()] || 0;
      if (count < minCount) {
        minCount = count;
        leastBurdened = agent._id;
      }
    }

    return leastBurdened;
  } catch (error) {
    console.error('Error in auto-assignment engine:', error.message);
    return null; // Fail gracefully, leave unassigned
  }
};
