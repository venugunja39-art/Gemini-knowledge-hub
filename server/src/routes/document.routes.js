const express = require('express');
const Document = require('../models/document');
const Activity = require('../models/activity');
const User = require('../models/user');
const authMiddleware = require('../middleware/authMiddleware');
const { requireAdmin, canAccessDocument } = require('../middleware/roleMiddleware');
const geminiService = require('../services/geminiService');

const router = express.Router();

// Get all documents with pagination and filters
router.get('/', authMiddleware, async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 10, 
      search = '', 
      tags = '', 
      author = '',
      sortBy = 'updatedAt',
      sortOrder = 'desc'
    } = req.query;

    const user = await User.findById(req.user.id);
    let query = {};

    // Build search query
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { content: { $regex: search, $options: 'i' } },
        { summary: { $regex: search, $options: 'i' } },
        { aiSummary: { $regex: search, $options: 'i' } }
      ];
    }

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

    const options = {
      page: parseInt(page),
      limit: parseInt(limit),
      sort: { [sortBy]: sortOrder === 'desc' ? -1 : 1 },
      populate: [
        { path: 'createdBy', select: 'name email role' },
        { path: 'lastEditedBy', select: 'name email' }
      ]
    };

    const documents = await Document.paginate(query, options);

    res.json({
      documents: documents.docs,
      totalPages: documents.totalPages,
      currentPage: documents.page,
      totalDocs: documents.totalDocs,
      hasNextPage: documents.hasNextPage,
      hasPrevPage: documents.hasPrevPage
    });
  } catch (error) {
    console.error('Get documents error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get single document by ID
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id)
      .populate('createdBy', 'name email role')
      .populate('lastEditedBy', 'name email')
      .populate('versions.editedBy', 'name email');

    if (!document) {
      return res.status(404).json({ msg: 'Document not found' });
    }

    const user = await User.findById(req.user.id);
    
    // Check access permissions
    if (user.role !== 'admin' && document.createdBy._id.toString() !== req.user.id && !document.isPublic) {
      return res.status(403).json({ msg: 'Access denied' });
    }

    // Increment view count
    document.viewCount += 1;
    await document.save();

    // Log activity
    await Activity.create({
      user: req.user.id,
      document: document._id,
      action: 'viewed'
    });

    res.json(document);
  } catch (error) {
    console.error('Get document error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Create new document
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { title, content, tags = [], isPublic = true } = req.body;

    if (!title || !content) {
      return res.status(400).json({ msg: 'Title and content are required' });
    }

    // Generate AI summary and tags
    const aiSummary = await geminiService.generateSummary(content, title);
    const aiTags = await geminiService.generateTags(content, title);
    const embedding = await geminiService.generateEmbedding(`${title} ${content}`);

    const document = new Document({
      title,
      content,
      tags: Array.isArray(tags) ? tags : [],
      aiSummary,
      aiTags,
      embedding,
      createdBy: req.user.id,
      lastEditedBy: req.user.id,
      isPublic
    });

    // Add initial version
    document.versions.push({
      version: 1,
      title,
      content,
      summary: aiSummary,
      tags: Array.isArray(tags) ? tags : [],
      editedBy: req.user.id,
      editedAt: new Date()
    });

    await document.save();

    // Log activity
    await Activity.create({
      user: req.user.id,
      document: document._id,
      action: 'created',
      details: { newTitle: title }
    });

    await document.populate([
      { path: 'createdBy', select: 'name email role' },
      { path: 'lastEditedBy', select: 'name email' }
    ]);

    res.status(201).json(document);
  } catch (error) {
    console.error('Create document error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Update document
router.put('/:id', authMiddleware, canAccessDocument, async (req, res) => {
  try {
    const { title, content, tags, isPublic, summary } = req.body;
    const document = req.document;
    const previousTitle = document.title;

    // Prepare update data
    const updateData = {};
    const fieldsChanged = [];

    if (title && title !== document.title) {
      updateData.title = title;
      fieldsChanged.push('title');
    }
    if (content && content !== document.content) {
      updateData.content = content;
      fieldsChanged.push('content');
    }
    if (tags && JSON.stringify(tags) !== JSON.stringify(document.tags)) {
      updateData.tags = tags;
      fieldsChanged.push('tags');
    }
    if (typeof isPublic === 'boolean' && isPublic !== document.isPublic) {
      document.isPublic = isPublic;
      fieldsChanged.push('visibility');
    }
    if (summary && summary !== document.summary) {
      updateData.summary = summary;
      fieldsChanged.push('summary');
    }

    if (Object.keys(updateData).length === 0 && fieldsChanged.length === 0) {
      return res.status(400).json({ msg: 'No changes detected' });
    }

    // Generate new AI content if content changed
    if (updateData.content || updateData.title) {
      const newContent = updateData.content || document.content;
      const newTitle = updateData.title || document.title;
      
      updateData.aiSummary = await geminiService.generateSummary(newContent, newTitle);
      updateData.aiTags = await geminiService.generateTags(newContent, newTitle);
      updateData.embedding = await geminiService.generateEmbedding(`${newTitle} ${newContent}`);
    }

    // Add new version and update document
    document.addVersion(updateData, req.user.id);
    await document.save();

    // Log activity
    await Activity.create({
      user: req.user.id,
      document: document._id,
      action: 'updated',
      details: {
        previousTitle,
        newTitle: document.title,
        fieldsChanged,
        version: document.currentVersion
      }
    });

    await document.populate([
      { path: 'createdBy', select: 'name email role' },
      { path: 'lastEditedBy', select: 'name email' }
    ]);

    res.json(document);
  } catch (error) {
    console.error('Update document error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Delete document
router.delete('/:id', authMiddleware, canAccessDocument, async (req, res) => {
  try {
    const document = req.document;
    const documentTitle = document.title;

    await Document.findByIdAndDelete(req.params.id);

    // Log activity
    await Activity.create({
      user: req.user.id,
      document: req.params.id,
      action: 'deleted',
      details: { previousTitle: documentTitle }
    });

    res.json({ msg: 'Document deleted successfully' });
  } catch (error) {
    console.error('Delete document error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get document versions
router.get('/:id/versions', authMiddleware, canAccessDocument, async (req, res) => {
  try {
    const document = req.document;
    await document.populate('versions.editedBy', 'name email');
    
    res.json({
      documentId: document._id,
      currentVersion: document.currentVersion,
      versions: document.versions
    });
  } catch (error) {
    console.error('Get versions error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Generate AI summary for existing document
router.post('/:id/ai-summary', authMiddleware, canAccessDocument, async (req, res) => {
  try {
    const document = req.document;
    const aiSummary = await geminiService.generateSummary(document.content, document.title);
    
    document.aiSummary = aiSummary;
    await document.save();

    res.json({ aiSummary });
  } catch (error) {
    console.error('AI summary error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Generate AI tags for existing document
router.post('/:id/ai-tags', authMiddleware, canAccessDocument, async (req, res) => {
  try {
    const document = req.document;
    const aiTags = await geminiService.generateTags(document.content, document.title);
    
    document.aiTags = aiTags;
    await document.save();

    res.json({ aiTags });
  } catch (error) {
    console.error('AI tags error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;