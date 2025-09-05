const mongoose = require('mongoose');
const mongoosePaginate = require('mongoose-paginate-v2');

const DocumentVersionSchema = new mongoose.Schema({
  version: { type: Number, required: true },
  title: { type: String, required: true },
  content: { type: String, required: true },
  summary: { type: String, default: '' },
  tags: [{ type: String, trim: true }],
  editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  editedAt: { type: Date, default: Date.now }
});

const DocumentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    content: { type: String, required: true },
    summary: { type: String, default: '' },
    tags: [{ type: String, trim: true }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    lastEditedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    
    // AI-generated fields
    aiSummary: { type: String, default: '' },
    aiTags: [{ type: String, trim: true }],
    embedding: [{ type: Number }], // For semantic search
    
    // Versioning
    currentVersion: { type: Number, default: 1 },
    versions: [DocumentVersionSchema],
    
    // Metadata
    viewCount: { type: Number, default: 0 },
    isPublic: { type: Boolean, default: true },
    status: { 
      type: String, 
      enum: ['draft', 'published', 'archived'], 
      default: 'published' 
    }
  },
  { timestamps: true }
);

// Add pagination plugin
DocumentSchema.plugin(mongoosePaginate);

// Indexes for better search performance
DocumentSchema.index({ title: 'text', content: 'text', summary: 'text' });
DocumentSchema.index({ tags: 1 });
DocumentSchema.index({ createdBy: 1 });
DocumentSchema.index({ createdAt: -1 });
DocumentSchema.index({ updatedAt: -1 });

// Virtual for getting latest version
DocumentSchema.virtual('latestVersion').get(function() {
  return this.versions[this.versions.length - 1] || null;
});

// Method to add new version
DocumentSchema.methods.addVersion = function(updateData, userId) {
  const newVersion = {
    version: this.currentVersion + 1,
    title: updateData.title || this.title,
    content: updateData.content || this.content,
    summary: updateData.summary || this.summary,
    tags: updateData.tags || this.tags,
    editedBy: userId,
    editedAt: new Date()
  };
  
  this.versions.push(newVersion);
  this.currentVersion = newVersion.version;
  this.lastEditedBy = userId;
  
  // Update current document fields
  if (updateData.title) this.title = updateData.title;
  if (updateData.content) this.content = updateData.content;
  if (updateData.summary) this.summary = updateData.summary;
  if (updateData.tags) this.tags = updateData.tags;
  
  return this;
};

module.exports = mongoose.model('Document', DocumentSchema);