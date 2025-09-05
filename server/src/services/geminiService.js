const { GoogleGenerativeAI } = require('@google/generative-ai');

class GeminiService {
  constructor() {
    if (!process.env.GEMINI_API_KEY) {
      console.warn('⚠️ GEMINI_API_KEY not found. AI features will be disabled.');
      this.genAI = null;
      return;
    }
    
    this.genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    this.model = this.genAI.getGenerativeModel({ model: 'gemini-pro' });
  }

  async generateSummary(content, title = '') {
    if (!this.genAI) {
      return 'AI service unavailable - summary generation disabled';
    }

    try {
      const prompt = `
        Please provide a concise summary (2-3 sentences) of the following document:
        
        Title: ${title}
        Content: ${content}
        
        Focus on the main points and key takeaways. Keep it professional and informative.
      `;

      const result = await this.model.generateContent(prompt);
      const response = await result.response;
      return response.text().trim();
    } catch (error) {
      console.error('Gemini summary generation error:', error);
      return 'Unable to generate summary at this time';
    }
  }

  async generateTags(content, title = '') {
    if (!this.genAI) {
      return [];
    }

    try {
      const prompt = `
        Generate 3-5 relevant tags for the following document. Return only the tags separated by commas, no additional text:
        
        Title: ${title}
        Content: ${content}
        
        Tags should be:
        - Single words or short phrases
        - Relevant to the content
        - Useful for categorization
        - Professional and appropriate
      `;

      const result = await this.model.generateContent(prompt);
      const response = await result.response;
      const tagsText = response.text().trim();
      
      // Parse tags from response
      const tags = tagsText
        .split(',')
        .map(tag => tag.trim().toLowerCase())
        .filter(tag => tag.length > 0 && tag.length < 30)
        .slice(0, 5); // Limit to 5 tags
      
      return tags;
    } catch (error) {
      console.error('Gemini tag generation error:', error);
      return [];
    }
  }

  async answerQuestion(question, documents) {
    if (!this.genAI) {
      return 'AI service unavailable - Q&A feature disabled';
    }

    try {
      // Prepare context from documents
      const context = documents.map(doc => `
        Title: ${doc.title}
        Summary: ${doc.summary || doc.aiSummary}
        Content: ${doc.content.substring(0, 1000)}...
        Tags: ${doc.tags.join(', ')}
      `).join('\n\n---\n\n');

      const prompt = `
        Based on the following knowledge base documents, please answer this question: "${question}"
        
        Knowledge Base:
        ${context}
        
        Instructions:
        - Use only information from the provided documents
        - If the answer isn't in the documents, say so clearly
        - Cite which document(s) you're referencing
        - Be concise but comprehensive
        - If multiple documents are relevant, synthesize the information
      `;

      const result = await this.model.generateContent(prompt);
      const response = await result.response;
      return response.text().trim();
    } catch (error) {
      console.error('Gemini Q&A error:', error);
      return 'Unable to process your question at this time. Please try again later.';
    }
  }

  async generateEmbedding(text) {
    // Note: Gemini doesn't provide embeddings directly
    // For semantic search, you'd typically use a dedicated embedding model
    // For now, we'll return a simple hash-based approach
    if (!text) return [];
    
    // Simple text-to-vector conversion (for demo purposes)
    // In production, use proper embedding models like OpenAI embeddings or sentence-transformers
    const words = text.toLowerCase().split(/\s+/);
    const embedding = new Array(100).fill(0);
    
    words.forEach((word, index) => {
      const hash = this.simpleHash(word);
      embedding[hash % 100] += 1;
    });
    
    // Normalize
    const magnitude = Math.sqrt(embedding.reduce((sum, val) => sum + val * val, 0));
    return magnitude > 0 ? embedding.map(val => val / magnitude) : embedding;
  }

  simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash);
  }

  // Calculate cosine similarity between two embeddings
  cosineSimilarity(embedding1, embedding2) {
    if (embedding1.length !== embedding2.length) return 0;
    
    let dotProduct = 0;
    let norm1 = 0;
    let norm2 = 0;
    
    for (let i = 0; i < embedding1.length; i++) {
      dotProduct += embedding1[i] * embedding2[i];
      norm1 += embedding1[i] * embedding1[i];
      norm2 += embedding2[i] * embedding2[i];
    }
    
    return dotProduct / (Math.sqrt(norm1) * Math.sqrt(norm2));
  }
}

module.exports = new GeminiService();