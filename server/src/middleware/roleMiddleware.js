const User = require('../models/user');

// Check if user has required role
const requireRole = (roles) => {
  return async (req, res, next) => {
    try {
      if (!req.user || !req.user.id) {
        return res.status(401).json({ msg: 'Access denied. No user found.' });
      }

      const user = await User.findById(req.user.id);
      if (!user) {
        return res.status(401).json({ msg: 'Access denied. User not found.' });
      }

      // Convert single role to array for consistency
      const requiredRoles = Array.isArray(roles) ? roles : [roles];
      
      if (!requiredRoles.includes(user.role)) {
        return res.status(403).json({ 
          msg: `Access denied. Required role: ${requiredRoles.join(' or ')}. Your role: ${user.role}` 
        });
      }

      // Add user role to request for further use
      req.user.role = user.role;
      next();
    } catch (error) {
      console.error('Role middleware error:', error);
      res.status(500).json({ msg: 'Server error in role verification' });
    }
  };
};

// Check if user is admin
const requireAdmin = requireRole('admin');

// Check if user can access document (owner or admin)
const canAccessDocument = async (req, res, next) => {
  try {
    const Document = require('../models/document');
    const documentId = req.params.id || req.params.documentId;
    
    if (!documentId) {
      return res.status(400).json({ msg: 'Document ID required' });
    }

    const document = await Document.findById(documentId);
    if (!document) {
      return res.status(404).json({ msg: 'Document not found' });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(401).json({ msg: 'User not found' });
    }

    // Admin can access any document, users can only access their own
    if (user.role === 'admin' || document.createdBy.toString() === req.user.id) {
      req.document = document;
      req.user.role = user.role;
      next();
    } else {
      res.status(403).json({ msg: 'Access denied. You can only access your own documents.' });
    }
  } catch (error) {
    console.error('Document access middleware error:', error);
    res.status(500).json({ msg: 'Server error in document access verification' });
  }
};

module.exports = {
  requireRole,
  requireAdmin,
  canAccessDocument
};