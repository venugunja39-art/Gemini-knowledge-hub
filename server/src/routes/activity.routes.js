const express = require('express');
const Activity = require('../models/activity');
const Document = require('../models/document');
const User = require('../models/user');
const authMiddleware = require('../middleware/authMiddleware');
const { requireAdmin } = require('../middleware/roleMiddleware');

const router = express.Router();

// Get team activity feed
router.get('/feed', authMiddleware, async (req, res) => {
  try {
    const { limit = 10, page = 1 } = req.query;
    const user = await User.findById(req.user.id);

    let query = {};
    
    // If not admin, only show activities for documents user can access
    if (user.role !== 'admin') {
      // Get documents user can access
      const accessibleDocs = await Document.find({
        $or: [
          { createdBy: req.user.id },
          { isPublic: true }
        ]
      }).select('_id');
      
      const docIds = accessibleDocs.map(doc => doc._id);
      query.document = { $in: docIds };
    }

    const activities = await Activity.find(query)
      .populate('user', 'name email role')
      .populate('document', 'title')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const totalCount = await Activity.countDocuments(query);

    // Format activities for display
    const formattedActivities = activities.map(activity => ({
      id: activity._id,
      user: {
        id: activity.user._id,
        name: activity.user.name,
        email: activity.user.email,
        role: activity.user.role
      },
      document: activity.document ? {
        id: activity.document._id,
        title: activity.document.title
      } : null,
      action: activity.action,
      details: activity.details,
      timestamp: activity.createdAt,
      timeAgo: getTimeAgo(activity.createdAt)
    }));

    res.json({
      activities: formattedActivities,
      totalCount,
      page: parseInt(page),
      totalPages: Math.ceil(totalCount / parseInt(limit)),
      hasMore: totalCount > parseInt(page) * parseInt(limit)
    });
  } catch (error) {
    console.error('Activity feed error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get user's own activity
router.get('/my-activity', authMiddleware, async (req, res) => {
  try {
    const { limit = 20, page = 1, action = '' } = req.query;
    
    let query = { user: req.user.id };
    
    if (action) {
      query.action = action;
    }

    const activities = await Activity.find(query)
      .populate('document', 'title')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const totalCount = await Activity.countDocuments(query);

    const formattedActivities = activities.map(activity => ({
      id: activity._id,
      document: activity.document ? {
        id: activity.document._id,
        title: activity.document.title
      } : null,
      action: activity.action,
      details: activity.details,
      timestamp: activity.createdAt,
      timeAgo: getTimeAgo(activity.createdAt)
    }));

    res.json({
      activities: formattedActivities,
      totalCount,
      page: parseInt(page),
      totalPages: Math.ceil(totalCount / parseInt(limit)),
      hasMore: totalCount > parseInt(page) * parseInt(limit)
    });
  } catch (error) {
    console.error('My activity error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get document activity history
router.get('/document/:documentId', authMiddleware, async (req, res) => {
  try {
    const { documentId } = req.params;
    const { limit = 20, page = 1 } = req.query;

    // Check if user can access the document
    const document = await Document.findById(documentId);
    if (!document) {
      return res.status(404).json({ msg: 'Document not found' });
    }

    const user = await User.findById(req.user.id);
    if (user.role !== 'admin' && document.createdBy.toString() !== req.user.id && !document.isPublic) {
      return res.status(403).json({ msg: 'Access denied' });
    }

    const activities = await Activity.find({ document: documentId })
      .populate('user', 'name email role')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const totalCount = await Activity.countDocuments({ document: documentId });

    const formattedActivities = activities.map(activity => ({
      id: activity._id,
      user: {
        id: activity.user._id,
        name: activity.user.name,
        email: activity.user.email,
        role: activity.user.role
      },
      action: activity.action,
      details: activity.details,
      timestamp: activity.createdAt,
      timeAgo: getTimeAgo(activity.createdAt)
    }));

    res.json({
      documentId,
      documentTitle: document.title,
      activities: formattedActivities,
      totalCount,
      page: parseInt(page),
      totalPages: Math.ceil(totalCount / parseInt(limit)),
      hasMore: totalCount > parseInt(page) * parseInt(limit)
    });
  } catch (error) {
    console.error('Document activity error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get activity statistics (admin only)
router.get('/stats', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { days = 30 } = req.query;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(days));

    // Activity counts by action
    const actionStats = await Activity.aggregate([
      { $match: { createdAt: { $gte: startDate } } },
      { $group: { _id: '$action', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]);

    // Daily activity trend
    const dailyStats = await Activity.aggregate([
      { $match: { createdAt: { $gte: startDate } } },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
            day: { $dayOfMonth: '$createdAt' }
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
    ]);

    // Most active users
    const userStats = await Activity.aggregate([
      { $match: { createdAt: { $gte: startDate } } },
      { $group: { _id: '$user', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: '$user' },
      {
        $project: {
          userId: '$_id',
          name: '$user.name',
          email: '$user.email',
          role: '$user.role',
          activityCount: '$count'
        }
      }
    ]);

    // Most active documents
    const documentStats = await Activity.aggregate([
      { $match: { createdAt: { $gte: startDate } } },
      { $group: { _id: '$document', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'documents',
          localField: '_id',
          foreignField: '_id',
          as: 'document'
        }
      },
      { $unwind: '$document' },
      {
        $project: {
          documentId: '$_id',
          title: '$document.title',
          activityCount: '$count'
        }
      }
    ]);

    res.json({
      period: `Last ${days} days`,
      actionStats: actionStats.map(stat => ({
        action: stat._id,
        count: stat.count
      })),
      dailyTrend: dailyStats.map(stat => ({
        date: `${stat._id.year}-${String(stat._id.month).padStart(2, '0')}-${String(stat._id.day).padStart(2, '0')}`,
        count: stat.count
      })),
      mostActiveUsers: userStats,
      mostActiveDocuments: documentStats,
      totalActivities: await Activity.countDocuments({ createdAt: { $gte: startDate } })
    });
  } catch (error) {
    console.error('Activity stats error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Helper function to calculate time ago
function getTimeAgo(date) {
  const now = new Date();
  const diffInSeconds = Math.floor((now - date) / 1000);
  
  if (diffInSeconds < 60) {
    return 'just now';
  } else if (diffInSeconds < 3600) {
    const minutes = Math.floor(diffInSeconds / 60);
    return `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
  } else if (diffInSeconds < 86400) {
    const hours = Math.floor(diffInSeconds / 3600);
    return `${hours} hour${hours > 1 ? 's' : ''} ago`;
  } else if (diffInSeconds < 2592000) {
    const days = Math.floor(diffInSeconds / 86400);
    return `${days} day${days > 1 ? 's' : ''} ago`;
  } else {
    return date.toLocaleDateString();
  }
}

module.exports = router;