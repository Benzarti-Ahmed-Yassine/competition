const Order = require('../models/Order');
const Patient = require('../models/Patient');
const NotificationService = require('../services/NotificationService');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

class OrderController {
  /**
   * Crée une nouvelle commande depuis le SIH (Système d'Information Hospitalier)
   */
  async createOrder(req, res) {
    try {
      const {
        patientId,
        hospital,
        prescription,
        deliveryAddress,
        priority = 'normal'
      } = req.body;

      // Vérifier que le patient existe
      const patient = await Patient.findOne({ patientId });
      if (!patient) {
        return res.status(404).json({
          success: false,
          error: 'Patient non trouvé'
        });
      }

      // Générer un ID unique pour la commande
      const orderId = `ORD-${Date.now()}-${uuidv4().slice(0, 8).toUpperCase()}`;

      // Calculer les coûts estimés
      const subtotal = prescription.medications.reduce((total, med) => {
        return total + (med.estimatedPrice || 0) * med.quantity;
      }, 0);

      const deliveryFee = priority === 'urgent' || priority === 'emergency' ? 10 : 5;
      const insurance = subtotal * (prescription.insuranceInfo?.coverage || 70) / 100;
      const patientShare = subtotal + deliveryFee - insurance;

      // Créer la commande
      const order = new Order({
        orderId,
        patientId: patient._id,
        hospital,
        prescription,
        deliveryAddress: deliveryAddress || patient.address,
        status: 'pending_validation',
        priority,
        billing: {
          subtotal,
          deliveryFee,
          insurance,
          patientShare,
          total: subtotal + deliveryFee
        },
        audit: {
          createdBy: req.user?.id || hospital.doctorId,
          gdprConsent: true,
          dataRetentionUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) // 1 an
        }
      });

      await order.save();

      // Logger l'audit
      logger.audit('order_created', 'order', {
        orderId,
        patientId,
        hospitalId: hospital.id,
        doctorId: hospital.doctorId,
        priority,
        ip: req.ip,
        userAgent: req.get('user-agent')
      });

      // Déclencher les notifications via n8n
      try {
        await NotificationService.triggerN8nWorkflow('order_created', {
          order: {
            id: orderId,
            status: 'pending_validation',
            priority,
            prescription,
            hospital,
            patient: {
              id: patient.patientId,
              firstName: patient.firstName,
              lastName: patient.lastName,
              email: patient.email,
              phone: patient.phone,
              preferences: patient.notificationPreferences
            }
          }
        }, orderId);

        logger.order(orderId, 'notifications_triggered', { workflowType: 'order_created' });
      } catch (notificationError) {
        logger.error('Erreur lors du déclenchement des notifications', {
          error: notificationError.message,
          orderId
        });
      }

      res.status(201).json({
        success: true,
        data: {
          orderId,
          status: order.status,
          estimatedDeliveryTime: null,
          billing: order.billing
        }
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'create_order',
        patientId: req.body.patientId,
        ip: req.ip
      });

      res.status(500).json({
        success: false,
        error: 'Erreur lors de la création de la commande'
      });
    }
  }

  /**
   * Valide une commande (endpoint pour le SIH)
   */
  async validateOrder(req, res) {
    try {
      const { orderId } = req.params;
      const { validatedBy, notes } = req.body;

      const order = await Order.findOne({ orderId }).populate('patientId');
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Commande non trouvée'
        });
      }

      if (order.status !== 'pending_validation') {
        return res.status(400).json({
          success: false,
          error: 'La commande ne peut pas être validée dans son état actuel'
        });
      }

      const oldStatus = order.status;
      order.status = 'validated';
      order.audit.lastModifiedBy = validatedBy;

      if (notes) {
        order.statusHistory.push({
          status: 'validated',
          timestamp: new Date(),
          updatedBy: validatedBy,
          notes
        });
      }

      await order.save();

      // Calculer les temps de traitement
      order.calculateProcessingTimes();
      await order.save();

      // Logger l'audit
      logger.audit('order_validated', 'order', {
        orderId,
        validatedBy,
        patientId: order.patientId.patientId,
        ip: req.ip
      });

      // Déclencher les notifications de changement de statut
      await NotificationService.notifyOrderStatusChange(orderId, oldStatus, 'validated');

      // Envoyer la commande à la pharmacie centrale
      await this.sendToPharmacy(order);

      res.json({
        success: true,
        data: {
          orderId,
          status: order.status,
          validatedAt: new Date()
        }
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'validate_order',
        orderId: req.params.orderId,
        ip: req.ip
      });

      res.status(500).json({
        success: false,
        error: 'Erreur lors de la validation de la commande'
      });
    }
  }

  /**
   * Envoie la commande à la pharmacie centrale
   */
  async sendToPharmacy(order) {
    try {
      // Simuler l'assignation à une pharmacie (dans un vrai système, 
      // cela pourrait être basé sur la géolocalisation, la disponibilité, etc.)
      const pharmacy = {
        id: 'PHARMA-CENTRAL-001',
        name: 'Pharmacie Centrale Paris',
        address: '123 Avenue de la République, 75011 Paris',
        contact: {
          phone: '+33142857394',
          email: 'commandes@pharmacie-centrale-paris.fr'
        },
        estimatedPreparationTime: this.calculatePreparationTime(order)
      };

      order.pharmacy = pharmacy;
      order.pharmacy.assignedAt = new Date();
      order.status = 'sent_to_pharmacy';

      await order.save();

      // Déclencher le workflow n8n pour notifier la pharmacie
      await NotificationService.triggerN8nWorkflow('pharmacy_notification', {
        order: {
          id: order.orderId,
          prescription: order.prescription,
          priority: order.priority,
          deliveryAddress: order.deliveryAddress
        },
        pharmacy
      }, order.orderId);

      logger.order(order.orderId, 'sent_to_pharmacy', { pharmacyId: pharmacy.id });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'send_to_pharmacy',
        orderId: order.orderId
      });
    }
  }

  /**
   * Calcule le temps de préparation estimé
   */
  calculatePreparationTime(order) {
    const baseTime = 30; // 30 minutes de base
    const medicationTime = order.prescription.medications.length * 10; // 10 min par médicament
    const priorityMultiplier = order.priority === 'urgent' ? 0.5 : order.priority === 'emergency' ? 0.3 : 1;
    
    return Math.round((baseTime + medicationTime) * priorityMultiplier);
  }

  /**
   * Webhook pour recevoir les mises à jour de la pharmacie
   */
  async pharmacyWebhook(req, res) {
    try {
      const { orderId, status, pharmacyId, estimatedCompletionTime, actualCompletionTime } = req.body;

      const order = await Order.findOne({ orderId });
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Commande non trouvée'
        });
      }

      const oldStatus = order.status;
      let newStatus = status;

      // Mapper les statuts de la pharmacie vers nos statuts internes
      const statusMapping = {
        'received': 'pharmacy_received',
        'in_preparation': 'in_preparation',
        'completed': 'ready_for_delivery'
      };

      if (statusMapping[status]) {
        newStatus = statusMapping[status];
      }

      order.status = newStatus;
      order.audit.lastModifiedBy = `pharmacy-${pharmacyId}`;

      // Mettre à jour les informations de la pharmacie
      if (estimatedCompletionTime) {
        order.pharmacy.estimatedCompletionTime = new Date(estimatedCompletionTime);
      }

      if (actualCompletionTime) {
        order.pharmacy.actualCompletionTime = new Date(actualCompletionTime);
      }

      await order.save();

      // Logger l'audit
      logger.audit('order_status_updated_by_pharmacy', 'order', {
        orderId,
        oldStatus,
        newStatus,
        pharmacyId,
        ip: req.ip
      });

      // Si la commande est prête, l'assigner à une société de livraison
      if (newStatus === 'ready_for_delivery') {
        await this.assignToDelivery(order);
      }

      // Notifier le changement de statut
      await NotificationService.notifyOrderStatusChange(orderId, oldStatus, newStatus);

      res.json({
        success: true,
        data: {
          orderId,
          status: newStatus,
          processed: true
        }
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'pharmacy_webhook',
        orderId: req.body.orderId,
        ip: req.ip
      });

      res.status(500).json({
        success: false,
        error: 'Erreur lors du traitement du webhook pharmacie'
      });
    }
  }

  /**
   * Assigne la commande à une société de livraison
   */
  async assignToDelivery(order) {
    try {
      // Simuler l'assignation à une société de livraison
      // (dans un vrai système, cela pourrait être basé sur la zone géographique, 
      // la disponibilité, les tarifs, etc.)
      const deliveryCompanies = [
        {
          id: 'DELIVERY-RAPID-001',
          name: 'Rapid Pharma Delivery',
          type: 'moto',
          baseDeliveryTime: 45 // minutes
        },
        {
          id: 'DELIVERY-EXPRESS-001',
          name: 'Express Medical Transport',
          type: 'voiture',
          baseDeliveryTime: 60
        }
      ];

      const selectedCompany = order.priority === 'urgent' || order.priority === 'emergency' 
        ? deliveryCompanies[0] 
        : deliveryCompanies[1];

      const estimatedDeliveryTime = new Date(
        Date.now() + selectedCompany.baseDeliveryTime * 60 * 1000
      );

      order.delivery = {
        companyId: selectedCompany.id,
        companyName: selectedCompany.name,
        assignedAt: new Date(),
        estimatedDeliveryTime
      };

      order.status = 'assigned_to_delivery';
      await order.save();

      // Déclencher le workflow n8n pour notifier la société de livraison
      await NotificationService.triggerN8nWorkflow('delivery_assignment', {
        order: {
          id: order.orderId,
          priority: order.priority,
          deliveryAddress: order.deliveryAddress,
          pharmacy: order.pharmacy,
          estimatedDeliveryTime
        },
        delivery: order.delivery,
        patient: {
          firstName: order.patientId.firstName,
          phone: order.patientId.phone
        }
      }, order.orderId);

      logger.order(order.orderId, 'assigned_to_delivery', { 
        companyId: selectedCompany.id,
        estimatedDeliveryTime 
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'assign_to_delivery',
        orderId: order.orderId
      });
    }
  }

  /**
   * Webhook pour recevoir les mises à jour des sociétés de livraison
   */
  async deliveryWebhook(req, res) {
    try {
      const { 
        orderId, 
        status, 
        companyId, 
        driverId, 
        driverName, 
        driverPhone,
        vehicleInfo,
        location,
        estimatedArrival,
        deliveryPhoto,
        signature
      } = req.body;

      const order = await Order.findOne({ orderId }).populate('patientId');
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Commande non trouvée'
        });
      }

      const oldStatus = order.status;
      let newStatus = status;

      // Mapper les statuts de livraison vers nos statuts internes
      const statusMapping = {
        'picked_up': 'in_transit',
        'delivered': 'delivered',
        'delivery_failed': 'delivery_failed'
      };

      if (statusMapping[status]) {
        newStatus = statusMapping[status];
      }

      order.status = newStatus;
      order.audit.lastModifiedBy = `delivery-${companyId}`;

      // Mettre à jour les informations de livraison
      if (driverId) order.delivery.driverId = driverId;
      if (driverName) order.delivery.driverName = driverName;
      if (driverPhone) order.delivery.driverPhone = driverPhone;
      if (vehicleInfo) order.delivery.vehicleInfo = vehicleInfo;
      if (estimatedArrival) order.delivery.estimatedDeliveryTime = new Date(estimatedArrival);
      if (deliveryPhoto) order.delivery.deliveryPhoto = deliveryPhoto;
      if (signature) order.delivery.signature = signature;

      // Ajouter la localisation au statut history
      if (location) {
        order.statusHistory.push({
          status: newStatus,
          timestamp: new Date(),
          updatedBy: `driver-${driverId}`,
          location: {
            latitude: location.latitude,
            longitude: location.longitude,
            address: location.address
          }
        });
      }

      if (newStatus === 'delivered') {
        order.delivery.actualDeliveryTime = new Date();
        order.calculateProcessingTimes();
      }

      await order.save();

      // Logger l'audit
      logger.audit('order_status_updated_by_delivery', 'order', {
        orderId,
        oldStatus,
        newStatus,
        companyId,
        driverId,
        ip: req.ip
      });

      // Notifier le changement de statut
      await NotificationService.notifyOrderStatusChange(orderId, oldStatus, newStatus);

      // Si livraison réussie, envoyer l'enquête de satisfaction après délai
      if (newStatus === 'delivered') {
        setTimeout(async () => {
          await NotificationService.sendSatisfactionSurvey(orderId);
        }, 2 * 60 * 60 * 1000); // 2 heures après livraison
      }

      res.json({
        success: true,
        data: {
          orderId,
          status: newStatus,
          processed: true
        }
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'delivery_webhook',
        orderId: req.body.orderId,
        ip: req.ip
      });

      res.status(500).json({
        success: false,
        error: 'Erreur lors du traitement du webhook livraison'
      });
    }
  }

  /**
   * Récupère les détails d'une commande
   */
  async getOrder(req, res) {
    try {
      const { orderId } = req.params;
      const { includeHistory = false } = req.query;

      const order = await Order.findOne({ orderId }).populate('patientId', 'firstName lastName email phone');
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Commande non trouvée'
        });
      }

      const response = {
        orderId: order.orderId,
        status: order.status,
        readableStatus: order.getReadableStatus(),
        priority: order.priority,
        prescription: order.prescription,
        hospital: order.hospital,
        pharmacy: order.pharmacy,
        delivery: order.delivery,
        deliveryAddress: order.deliveryAddress,
        billing: order.billing,
        metrics: order.metrics,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt
      };

      if (includeHistory === 'true') {
        response.statusHistory = order.statusHistory;
        response.notifications = order.notifications;
      }

      // Logger l'accès aux données
      logger.audit('order_accessed', 'order', {
        orderId,
        accessedBy: req.user?.id || 'anonymous',
        ip: req.ip,
        userAgent: req.get('user-agent')
      });

      res.json({
        success: true,
        data: response
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'get_order',
        orderId: req.params.orderId,
        ip: req.ip
      });

      res.status(500).json({
        success: false,
        error: 'Erreur lors de la récupération de la commande'
      });
    }
  }

  /**
   * Liste les commandes d'un patient
   */
  async getPatientOrders(req, res) {
    try {
      const { patientId } = req.params;
      const { 
        status, 
        limit = 20, 
        offset = 0, 
        sortBy = 'createdAt', 
        sortOrder = 'desc' 
      } = req.query;

      const patient = await Patient.findOne({ patientId });
      if (!patient) {
        return res.status(404).json({
          success: false,
          error: 'Patient non trouvé'
        });
      }

      const filter = { patientId: patient._id };
      if (status) filter.status = status;

      const orders = await Order.find(filter)
        .select('-prescription.medications -notifications -audit')
        .sort({ [sortBy]: sortOrder === 'desc' ? -1 : 1 })
        .limit(parseInt(limit))
        .skip(parseInt(offset));

      const total = await Order.countDocuments(filter);

      // Logger l'accès aux données
      logger.audit('patient_orders_accessed', 'orders', {
        patientId,
        accessedBy: req.user?.id || 'anonymous',
        count: orders.length,
        ip: req.ip
      });

      res.json({
        success: true,
        data: {
          orders: orders.map(order => ({
            orderId: order.orderId,
            status: order.status,
            readableStatus: order.getReadableStatus(),
            priority: order.priority,
            hospital: order.hospital,
            pharmacy: order.pharmacy,
            delivery: order.delivery,
            billing: order.billing,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt
          })),
          pagination: {
            total,
            limit: parseInt(limit),
            offset: parseInt(offset),
            hasMore: parseInt(offset) + parseInt(limit) < total
          }
        }
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'get_patient_orders',
        patientId: req.params.patientId,
        ip: req.ip
      });

      res.status(500).json({
        success: false,
        error: 'Erreur lors de la récupération des commandes'
      });
    }
  }

  /**
   * Annule une commande
   */
  async cancelOrder(req, res) {
    try {
      const { orderId } = req.params;
      const { reason, cancelledBy } = req.body;

      const order = await Order.findOne({ orderId }).populate('patientId');
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Commande non trouvée'
        });
      }

      // Vérifier si la commande peut être annulée
      const cancellableStatuses = ['pending_validation', 'validated', 'sent_to_pharmacy', 'pharmacy_received'];
      if (!cancellableStatuses.includes(order.status)) {
        return res.status(400).json({
          success: false,
          error: 'La commande ne peut plus être annulée'
        });
      }

      const oldStatus = order.status;
      order.status = 'cancelled';
      order.audit.lastModifiedBy = cancelledBy;

      order.statusHistory.push({
        status: 'cancelled',
        timestamp: new Date(),
        updatedBy: cancelledBy,
        notes: reason
      });

      await order.save();

      // Logger l'audit
      logger.audit('order_cancelled', 'order', {
        orderId,
        reason,
        cancelledBy,
        previousStatus: oldStatus,
        ip: req.ip
      });

      // Notifier l'annulation
      await NotificationService.notifyOrderStatusChange(orderId, oldStatus, 'cancelled');

      res.json({
        success: true,
        data: {
          orderId,
          status: 'cancelled',
          cancelledAt: new Date(),
          reason
        }
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'cancel_order',
        orderId: req.params.orderId,
        ip: req.ip
      });

      res.status(500).json({
        success: false,
        error: 'Erreur lors de l\'annulation de la commande'
      });
    }
  }

  /**
   * Endpoint pour la relance des notifications échouées
   */
  async retryNotifications(req, res) {
    try {
      const { orderId } = req.params;

      const order = await Order.findOne({ orderId });
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Commande non trouvée'
        });
      }

      await NotificationService.retryFailedNotifications(orderId);

      logger.audit('notifications_retried', 'order', {
        orderId,
        retriedBy: req.user?.id || 'system',
        ip: req.ip
      });

      res.json({
        success: true,
        message: 'Relance des notifications initiée'
      });

    } catch (error) {
      logger.errorWithContext(error, {
        action: 'retry_notifications',
        orderId: req.params.orderId,
        ip: req.ip
      });

      res.status(500).json({
        success: false,
        error: 'Erreur lors de la relance des notifications'
      });
    }
  }
}

module.exports = new OrderController();