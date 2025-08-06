require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const path = require('path');

// Imports internes
const logger = require('./utils/logger');
const OrderController = require('./controllers/OrderController');
const Patient = require('./models/Patient');
const Order = require('./models/Order');
const NotificationService = require('./services/NotificationService');

const app = express();
const PORT = process.env.PORT || 3000;

// Configuration CORS
const corsOptions = {
  origin: process.env.NODE_ENV === 'production' 
    ? ['https://your-domain.com', 'https://admin.your-domain.com']
    : ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:5678'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
};

// Middleware de sécurité
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.tailwindcss.com", "https://cdnjs.cloudflare.com"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.tailwindcss.com", "https://unpkg.com"],
      imgSrc: ["'self'", "data:", "https:"],
      fontSrc: ["'self'", "https://cdnjs.cloudflare.com"],
      connectSrc: ["'self'"]
    }
  }
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
  message: {
    success: false,
    error: 'Trop de requêtes depuis cette IP, veuillez réessayer plus tard.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

app.use(limiter);
app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Servir les fichiers statiques
app.use(express.static(path.join(__dirname, '../public')));

// Logger HTTP
app.use(logger.httpLogger);

// Validation middleware
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    logger.warn('Erreur de validation', { 
      errors: errors.array(), 
      ip: req.ip,
      url: req.originalUrl 
    });
    return res.status(400).json({
      success: false,
      error: 'Données invalides',
      details: errors.array()
    });
  }
  next();
};

// Routes de santé et status
app.get('/health', (req, res) => {
  res.json({
    success: true,
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV
  });
});

app.get('/api/v1/status', async (req, res) => {
  try {
    // Vérifier la connexion à MongoDB
    const mongoStatus = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
    
    // Statistiques rapides
    const stats = await Promise.all([
      Order.countDocuments(),
      Patient.countDocuments(),
      Order.countDocuments({ status: 'in_transit' }),
      Order.countDocuments({ 
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } 
      })
    ]);

    res.json({
      success: true,
      status: {
        api: 'operational',
        database: mongoStatus,
        n8n: 'operational', // Pourrait être testé via ping
        services: {
          notifications: 'operational',
          orders: 'operational'
        }
      },
      statistics: {
        totalOrders: stats[0],
        totalPatients: stats[1],
        ordersInTransit: stats[2],
        ordersLast24h: stats[3]
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erreur lors de la vérification du statut', { error: error.message });
    res.status(500).json({
      success: false,
      error: 'Erreur interne du serveur'
    });
  }
});

// ===== ROUTES COMMANDES =====

// Créer une nouvelle commande (SIH)
app.post('/api/v1/orders', [
  body('patientId').notEmpty().withMessage('ID patient requis'),
  body('hospital.id').notEmpty().withMessage('ID hôpital requis'),
  body('hospital.doctorId').notEmpty().withMessage('ID médecin requis'),
  body('prescription.medications').isArray({ min: 1 }).withMessage('Au moins un médicament requis'),
  body('prescription.prescriptionId').notEmpty().withMessage('ID prescription requis')
], handleValidationErrors, OrderController.createOrder);

// Valider une commande (SIH)
app.patch('/api/v1/orders/:orderId/validate', [
  body('validatedBy').notEmpty().withMessage('Validateur requis')
], handleValidationErrors, OrderController.validateOrder);

// Récupérer les détails d'une commande
app.get('/api/v1/orders/:orderId', OrderController.getOrder);

// Lister les commandes d'un patient
app.get('/api/v1/patients/:patientId/orders', OrderController.getPatientOrders);

// Annuler une commande
app.patch('/api/v1/orders/:orderId/cancel', [
  body('reason').notEmpty().withMessage('Raison d\'annulation requise'),
  body('cancelledBy').notEmpty().withMessage('Annulé par requis')
], handleValidationErrors, OrderController.cancelOrder);

// Relancer les notifications échouées
app.post('/api/v1/orders/:orderId/retry-notifications', OrderController.retryNotifications);

// ===== WEBHOOKS =====

// Webhook pharmacie centrale
app.post('/api/v1/webhooks/pharmacy', [
  body('orderId').notEmpty().withMessage('ID commande requis'),
  body('status').notEmpty().withMessage('Statut requis'),
  body('pharmacyId').notEmpty().withMessage('ID pharmacie requis')
], handleValidationErrors, OrderController.pharmacyWebhook);

// Webhook sociétés de livraison
app.post('/api/v1/webhooks/delivery', [
  body('orderId').notEmpty().withMessage('ID commande requis'),
  body('status').notEmpty().withMessage('Statut requis'),
  body('companyId').notEmpty().withMessage('ID société de livraison requis')
], handleValidationErrors, OrderController.deliveryWebhook);

// ===== ROUTES PATIENTS =====

// Créer un patient
app.post('/api/v1/patients', [
  body('patientId').notEmpty().withMessage('ID patient requis'),
  body('firstName').notEmpty().withMessage('Prénom requis'),
  body('lastName').notEmpty().withMessage('Nom requis'),
  body('email').isEmail().withMessage('Email valide requis'),
  body('phone').isMobilePhone('fr-FR').withMessage('Numéro de téléphone français valide requis'),
  body('dateOfBirth').isISO8601().withMessage('Date de naissance valide requise'),
  body('address.street').notEmpty().withMessage('Adresse requise'),
  body('address.city').notEmpty().withMessage('Ville requise'),
  body('address.postalCode').isPostalCode('FR').withMessage('Code postal français valide requis'),
  body('password').isLength({ min: 8 }).withMessage('Mot de passe de 8 caractères minimum requis')
], handleValidationErrors, async (req, res) => {
  try {
    const patientData = req.body;
    
    // Vérifier si le patient existe déjà
    const existingPatient = await Patient.findOne({
      $or: [
        { patientId: patientData.patientId },
        { email: patientData.email }
      ]
    });

    if (existingPatient) {
      return res.status(409).json({
        success: false,
        error: 'Patient déjà existant'
      });
    }

    // Calculer la date de rétention des données (1 an par défaut)
    const dataRetentionUntil = new Date();
    dataRetentionUntil.setFullYear(dataRetentionUntil.getFullYear() + 1);

    const patient = new Patient({
      ...patientData,
      consentGiven: {
        dataProcessing: true,
        marketing: patientData.marketingConsent || false,
        givenAt: new Date()
      },
      dataRetentionUntil
    });

    await patient.save();

    logger.audit('patient_created', 'patient', {
      patientId: patient.patientId,
      ip: req.ip,
      userAgent: req.get('user-agent')
    });

    res.status(201).json({
      success: true,
      data: patient.toPublicJSON()
    });

  } catch (error) {
    logger.errorWithContext(error, {
      action: 'create_patient',
      ip: req.ip
    });

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        error: 'Patient déjà existant'
      });
    }

    res.status(500).json({
      success: false,
      error: 'Erreur lors de la création du patient'
    });
  }
});

// Récupérer un patient
app.get('/api/v1/patients/:patientId', async (req, res) => {
  try {
    const { patientId } = req.params;
    
    const patient = await Patient.findOne({ patientId });
    if (!patient) {
      return res.status(404).json({
        success: false,
        error: 'Patient non trouvé'
      });
    }

    logger.audit('patient_accessed', 'patient', {
      patientId,
      accessedBy: req.user?.id || 'anonymous',
      ip: req.ip
    });

    res.json({
      success: true,
      data: patient.toPublicJSON()
    });

  } catch (error) {
    logger.errorWithContext(error, {
      action: 'get_patient',
      patientId: req.params.patientId,
      ip: req.ip
    });

    res.status(500).json({
      success: false,
      error: 'Erreur lors de la récupération du patient'
    });
  }
});

// Mettre à jour les préférences de notification
app.patch('/api/v1/patients/:patientId/preferences', [
  body('email').optional().isBoolean(),
  body('sms').optional().isBoolean(),
  body('push').optional().isBoolean(),
  body('language').optional().isIn(['fr', 'en'])
], handleValidationErrors, async (req, res) => {
  try {
    const { patientId } = req.params;
    const preferences = req.body;

    const patient = await Patient.findOneAndUpdate(
      { patientId },
      { 
        $set: { 
          'notificationPreferences': {
            ...preferences,
            updatedAt: new Date()
          }
        }
      },
      { new: true }
    );

    if (!patient) {
      return res.status(404).json({
        success: false,
        error: 'Patient non trouvé'
      });
    }

    logger.audit('patient_preferences_updated', 'patient', {
      patientId,
      preferences,
      ip: req.ip
    });

    res.json({
      success: true,
      data: {
        patientId,
        preferences: patient.notificationPreferences
      }
    });

  } catch (error) {
    logger.errorWithContext(error, {
      action: 'update_patient_preferences',
      patientId: req.params.patientId,
      ip: req.ip
    });

    res.status(500).json({
      success: false,
      error: 'Erreur lors de la mise à jour des préférences'
    });
  }
});

// Ajouter un token FCM pour les notifications push
app.post('/api/v1/patients/:patientId/fcm-token', [
  body('token').notEmpty().withMessage('Token FCM requis'),
  body('deviceId').notEmpty().withMessage('ID appareil requis'),
  body('platform').isIn(['ios', 'android', 'web']).withMessage('Plateforme valide requise')
], handleValidationErrors, async (req, res) => {
  try {
    const { patientId } = req.params;
    const { token, deviceId, platform } = req.body;

    const patient = await Patient.findOne({ patientId });
    if (!patient) {
      return res.status(404).json({
        success: false,
        error: 'Patient non trouvé'
      });
    }

    // Supprimer l'ancien token pour cet appareil s'il existe
    patient.fcmTokens = patient.fcmTokens.filter(t => t.deviceId !== deviceId);
    
    // Ajouter le nouveau token
    patient.fcmTokens.push({
      token,
      deviceId,
      platform,
      createdAt: new Date()
    });

    await patient.save();

    logger.audit('fcm_token_added', 'patient', {
      patientId,
      deviceId,
      platform,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Token FCM ajouté avec succès'
    });

  } catch (error) {
    logger.errorWithContext(error, {
      action: 'add_fcm_token',
      patientId: req.params.patientId,
      ip: req.ip
    });

    res.status(500).json({
      success: false,
      error: 'Erreur lors de l\'ajout du token FCM'
    });
  }
});

// ===== ROUTES NOTIFICATIONS =====

// Endpoint pour n8n pour logger les résultats des notifications
app.post('/api/v1/notifications/log', [
  body('orderId').notEmpty().withMessage('ID commande requis'),
  body('type').isIn(['email', 'sms', 'push', 'webhook']).withMessage('Type de notification valide requis'),
  body('status').isIn(['sent', 'delivered', 'failed']).withMessage('Statut valide requis')
], handleValidationErrors, async (req, res) => {
  try {
    const { orderId, type, status, recipient, externalId, n8nExecutionId } = req.body;

    await Order.findOneAndUpdate(
      { orderId },
      {
        $push: {
          notifications: {
            type,
            recipient,
            status,
            sentAt: new Date(),
            n8nExecutionId,
            externalId,
            retryCount: 0
          }
        }
      }
    );

    logger.notification(type, status, recipient, { 
      orderId, 
      n8nExecutionId,
      externalId 
    });

    res.json({
      success: true,
      message: 'Notification loggée avec succès'
    });

  } catch (error) {
    logger.errorWithContext(error, {
      action: 'log_notification',
      orderId: req.body.orderId,
      ip: req.ip
    });

    res.status(500).json({
      success: false,
      error: 'Erreur lors du logging de la notification'
    });
  }
});

// Envoyer une notification test
app.post('/api/v1/notifications/test', [
  body('type').isIn(['email', 'sms', 'push']).withMessage('Type de notification valide requis'),
  body('recipient').notEmpty().withMessage('Destinataire requis'),
  body('message').notEmpty().withMessage('Message requis')
], handleValidationErrors, async (req, res) => {
  try {
    const { type, recipient, message, title } = req.body;

    let result;
    switch (type) {
      case 'email':
        result = await NotificationService.sendEmail(recipient, title || 'Test', message);
        break;
      case 'sms':
        result = await NotificationService.sendSMS(recipient, message);
        break;
      case 'push':
        result = await NotificationService.sendPushNotification([recipient], title || 'Test', message);
        break;
    }

    logger.info(`Notification test envoyée`, { type, recipient, result });

    res.json({
      success: true,
      message: 'Notification test envoyée avec succès',
      result
    });

  } catch (error) {
    logger.errorWithContext(error, {
      action: 'send_test_notification',
      type: req.body.type,
      ip: req.ip
    });

    res.status(500).json({
      success: false,
      error: 'Erreur lors de l\'envoi de la notification test'
    });
  }
});

// ===== ROUTES STATISTIQUES ET RAPPORTS =====

// Statistiques globales
app.get('/api/v1/analytics/overview', async (req, res) => {
  try {
    const { period = '7d' } = req.query;
    
    // Calculer la date de début selon la période
    const periodMs = {
      '24h': 24 * 60 * 60 * 1000,
      '7d': 7 * 24 * 60 * 60 * 1000,
      '30d': 30 * 24 * 60 * 60 * 1000
    };
    
    const startDate = new Date(Date.now() - (periodMs[period] || periodMs['7d']));

    const [orderStats, statusDistribution, performanceMetrics] = await Promise.all([
      // Statistiques des commandes
      Order.aggregate([
        {
          $match: { createdAt: { $gte: startDate } }
        },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalValue: { $sum: '$billing.total' },
            avgProcessingTime: { $avg: '$metrics.totalProcessingTime' },
            urgentOrders: {
              $sum: {
                $cond: [{ $in: ['$priority', ['urgent', 'emergency']] }, 1, 0]
              }
            }
          }
        }
      ]),
      
      // Distribution par statut
      Order.aggregate([
        {
          $match: { createdAt: { $gte: startDate } }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ]),
      
      // Métriques de performance
      Order.aggregate([
        {
          $match: { 
            createdAt: { $gte: startDate },
            'metrics.totalProcessingTime': { $exists: true }
          }
        },
        {
          $group: {
            _id: null,
            avgValidationTime: { $avg: '$metrics.validationTime' },
            avgPreparationTime: { $avg: '$metrics.preparationTime' },
            avgDeliveryTime: { $avg: '$metrics.deliveryTime' },
            avgSatisfaction: { $avg: '$metrics.customerSatisfaction' }
          }
        }
      ])
    ]);

    res.json({
      success: true,
      data: {
        period,
        overview: orderStats[0] || {
          totalOrders: 0,
          totalValue: 0,
          avgProcessingTime: 0,
          urgentOrders: 0
        },
        statusDistribution,
        performance: performanceMetrics[0] || {
          avgValidationTime: 0,
          avgPreparationTime: 0,
          avgDeliveryTime: 0,
          avgSatisfaction: 0
        },
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    logger.errorWithContext(error, {
      action: 'get_analytics_overview',
      ip: req.ip
    });

    res.status(500).json({
      success: false,
      error: 'Erreur lors de la récupération des statistiques'
    });
  }
});

// ===== GESTION DES ERREURS =====

// Middleware de gestion d'erreur 404
app.use('*', (req, res) => {
  logger.warn('Route non trouvée', { 
    method: req.method, 
    url: req.originalUrl, 
    ip: req.ip 
  });
  
  res.status(404).json({
    success: false,
    error: 'Endpoint non trouvé'
  });
});

// Middleware de gestion d'erreur globale
app.use((error, req, res, next) => {
  logger.errorWithContext(error, {
    method: req.method,
    url: req.originalUrl,
    ip: req.ip,
    userAgent: req.get('user-agent')
  });

  res.status(error.status || 500).json({
    success: false,
    error: process.env.NODE_ENV === 'production' 
      ? 'Erreur interne du serveur' 
      : error.message
  });
});

// ===== CONNEXION BASE DE DONNÉES ET DÉMARRAGE =====

// Connexion MongoDB
mongoose.connect(process.env.MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
})
.then(() => {
  logger.info('Connexion MongoDB établie avec succès');
})
.catch((error) => {
  logger.error('Erreur de connexion MongoDB', { error: error.message });
  process.exit(1);
});

// Gestion de la fermeture propre
process.on('SIGTERM', async () => {
  logger.info('Signal SIGTERM reçu, fermeture en cours...');
  
  try {
    await mongoose.connection.close();
    logger.info('Connexion MongoDB fermée');
    process.exit(0);
  } catch (error) {
    logger.error('Erreur lors de la fermeture', { error: error.message });
    process.exit(1);
  }
});

process.on('SIGINT', async () => {
  logger.info('Signal SIGINT reçu, fermeture en cours...');
  
  try {
    await mongoose.connection.close();
    logger.info('Connexion MongoDB fermée');
    process.exit(0);
  } catch (error) {
    logger.error('Erreur lors de la fermeture', { error: error.message });
    process.exit(1);
  }
});

// Démarrage du serveur
app.listen(PORT, () => {
  logger.info(`🚀 Serveur démarré sur le port ${PORT}`, {
    environment: process.env.NODE_ENV,
    port: PORT,
    timestamp: new Date().toISOString()
  });
});

module.exports = app;