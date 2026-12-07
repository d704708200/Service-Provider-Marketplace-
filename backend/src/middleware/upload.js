const multer = require('multer');

// Store in memory buffer so we can stream to Cloudinary or write to local disk
const storage = multer.memoryStorage();

const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/jpg'];

const fileFilter = (req, file, cb) => {
  if (allowedMimeTypes.includes(file.mimetype.toLowerCase())) {
    cb(null, true);
  } else {
    const error = new Error('Invalid file type. Only JPEG, PNG, WEBP, and GIF images are allowed.');
    error.statusCode = 400;
    cb(error, false);
  }
};

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5 MB limit
  },
  fileFilter
});

const uploadSingleAvatar = (fieldName = 'avatar') => {
  return (req, res, next) => {
    // Diagnostic logging for multipart headers in non-production or debug mode (safe: no secrets)
    const contentType = req.headers['content-type'] || '';
    if (process.env.NODE_ENV !== 'production' || process.env.DEBUG_UPLOAD) {
      const hasBoundary = contentType.includes('boundary=');
      console.log(`[Upload Diagnostic] Method: ${req.method} | Path: ${req.originalUrl || req.url} | Content-Type: ${contentType.substring(0, 80)} | Has Boundary: ${hasBoundary}`);
    }

    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Invalid request: Content-Type must be multipart/form-data with a valid boundary',
          statusCode: 400,
          timestamp: new Date().toISOString()
        }
      });
    }

    if (!contentType.includes('boundary=')) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Invalid request: Multipart boundary missing from Content-Type header. Do not manually set Content-Type: multipart/form-data; let the browser/client generate it.',
          statusCode: 400,
          timestamp: new Date().toISOString()
        }
      });
    }

    const uploadMiddleware = upload.single(fieldName);
    uploadMiddleware(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            success: false,
            error: {
              message: 'File size exceeds maximum allowed limit of 5MB',
              statusCode: 400,
              timestamp: new Date().toISOString()
            }
          });
        }
        return res.status(400).json({
          success: false,
          error: {
            message: `Upload error: ${err.message}`,
            statusCode: 400,
            timestamp: new Date().toISOString()
          }
        });
      } else if (err) {
        const errMsg = err.message || 'File upload failed';
        const isMalformedHeader = errMsg.toLowerCase().includes('malformed part header') || errMsg.toLowerCase().includes('boundary not found');
        return res.status(err.statusCode || 400).json({
          success: false,
          error: {
            message: isMalformedHeader
              ? 'Malformed multipart payload. Please verify that the client generates a valid boundary and standard form-data headers.'
              : errMsg,
            statusCode: err.statusCode || 400,
            timestamp: new Date().toISOString()
          }
        });
      }
      next();
    });
  };
};

const uploadSingleKYCDocument = (fieldName = 'document') => {
  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Invalid request: Content-Type must be multipart/form-data with a valid boundary',
          statusCode: 400,
          timestamp: new Date().toISOString()
        }
      });
    }

    if (!contentType.includes('boundary=')) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Invalid request: Multipart boundary missing from Content-Type header.',
          statusCode: 400,
          timestamp: new Date().toISOString()
        }
      });
    }

    const uploadMiddleware = upload.single(fieldName);
    uploadMiddleware(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            success: false,
            error: {
              message: 'Document file size exceeds maximum allowed limit of 5MB',
              statusCode: 400,
              timestamp: new Date().toISOString()
            }
          });
        }
        return res.status(400).json({
          success: false,
          error: {
            message: `Document upload error: ${err.message}`,
            statusCode: 400,
            timestamp: new Date().toISOString()
          }
        });
      } else if (err) {
        return res.status(err.statusCode || 400).json({
          success: false,
          error: {
            message: err.message || 'Document upload failed',
            statusCode: err.statusCode || 400,
            timestamp: new Date().toISOString()
          }
        });
      }
      next();
    });
  };
};

const uploadSingleBannerImage = (fieldName = 'image') => {
  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      // Allow JSON bodies when image URL is provided directly
      return next();
    }

    const uploadMiddleware = upload.single(fieldName);
    uploadMiddleware(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            success: false,
            error: {
              message: 'Banner image file size exceeds maximum allowed limit of 5MB',
              statusCode: 400,
              timestamp: new Date().toISOString()
            }
          });
        }
        return res.status(400).json({
          success: false,
          error: {
            message: `Banner image upload error: ${err.message}`,
            statusCode: 400,
            timestamp: new Date().toISOString()
          }
        });
      } else if (err) {
        return res.status(err.statusCode || 400).json({
          success: false,
          error: {
            message: err.message || 'Banner image upload failed',
            statusCode: err.statusCode || 400,
            timestamp: new Date().toISOString()
          }
        });
      }
      next();
    });
  };
};

const certAllowedMimeTypes = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/jpg'
];

const certFileFilter = (req, file, cb) => {
  const mime = (file.mimetype || '').toLowerCase();
  const ext = (file.originalname || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || ext.endsWith('.pdf');
  const isImage = ['image/jpeg', 'image/png', 'image/jpg'].includes(mime) ||
                  ext.endsWith('.jpg') || ext.endsWith('.jpeg') || ext.endsWith('.png');

  if (isPdf || isImage) {
    cb(null, true);
  } else {
    const error = new Error('Invalid file type. Only PDF, JPG, JPEG, and PNG files are allowed.');
    error.statusCode = 400;
    cb(error, false);
  }
};

const certUpload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5 MB limit
  },
  fileFilter: certFileFilter
});

const uploadSingleCertificationDocument = (fieldName = 'document') => {
  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (process.env.NODE_ENV !== 'production' || process.env.DEBUG_UPLOAD) {
      const hasBoundary = contentType.toLowerCase().includes('boundary');
      console.log(`[Cert Upload Diagnostic] Method: ${req.method} | Path: ${req.originalUrl || req.url} | Content-Type: ${contentType.substring(0, 80)} | Has Boundary: ${hasBoundary}`);
    }

    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Invalid request: Content-Type must be multipart/form-data with a valid boundary',
          statusCode: 400,
          timestamp: new Date().toISOString()
        }
      });
    }

    if (!contentType.toLowerCase().includes('boundary')) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Invalid request: Multipart boundary missing from Content-Type header.',
          statusCode: 400,
          timestamp: new Date().toISOString()
        }
      });
    }

    const uploadMiddleware = certUpload.single(fieldName);
    uploadMiddleware(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            success: false,
            error: {
              message: 'Certificate file size exceeds maximum allowed limit of 5MB',
              statusCode: 400,
              timestamp: new Date().toISOString()
            }
          });
        }
        return res.status(400).json({
          success: false,
          error: {
            message: `Certificate upload error: ${err.message}`,
            statusCode: 400,
            timestamp: new Date().toISOString()
          }
        });
      } else if (err) {
        return res.status(err.statusCode || 400).json({
          success: false,
          error: {
            message: err.message || 'Certificate upload failed',
            statusCode: err.statusCode || 400,
            timestamp: new Date().toISOString()
          }
        });
      }
      next();
    });
  };
};

const path = require('path');

const CATEGORY_ICON_MIME_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
const CATEGORY_ICON_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];
const CATEGORY_ICON_MAX_BYTES = 2 * 1024 * 1024; // 2 MB

const categoryIconUpload = multer({
  storage,
  limits: {
    fileSize: CATEGORY_ICON_MAX_BYTES
  },
  fileFilter: (req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    if (!CATEGORY_ICON_MIME_TYPES.includes(mime) || !CATEGORY_ICON_EXTENSIONS.includes(ext)) {
      const error = new Error('Invalid category icon file. Only PNG, JPG, JPEG, and WebP images are allowed.');
      error.statusCode = 400;
      return cb(error, false);
    }
    cb(null, true);
  }
});

const uploadCategoryIcon = (fieldName = 'icon') => {
  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.toLowerCase().includes('multipart/form-data') || !contentType.includes('boundary=')) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Invalid request: Content-Type must be multipart/form-data with a valid boundary',
          statusCode: 400,
          timestamp: new Date().toISOString()
        }
      });
    }

    const uploadMiddleware = categoryIconUpload.single(fieldName);
    uploadMiddleware(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        const msg =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Category icon file size exceeds maximum allowed limit of 2 MB'
            : `Upload error: ${err.message}`;
        return res.status(400).json({
          success: false,
          error: {
            message: msg,
            statusCode: 400,
            timestamp: new Date().toISOString()
          }
        });
      } else if (err) {
        return res.status(err.statusCode || 400).json({
          success: false,
          error: {
            message: err.message || 'Category icon upload failed',
            statusCode: err.statusCode || 400,
            timestamp: new Date().toISOString()
          }
        });
      }
      if (!req.file) {
        return res.status(400).json({
          success: false,
          error: {
            message: 'No category icon image file provided.',
            statusCode: 400,
            timestamp: new Date().toISOString()
          }
        });
      }
      next();
    });
  };
};

module.exports = {
  upload,
  uploadSingleAvatar,
  uploadSingleKYCDocument,
  uploadSingleBannerImage,
  uploadSingleCertificationDocument,
  uploadCategoryIcon
};
