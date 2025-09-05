const mongoose = require('mongoose');

const ActivitySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    document: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
    action: { 
      type: String, 
      enum: ['created', 'updated', 'deleted', 'viewed'], 
      required: true 
    },
    details: {
      previousTitle: String,
      newTitle: String,
      fieldsChanged: [String],
      version: Number
    },
    metadata: {
      userAgent: String,
      ipAddress: String
    }
  },
  { timestamps: true }
);

// Indexes
ActivitySchema.index({ createdAt: -1 });
ActivitySchema.index({ user: 1, createdAt: -1 });
ActivitySchema.index({ document: 1, createdAt: -1 });

module.exports = mongoose.model('Activity', ActivitySchema);