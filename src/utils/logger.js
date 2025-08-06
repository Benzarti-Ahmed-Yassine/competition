const winston = require('winston');
const path = require('path');

// Configuration des niveaux de log personnalisés
const customLevels = {
  levels: {
    error: 0,
    warn: 1,
    info: 2,
    http: 3,
    debug: 4
  },
  colors: {
    error: 'red',
    warn: 'yellow',
    info: 'green',
    http: 'magenta',
    debug: 'white'
  }
};

// Ajouter les couleurs personnalisées
winston.addColors(customLevels.colors);

// Format personnalisé pour les logs
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.json(),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    let logMessage = `${timestamp} [${level.toUpperCase()}]: ${message}`;
    
    // Ajouter les métadonnées si présentes
    if (Object.keys(meta).length > 0) {
      logMessage += ` | ${JSON.stringify(meta)}`;
    }
    
    return logMessage;
  })
);

// Format pour la console (plus lisible)
const consoleFormat = winston.format.combine(
  winston.format.colorize({ all: true }),
  winston.format.timestamp({ format: 'HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    let logMessage = `${timestamp} ${level}: ${message}`;
    
    // Ajouter les métadonnées importantes pour le debugging
    if (meta.orderId) logMessage += ` [Order: ${meta.orderId}]`;
    if (meta.patientId) logMessage += ` [Patient: ${meta.patientId}]`;
    if (meta.workflowType) logMessage += ` [Workflow: ${meta.workflowType}]`;
    
    return logMessage;
  })
);

// Configuration des transports
const transports = [
  // Console pour le développement
  new winston.transports.Console({
    level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
    format: consoleFormat
  }),
  
  // Fichier pour tous les logs
  new winston.transports.File({
    filename: path.join(process.env.LOG_FILE_PATH || './logs', 'app.log'),
    level: 'info',
    format: logFormat,
    maxsize: 5242880, // 5MB
    maxFiles: 5
  }),
  
  // Fichier séparé pour les erreurs
  new winston.transports.File({
    filename: path.join(process.env.LOG_FILE_PATH || './logs', 'error.log'),
    level: 'error',
    format: logFormat,
    maxsize: 5242880, // 5MB
    maxFiles: 5
  }),
  
  // Fichier pour les logs de notifications
  new winston.transports.File({
    filename: path.join(process.env.LOG_FILE_PATH || './logs', 'notifications.log'),
    level: 'info',
    format: logFormat,
    maxsize: 5242880, // 5MB
    maxFiles: 3,
    // Filtrer seulement les logs liés aux notifications
    filter: (info) => {
      return info.message && (
        info.message.includes('notification') ||
        info.message.includes('email') ||
        info.message.includes('SMS') ||
        info.message.includes('push') ||
        info.message.includes('n8n') ||
        info.message.includes('workflow')
      );
    }
  })
];

// Créer le logger principal
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  levels: customLevels.levels,
  format: logFormat,
  defaultMeta: {
    service: 'pharmaceutical-logistics',
    version: process.env.npm_package_version || '1.0.0'
  },
  transports,
  
  // Gestion des exceptions non capturées
  exceptionHandlers: [
    new winston.transports.File({
      filename: path.join(process.env.LOG_FILE_PATH || './logs', 'exceptions.log')
    })
  ],
  
  // Gestion des rejections non capturées
  rejectionHandlers: [
    new winston.transports.File({
      filename: path.join(process.env.LOG_FILE_PATH || './logs', 'rejections.log')
    })
  ]
});

// Logger spécialisé pour l'audit et la conformité RGPD
const auditLogger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json(),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      return JSON.stringify({
        timestamp,
        level,
        event: message,
        userId: meta.userId || meta.patientId,
        orderId: meta.orderId,
        action: meta.action,
        resource: meta.resource,
        ip: meta.ip,
        userAgent: meta.userAgent,
        ...meta
      });
    })
  ),
  transports: [
    new winston.transports.File({
      filename: path.join(process.env.LOG_FILE_PATH || './logs', 'audit.log'),
      maxsize: 10485760, // 10MB
      maxFiles: 10
    })
  ]
});

// Logger pour les métriques de performance
const metricsLogger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({
      filename: path.join(process.env.LOG_FILE_PATH || './logs', 'metrics.log'),
      maxsize: 5242880, // 5MB
      maxFiles: 3
    })
  ]
});

// Fonctions utilitaires pour des logs structurés
const loggers = {
  // Logger principal
  info: (message, meta = {}) => logger.info(message, meta),
  warn: (message, meta = {}) => logger.warn(message, meta),
  error: (message, meta = {}) => logger.error(message, meta),
  debug: (message, meta = {}) => logger.debug(message, meta),
  http: (message, meta = {}) => logger.http(message, meta),

  // Logs d'audit pour la conformité
  audit: (action, resource, meta = {}) => {
    auditLogger.info(`${action} on ${resource}`, {
      action,
      resource,
      ...meta
    });
  },

  // Logs de sécurité
  security: (event, meta = {}) => {
    logger.warn(`SECURITY: ${event}`, {
      security: true,
      event,
      ...meta
    });
  },

  // Logs de performance
  performance: (operation, duration, meta = {}) => {
    metricsLogger.info('Performance metric', {
      operation,
      duration,
      timestamp: new Date().toISOString(),
      ...meta
    });
  },

  // Logs spécifiques aux notifications
  notification: (type, status, recipient, meta = {}) => {
    logger.info(`Notification ${type} ${status}`, {
      notificationType: type,
      notificationStatus: status,
      recipient,
      ...meta
    });
  },

  // Logs spécifiques aux workflows n8n
  workflow: (workflowType, status, meta = {}) => {
    logger.info(`Workflow ${workflowType} ${status}`, {
      workflowType,
      workflowStatus: status,
      ...meta
    });
  },

  // Logs de gestion des commandes
  order: (orderId, action, meta = {}) => {
    logger.info(`Order ${action}`, {
      orderId,
      orderAction: action,
      ...meta
    });
  },

  // Logs d'erreur avec contexte enrichi
  errorWithContext: (error, context = {}) => {
    logger.error(error.message, {
      error: error.message,
      stack: error.stack,
      name: error.name,
      ...context
    });
  }
};

// Middleware pour logger les requêtes HTTP
const httpLogger = (req, res, next) => {
  const start = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    
    loggers.http(`${req.method} ${req.originalUrl}`, {
      method: req.method,
      url: req.originalUrl,
      statusCode: res.statusCode,
      contentLength: res.get('content-length'),
      responseTime: duration,
      ip: req.ip,
      userAgent: req.get('user-agent')
    });

    // Log les métriques de performance pour les endpoints critiques
    if (req.originalUrl.includes('/api/')) {
      loggers.performance(`${req.method} ${req.originalUrl}`, duration, {
        statusCode: res.statusCode,
        endpoint: req.originalUrl
      });
    }
  });
  
  next();
};

// Créer le répertoire de logs s'il n'existe pas
const fs = require('fs');
const logDir = process.env.LOG_FILE_PATH || './logs';
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

module.exports = {
  ...loggers,
  httpLogger,
  logger, // Logger Winston principal pour usage direct
  auditLogger,
  metricsLogger
};