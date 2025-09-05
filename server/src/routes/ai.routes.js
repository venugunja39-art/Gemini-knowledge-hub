const express = require('express');
const Document = require('../models/document');
const User = require('../models/user');
const authMiddleware = require('../middleware/authMiddleware');
const geminiService = require('../services/geminiService');

const router = express.Router();

// Q&A endpoint - Ask questions about documents
router.post('/ask', authMiddleware, async (req, res) => {
  try {
    const { question, documentIds = [], includeAll = false } = req.body;

    if (!question || !question.trim()) {
      return res.status(400).json({ msg: 'Question is required' });
    }

    const user = await User.findById(req.user.id);
    let query = {};

    // Determine which documents to include
    if (includeAll) {
      // Include all accessible documents
      if (user.role !== 'admin') {
        query.$or = [
          { createdBy: req.user.id },
          { isPublic: true }
        ];
      }
    } else if (documentIds.length > 0) {
      // Include specific documents
      query._id = { $in: documentIds };
      if (user.role !== 'admin') {
        query.$or = [
          { createdBy: req.user.id },
          { isPublic: true }
        ];
      }
    } else {
      // Default: include user's documents and public ones
      if (user.role !== 'admin') {
        query.$or = [
          { createdBy: req.user.id },
          { isPublic: true }
        ];
      }
    }

    // Get relevant documents
    const documents = await Document.find(query)
      .populate('createdBy', 'name email')
      .select('title content summary aiSummary tags aiTags createdBy createdAt')
      .limit(20) // Limit to prevent token overflow
      .sort({ updatedAt: -1 });

    if (documents.length === 0) {
      return res.json({
        question,
        answer: "I don't have access to any documents to answer your question. Please make sure you have documents in your knowledge base.",
        documentsUsed: [],
        confidence: 'low'
      });
    }

    // Get AI answer
    const answer = await geminiService.answerQuestion(question, documents);

    // Determine confidence based on answer content
    let confidence = 'medium';
    if (answer.toLowerCase().includes("i don't have") || 
        answer.toLowerCase().includes("not found") ||
        answer.toLowerCase().includes("unable to")) {
      confidence = 'low';
    } else if (answer.length > 200 && documents.length >= 3) {
      confidence = 'high';
    }

    res.json({
      question,
      answer,
      documentsUsed: documents.map(doc => ({
        id: doc._id,
        title: doc.title,
        author: doc.createdBy.name,
        createdAt: doc.createdAt
      })),
      confidence,
      totalDocumentsSearched: documents.length
    });
  } catch (error) {
    console.error('AI Q&A error:', error);
    res.status(500).json({ msg: 'Server error processing your question' });
  }
});

// Get AI suggestions for improving a document
router.post('/suggest-improvements', authMiddleware, async (req, res) => {
  try {
    const { documentId } = req.body;

    if (!documentId) {
      return res.status(400).json({ msg: 'Document ID is required' });
    }

    const document = await Document.findById(documentId);
    if (!document) {
      return res.status(404).json({ msg: 'Document not found' });
    }

    const user = await User.findById(req.user.id);
    
    // Check access permissions
    if (user.role !== 'admin' && document.createdBy.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Access denied' });
    }

    // Generate improvement suggestions
    const prompt = `
      Please analyze the following document and provide specific suggestions for improvement:
      
      Title: ${document.title}
      Content: ${document.content}
      Current Tags: ${document.tags.join(', ')}
      
      Provide suggestions in the following categories:
      1. Content Structure & Clarity
      2. Missing Information
      3. Better Tags/Keywords
      4. Formatting Improvements
      
      Be specific and actionable in your suggestions.
    `;

    const suggestions = await geminiService.model?.generateContent(prompt);
    const suggestionsText = suggestions ? await suggestions.response.text() : 'AI suggestions unavailable';

    res.json({
      documentId,
      documentTitle: document.title,
      suggestions: suggestionsText,
      generatedAt: new Date()
    });
  } catch (error) {
    console.error('AI suggestions error:', error);
    res.status(500).json({ msg: 'Server error generating suggestions' });
  }
});

// Generate related documents suggestions
router.get('/related/:documentId', authMiddleware, async (req, res) => {
  try {
    const { documentId } = req.params;
    const { limit = 5 } = req.query;

    const document = await Document.findById(documentId);
    if (!document) {
      return res.status(404).json({ msg: 'Document not found' });
    }

    const user = await User.findById(req.user.id);
    
    // Check access permissions
    if (user.role !== 'admin' && document.createdBy.toString() !== req.user.id && !document.isPublic) {
      return res.status(403).json({ msg: 'Access denied' });
    }

    // Find related documents based on tags and semantic similarity
    let query = {
      _id: { $ne: documentId }, // Exclude current document
      $or: [
        { tags: { $in: document.tags } },
        { aiTags: { $in: document.aiTags } },
        { tags: { $in: document.aiTags } },
        { aiTags: { $in: document.tags } }
      ]
    };

    // Role-based filtering
    if (user.role !== 'admin') {
      query.$and = [
        query,
        {
          $or: [
            { createdBy: req.user.id },
            { isPublic: true }
          ]
        }
      ];
    }

    const relatedDocs = await Document.find(query)
      .populate('createdBy', 'name email')
      .select('title summary aiSummary tags aiTags createdBy createdAt updatedAt embedding')
      .limit(parseInt(limit) * 2); // Get more to filter by similarity

    // If we have embeddings, sort by semantic similarity
    let finalResults = relatedDocs;
    if (document.embedding && document.embedding.length > 0) {
      const docsWithSimilarity = relatedDocs
        .filter(doc => doc.embedding && doc.embedding.length > 0)
        .map(doc => ({
          document: doc,
          similarity: geminiService.cosineSimilarity(document.embedding, doc.embedding)
        }))
        .sort((a, b) => b.similarity - a.similarity);

      finalResults = docsWithSimilarity
        .slice(0, parseInt(limit))
        .map(item => ({
          ...item.document.toObject(),
          similarityScore: item.similarity
        }));
    } else {
      finalResults = relatedDocs.slice(0, parseInt(limit));
    }

    res.json({
      sourceDocument: {
        id: document._id,
        title: document.title
      },
      relatedDocuments: finalResults,
      totalFound: relatedDocs.length
    });
  } catch (error) {
    console.error('Related documents error:', error);
    res.status(500).json({ msg: 'Server error finding related documents' });
  }
});

// Batch process documents for AI enhancement
router.post('/batch-enhance', authMiddleware, async (req, res) => {
  try {
    const { documentIds, operations = ['summary', 'tags'] } = req.body;

    if (!documentIds || !Array.isArray(documentIds) || documentIds.length === 0) {
      return res.status(400).json({ msg: 'Document IDs array is required' });
    }

    const user = await User.findById(req.user.id);
    let query = { _id: { $in: documentIds } };

    // Role-based filtering
    if (user.role !== 'admin') {
      query.createdBy = req.user.id;
    }

    const documents = await Document.find(query);
    
    if (documents.length === 0) {
      return res.status(404).json({ msg: 'No accessible documents found' });
    }

    const results = [];

    for (const doc of documents) {
      const result = {
        documentId: doc._id,
        title: doc.title,
        operations: {}
      };

      try {
        if (operations.includes('summary')) {
          const aiSummary = await geminiService.generateSummary(doc.content, doc.title);
          doc.aiSummary = aiSummary;
          result.operations.summary = aiSummary;
        }

        if (operations.includes('tags')) {
          const aiTags = await geminiService.generateTags(doc.content, doc.title);
          doc.aiTags = aiTags;
          result.operations.tags = aiTags;
        }

        if (operations.includes('embedding')) {
          const embedding = await geminiService.generateEmbedding(`${doc.title} ${doc.content}`);
          doc.embedding = embedding;
          result.operations.embedding = 'generated';
        }

        await doc.save();
        result.status = 'success';
      } catch (error) {
        console.error(`Error processing document ${doc._id}:`, error);
        result.status = 'error';
        result.error = error.message;
      }

      results.push(result);
    }

    res.json({
      processedDocuments: results.length,
      successCount: results.filter(r => r.status === 'success').length,
      errorCount: results.filter(r => r.status === 'error').length,
      results
    });
  } catch (error) {
    console.error('Batch enhance error:', error);
    res.status(500).json({ msg: 'Server error in batch processing' });
  }
});

module.exports = router;