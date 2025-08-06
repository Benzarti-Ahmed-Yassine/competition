const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const logger = require('../utils/logger');
const webhookValidator = require('../middleware/webhookValidator');
const n8nService = require('../services/n8nService');
const auditService = require('../services/auditService');

// Middleware de validation des webhooks
const validateWebhookSignature = (req, res, next) => {
  const signature = req.headers['x-webhook-signature'];
  const payload = JSON.stringify(req.body);
  const expectedSignature = crypto
    .createHmac('sha256', process.env.WEBHOOK_SECRET)
    .update(payload)
    .digest('hex');

  if (signature !== `sha256=${expectedSignature}`) {
    logger.warn('Invalid webhook signature', {
      received: signature,
      expected: `sha256=${expectedSignature}`,
      source: req.ip
    });
    return res.status(401).json({ error: 'Invalid signature' });
  }

  next();
};

// Webhook du Système d'Information Hospitalier (SIH)
router.post('/sih/order-validated', validateWebhookSignature, async (req, res) => {
  try {
    const { orderId, patientId, prescriptionId, medications, priority, deliveryAddress } = req.body;

    logger.info('SIH Order Validated webhook received', {
      orderId,
      patientId,
      prescriptionId,
      priority
    });

    // Validation des données
    if (!orderId || !patientId || !prescriptionId || !medications) {
      return res.status(400).json({
        error: 'Missing required fields',
        required: ['orderId', 'patientId', 'prescriptionId', 'medications']
      });
    }

    // Audit log
    await auditService.logEvent({
      type: 'ORDER_VALIDATED',
      source: 'SIH',
      orderId,
      patientId,
      data: req.body,
      timestamp: new Date()
    });

    // Déclencher le workflow n8n
    const workflowData = {
      orderId,
      patientId,
      prescriptionId,
      medications,
      priority: priority || 'normal',
      deliveryAddress,
      validatedAt: new Date().toISOString(),
      source: 'SIH'
    };

    await n8nService.triggerWorkflow('order-validated', workflowData);

    res.status(200).json({
      message: 'Order validation processed successfully',
      orderId,
      status: 'processed',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Error processing SIH order validation webhook', {
      error: error.message,
      stack: error.stack,
      body: req.body
    });

    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to process order validation'
    });
  }
});

// Webhook de la Pharmacie Centrale
router.post('/pharmacy/order-ready', validateWebhookSignature, async (req, res) => {
  try {
    const { 
      orderId, 
      pharmacyId, 
      preparationTime, 
      medications, 
      pickupInstructions,
      pharmacyAddress,
      contactPerson 
    } = req.body;

    logger.info('Pharmacy Order Ready webhook received', {
      orderId,
      pharmacyId,
      preparationTime
    });

    // Validation
    if (!orderId || !pharmacyId) {
      return res.status(400).json({
        error: 'Missing required fields',
        required: ['orderId', 'pharmacyId']
      });
    }

    // Audit log
    await auditService.logEvent({
      type: 'ORDER_READY',
      source: 'PHARMACY',
      orderId,
      pharmacyId,
      data: req.body,
      timestamp: new Date()
    });

    // Préparer les données pour le workflow
    const workflowData = {
      orderId,
      pharmacyId,
      pharmacyAddress: pharmacyAddress || 'Pharmacie Centrale',
      medications,
      preparationTime,
      pickupInstructions,
      contactPerson,
      readyAt: new Date().toISOString(),
      status: 'ready_for_pickup'
    };

    await n8nService.triggerWorkflow('order-ready', workflowData);

    res.status(200).json({
      message: 'Order ready notification processed successfully',
      orderId,
      status: 'processed',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Error processing pharmacy order ready webhook', {
      error: error.message,
      stack: error.stack,
      body: req.body
    });

    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to process order ready notification'
    });
  }
});

// Webhook de la société de livraison - Début de livraison
router.post('/delivery/started', validateWebhookSignature, async (req, res) => {
  try {
    const {
      orderId,
      deliveryId,
      driverId,
      driverName,
      driverPhone,
      vehicleInfo,
      estimatedDeliveryTime,
      trackingUrl,
      patientId
    } = req.body;

    logger.info('Delivery Started webhook received', {
      orderId,
      deliveryId,
      driverId,
      estimatedDeliveryTime
    });

    // Validation
    if (!orderId || !deliveryId || !driverId) {
      return res.status(400).json({
        error: 'Missing required fields',
        required: ['orderId', 'deliveryId', 'driverId']
      });
    }

    // Audit log
    await auditService.logEvent({
      type: 'DELIVERY_STARTED',
      source: 'DELIVERY_SERVICE',
      orderId,
      deliveryId,
      driverId,
      data: req.body,
      timestamp: new Date()
    });

    // Déclencher le workflow n8n
    const workflowData = {
      orderId,
      deliveryId,
      patientId,
      driverId,
      driverName,
      driverPhone,
      vehicleInfo,
      estimatedDeliveryTime,
      trackingUrl,
      startedAt: new Date().toISOString(),
      status: 'in_transit'
    };

    await n8nService.triggerWorkflow('delivery-started', workflowData);

    res.status(200).json({
      message: 'Delivery started notification processed successfully',
      orderId,
      deliveryId,
      status: 'processed',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Error processing delivery started webhook', {
      error: error.message,
      stack: error.stack,
      body: req.body
    });

    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to process delivery started notification'
    });
  }
});

// Webhook de la société de livraison - Livraison terminée
router.post('/delivery/completed', validateWebhookSignature, async (req, res) => {
  try {
    const {
      orderId,
      deliveryId,
      patientId,
      deliveredAt,
      recipientName,
      signatureUrl,
      photoUrl,
      deliveryNotes
    } = req.body;

    logger.info('Delivery Completed webhook received', {
      orderId,
      deliveryId,
      deliveredAt,
      recipientName
    });

    // Validation
    if (!orderId || !deliveryId || !patientId) {
      return res.status(400).json({
        error: 'Missing required fields',
        required: ['orderId', 'deliveryId', 'patientId']
      });
    }

    // Audit log
    await auditService.logEvent({
      type: 'DELIVERY_COMPLETED',
      source: 'DELIVERY_SERVICE',
      orderId,
      deliveryId,
      patientId,
      data: req.body,
      timestamp: new Date()
    });

    // Déclencher le workflow n8n
    const workflowData = {
      orderId,
      deliveryId,
      patientId,
      deliveredAt: deliveredAt || new Date().toISOString(),
      recipientName,
      signatureUrl,
      photoUrl,
      deliveryNotes,
      status: 'delivered'
    };

    await n8nService.triggerWorkflow('delivery-completed', workflowData);

    res.status(200).json({
      message: 'Delivery completed notification processed successfully',
      orderId,
      deliveryId,
      status: 'processed',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Error processing delivery completed webhook', {
      error: error.message,
      stack: error.stack,
      body: req.body
    });

    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to process delivery completed notification'
    });
  }
});

// Webhook pour les erreurs de livraison
router.post('/delivery/failed', validateWebhookSignature, async (req, res) => {
  try {
    const {
      orderId,
      deliveryId,
      patientId,
      failureReason,
      failureTime,
      nextAttemptTime,
      maxAttempts,
      currentAttempt
    } = req.body;

    logger.warn('Delivery Failed webhook received', {
      orderId,
      deliveryId,
      failureReason,
      currentAttempt,
      maxAttempts
    });

    // Audit log
    await auditService.logEvent({
      type: 'DELIVERY_FAILED',
      source: 'DELIVERY_SERVICE',
      orderId,
      deliveryId,
      data: req.body,
      timestamp: new Date()
    });

    // Déclencher le workflow de gestion d'erreur
    const workflowData = {
      orderId,
      deliveryId,
      patientId,
      failureReason,
      failureTime: failureTime || new Date().toISOString(),
      nextAttemptTime,
      maxAttempts,
      currentAttempt,
      status: 'delivery_failed'
    };

    await n8nService.triggerWorkflow('delivery-failed', workflowData);

    res.status(200).json({
      message: 'Delivery failure notification processed successfully',
      orderId,
      deliveryId,
      status: 'processed',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Error processing delivery failed webhook', {
      error: error.message,
      stack: error.stack,
      body: req.body
    });

    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to process delivery failure notification'
    });
  }
});

// Webhook pour les mises à jour de statut en temps réel
router.post('/delivery/status-update', validateWebhookSignature, async (req, res) => {
  try {
    const {
      orderId,
      deliveryId,
      patientId,
      currentLocation,
      estimatedTimeRemaining,
      status,
      message
    } = req.body;

    logger.info('Delivery Status Update webhook received', {
      orderId,
      deliveryId,
      status,
      estimatedTimeRemaining
    });

    // Déclencher une notification légère pour le patient
    if (patientId && currentLocation) {
      const workflowData = {
        orderId,
        deliveryId,
        patientId,
        currentLocation,
        estimatedTimeRemaining,
        status,
        message,
        updateTime: new Date().toISOString()
      };

      await n8nService.triggerWorkflow('delivery-status-update', workflowData);
    }

    res.status(200).json({
      message: 'Status update processed successfully',
      orderId,
      status: 'processed',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Error processing delivery status update webhook', {
      error: error.message,
      stack: error.stack,
      body: req.body
    });

    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to process status update'
    });
  }
});

// Webhook de test pour le développement
if (process.env.NODE_ENV !== 'production') {
  router.post('/test', async (req, res) => {
    logger.info('Test webhook received', { body: req.body });
    
    res.status(200).json({
      message: 'Test webhook received successfully',
      receivedData: req.body,
      timestamp: new Date().toISOString()
    });
  });
}

// Endpoint pour obtenir l'état des webhooks
router.get('/status', async (req, res) => {
  try {
    const stats = await auditService.getWebhookStats();
    
    res.status(200).json({
      status: 'active',
      webhookEndpoints: {
        sih: '/webhooks/sih/order-validated',
        pharmacy: '/webhooks/pharmacy/order-ready',
        deliveryStarted: '/webhooks/delivery/started',
        deliveryCompleted: '/webhooks/delivery/completed',
        deliveryFailed: '/webhooks/delivery/failed',
        statusUpdate: '/webhooks/delivery/status-update'
      },
      stats,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Error getting webhook status', { error: error.message });
    res.status(500).json({
      error: 'Failed to get webhook status'
    });
  }
});

module.exports = router;