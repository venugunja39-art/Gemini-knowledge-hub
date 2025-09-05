const express = require('express');
const Document = require('../models/document');
const User = require('../models/user');
const authMiddleware = require('../middleware/authMiddleware');
const geminiService = require('../services/geminiService');

const router = express.Router();

// Regular text search
router.get('/text', authMiddleware, async (req, res) => {
  try {
    const { 
      q = '', 
      tags = '', 
      author = '',
      page = 1, 
      limit = 10,
      sortBy = 'relevance' 
    } = req.query;

    if (!q.trim()) {
      return res.status(400).json({ msg: 'Search query is required' });
    }

    const user = await User.findById(req.user.id);
    let query = {};

    // Text search across multiple fields
    query.$text = { $search: q };

    // Filter by tags
    if (tags) {
      const tagArray = tags.split(',').map(tag => tag.trim());
      query.tags = { $in: tagArray };
    }

    // Filter by author
    if (author) {
      query.createdBy = author;
    }

    // Role-based filtering
    if (user.role !== 'admin') {
      query.$or = [
        { createdBy: req.user.id },
        { isPublic: true }
      ];
    }

    let sortOptions = {};
    if (sortBy === 'relevance') {
      sortOptions = { score: { $meta: 'textScore' } };
    } else if (sortBy === 'date') {
      sortOptions = { updatedAt: -1 };
    } else if (sortBy === 'title') {
      sortOptions = { title: 1 };
    }

    const documents = await Document.find(query)
      .select('title content summary aiSummary tags aiTags createdBy lastEditedBy createdAt updatedAt viewCount')
      .populate('createdBy', 'name email')
      .populate('lastEditedBy', 'name email')
      .sort(sortOptions)
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const totalCount = await Document.countDocuments(query);

    res.json({
      query: q,
      results: documents,
      totalResults: totalCount,
      page: parseInt(page),
      totalPages: Math.ceil(totalCount / parseInt(limit)),
      hasMore: totalCount > parseInt(page) * parseInt(limit)
    });
  } catch (error) {
    console.error('Text search error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Semantic search using embeddings
router.get('/semantic', authMiddleware, async (req, res) => {
  try {
    const { 
      q = '', 
      limit = 10,
      threshold = 0.1 
    } = req.query;

    if (!q.trim()) {
      return res.status(400).json({ msg: 'Search query is required' });
    }

    const user = await User.findById(req.user.id);
    
    // Generate embedding for search query
    const queryEmbedding = await geminiService.generateEmbedding(q);

    // Get all documents user can access
    let baseQuery = {};
    if (user.role !== 'admin') {
      baseQuery.$or = [
        { createdBy: req.user.id },
        { isPublic: true }
      ];
    }

    const documents = await Document.find(baseQuery)
      .select('title content summary aiSummary tags aiTags embedding createdBy lastEditedBy createdAt updatedAt viewCount')
      .populate('createdBy', 'name email')
      .populate('lastEditedBy', 'name email');

    // Calculate similarity scores
    const resultsWithScores = documents
      .map(doc => {
        if (!doc.embedding || doc.embedding.length === 0) {
          return { document: doc, similarity: 0 };
        }
        
        const similarity = geminiService.cosineSimilarity(queryEmbedding, doc.embedding);
        return { document: doc, similarity };
      })
      .filter(result => result.similarity >= parseFloat(threshold))
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, parseInt(limit));

    res.json({
      query: q,
      results: resultsWithScores.map(result => ({
        ...result.document.toObject(),
        similarityScore: result.similarity
      })),
      totalResults: resultsWithScores.length,
      searchType: 'semantic'
    });
  } catch (error) {
    console.error('Semantic search error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get all unique tags
router.get('/tags', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    let query = {};

    // Role-based filtering
    if (user.role !== 'admin') {
      query.$or = [
        { createdBy: req.user.id },
        { isPublic: true }
      ];
    }

    const tagAggregation = await Document.aggregate([
      { $match: query },
      { $unwind: '$tags' },
      { $group: { _id: '$tags', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 50 }
    ]);

    const aiTagAggregation = await Document.aggregate([
      { $match: query },
      { $unwind: '$aiTags' },
      { $group: { _id: '$aiTags', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 50 }
    ]);

    const userTags = tagAggregation.map(item => ({
      tag: item._id,
      count: item.count,
      type: 'user'
    }));

    const aiTags = aiTagAggregation.map(item => ({
      tag: item._id,
      count: item.count,
      type: 'ai'
    }));

    // Combine and deduplicate
    const allTags = [...userTags, ...aiTags];
    const uniqueTags = allTags.reduce((acc, current) => {
      const existing = acc.find(item => item.tag === current.tag);
      if (existing) {
        existing.count += current.count;
        if (!existing.types) existing.types = [existing.type];
        if (!existing.types.includes(current.type)) {
          existing.types.push(current.type);
        }
      } else {
        acc.push(current);
      }
      return acc;
    }, []);

    uniqueTags.sort((a, b) => b.count - a.count);

    res.json({
      tags: uniqueTags.slice(0, 30),
      totalUniqueTags: uniqueTags.length
    });
  } catch (error) {
    console.error('Get tags error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Advanced search with multiple filters
router.post('/advanced', authMiddleware, async (req, res) => {
  try {
    const {
      textQuery = '',
      tags = [],
      authors = [],
      dateRange = {},
      contentType = 'all', // 'all', 'with-summary', 'with-ai-tags'
      sortBy = 'relevance',
      page = 1,
      limit = 10
    } = req.body;

    const user = await User.findById(req.user.id);
    let query = {};

    // Text search
    if (textQuery.trim()) {
      query.$text = { $search: textQuery };
    }

    // Tag filtering
    if (tags.length > 0) {
      query.$or = [
        { tags: { $in: tags } },
        { aiTags: { $in: tags } }
      ];
    }

    // Author filtering
    if (authors.length > 0) {
      query.createdBy = { $in: authors };
    }

    // Date range filtering
    if (dateRange.start || dateRange.end) {
      query.createdAt = {};
      if (dateRange.start) query.createdAt.$gte = new Date(dateRange.start);
      if (dateRange.end) query.createdAt.$lte = new Date(dateRange.end);
    }

    // Content type filtering
    if (contentType === 'with-summary') {
      query.$or = [
        { summary: { $exists: true, $ne: '' } },
        { aiSummary: { $exists: true, $ne: '' } }
      ];
    } else if (contentType === 'with-ai-tags') {
      query.aiTags = { $exists: true, $not: { $size: 0 } };
    }

    // Role-based filtering
    if (user.role !== 'admin') {
      const roleQuery = {
        $or: [
          { createdBy: req.user.id },
          { isPublic: true }
        ]
      };
      
      if (query.$or && !query.createdBy) {
        // Combine with existing $or
        query.$and = [roleQuery, { $or: query.$or }];
        delete query.$or;
      } else {
        query = { ...query, ...roleQuery };
      }
    }

    // Sorting
    let sortOptions = {};
    if (sortBy === 'relevance' && textQuery.trim()) {
      sortOptions = { score: { $meta: 'textScore' } };
    } else if (sortBy === 'date') {
      sortOptions = { updatedAt: -1 };
    } else if (sortBy === 'title') {
      sortOptions = { title: 1 };
    } else if (sortBy === 'views') {
      sortOptions = { viewCount: -1 };
    }

    const documents = await Document.find(query)
      .populate('createdBy', 'name email role')
      .populate('lastEditedBy', 'name email')
      .sort(sortOptions)
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const totalCount = await Document.countDocuments(query);

    res.json({
      searchCriteria: req.body,
      results: documents,
      totalResults: totalCount,
      page: parseInt(page),
      totalPages: Math.ceil(totalCount / parseInt(limit)),
      hasMore: totalCount > parseInt(page) * parseInt(limit)
    });
  } catch (error) {
    console.error('Advanced search error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;