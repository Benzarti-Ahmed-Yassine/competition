const axios = require('axios');
const twilio = require('twilio');
const nodemailer = require('nodemailer');
const admin = require('firebase-admin');
const logger = require('../utils/logger');
const Order = require('../models/Order');
const Patient = require('../models/Patient');

class NotificationService {
  constructor() {
    this.n8nWebhookUrl = process.env.N8N_WEBHOOK_URL;
    this.n8nApiUrl = process.env.N8N_API_URL;
    this.n8nApiKey = process.env.N8N_API_KEY;
    
    // Configuration Twilio pour SMS
    this.twilioClient = twilio(
      process.env.TWILIO_ACCOUNT_SID,
      process.env.TWILIO_AUTH_TOKEN
    );
    
    // Configuration Email
    this.emailTransporter = nodemailer.createTransporter({
      host: process.env.SMTP_HOST,
      port: process.env.SMTP_PORT,
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });
    
    // Configuration Firebase pour notifications push
    if (process.env.FIREBASE_PROJECT_ID) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL
        })
      });
    }
  }

  /**
   * Déclenche un workflow n8n via webhook
   * @param {string} workflowType - Type de workflow (order_created, order_status_changed, etc.)
   * @param {Object} data - Données à envoyer au workflow
   * @param {string} orderId - ID de la commande
   */
  async triggerN8nWorkflow(workflowType, data, orderId) {
    try {
      const webhookUrl = `${this.n8nWebhookUrl}/${workflowType}`;
      
      const payload = {
        workflowType,
        timestamp: new Date().toISOString(),
        orderId,
        data
      };

      logger.info(`Déclenchement workflow n8n: ${workflowType}`, { orderId, webhookUrl });

      const response = await axios.post(webhookUrl, payload, {
        headers: {
          'Content-Type': 'application/json',
          'X-N8N-API-KEY': this.n8nApiKey
        },
        timeout: 10000
      });

      // Enregistrer la notification dans la commande
      if (orderId) {
        await this.logNotification(orderId, 'webhook', webhookUrl, 
          `Workflow n8n ${workflowType}`, 'sent', response.data?.executionId);
      }

      logger.info(`Workflow n8n déclenché avec succès`, { 
        workflowType, 
        orderId, 
        executionId: response.data?.executionId 
      });

      return response.data;
    } catch (error) {
      logger.error(`Erreur lors du déclenchement du workflow n8n: ${workflowType}`, {
        error: error.message,
        orderId,
        stack: error.stack
      });

      // Enregistrer l'échec
      if (orderId) {
        await this.logNotification(orderId, 'webhook', this.n8nWebhookUrl, 
          `Workflow n8n ${workflowType}`, 'failed');
      }

      throw error;
    }
  }

  /**
   * Envoie une notification directe par email
   * @param {string} to - Adresse email du destinataire
   * @param {string} subject - Sujet de l'email
   * @param {string} htmlContent - Contenu HTML de l'email
   * @param {string} orderId - ID de la commande
   */
  async sendEmail(to, subject, htmlContent, orderId = null) {
    try {
      const mailOptions = {
        from: `"Pharmacie Centrale" <${process.env.SMTP_USER}>`,
        to,
        subject,
        html: htmlContent
      };

      const result = await this.emailTransporter.sendMail(mailOptions);
      
      logger.info(`Email envoyé avec succès`, { to, subject, orderId, messageId: result.messageId });

      if (orderId) {
        await this.logNotification(orderId, 'email', to, subject, 'sent');
      }

      return result;
    } catch (error) {
      logger.error(`Erreur lors de l'envoi d'email`, {
        error: error.message,
        to,
        subject,
        orderId
      });

      if (orderId) {
        await this.logNotification(orderId, 'email', to, subject, 'failed');
      }

      throw error;
    }
  }

  /**
   * Envoie un SMS via Twilio
   * @param {string} to - Numéro de téléphone du destinataire
   * @param {string} message - Message à envoyer
   * @param {string} orderId - ID de la commande
   */
  async sendSMS(to, message, orderId = null) {
    try {
      const result = await this.twilioClient.messages.create({
        body: message,
        from: process.env.TWILIO_PHONE_NUMBER,
        to
      });

      logger.info(`SMS envoyé avec succès`, { to, orderId, sid: result.sid });

      if (orderId) {
        await this.logNotification(orderId, 'sms', to, message, 'sent', result.sid);
      }

      return result;
    } catch (error) {
      logger.error(`Erreur lors de l'envoi de SMS`, {
        error: error.message,
        to,
        orderId
      });

      if (orderId) {
        await this.logNotification(orderId, 'sms', to, message, 'failed');
      }

      throw error;
    }
  }

  /**
   * Envoie une notification push via Firebase
   * @param {Array} fcmTokens - Tokens FCM des appareils
   * @param {string} title - Titre de la notification
   * @param {string} body - Corps de la notification
   * @param {Object} data - Données additionnelles
   * @param {string} orderId - ID de la commande
   */
  async sendPushNotification(fcmTokens, title, body, data = {}, orderId = null) {
    try {
      if (!fcmTokens || fcmTokens.length === 0) {
        logger.warn(`Aucun token FCM fourni pour la notification push`, { orderId });
        return;
      }

      const message = {
        notification: {
          title,
          body
        },
        data: {
          ...data,
          orderId: orderId || '',
          timestamp: new Date().toISOString()
        },
        tokens: fcmTokens.map(token => typeof token === 'string' ? token : token.token)
      };

      const response = await admin.messaging().sendMulticast(message);
      
      logger.info(`Notification push envoyée`, { 
        orderId, 
        successCount: response.successCount, 
        failureCount: response.failureCount 
      });

      if (orderId) {
        await this.logNotification(orderId, 'push', fcmTokens.join(','), title, 
          response.successCount > 0 ? 'sent' : 'failed');
      }

      return response;
    } catch (error) {
      logger.error(`Erreur lors de l'envoi de notification push`, {
        error: error.message,
        orderId
      });

      if (orderId) {
        await this.logNotification(orderId, 'push', fcmTokens.join(','), title, 'failed');
      }

      throw error;
    }
  }

  /**
   * Workflow complet de notification pour un changement de statut de commande
   * @param {string} orderId - ID de la commande
   * @param {string} oldStatus - Ancien statut
   * @param {string} newStatus - Nouveau statut
   */
  async notifyOrderStatusChange(orderId, oldStatus, newStatus) {
    try {
      const order = await Order.findOne({ orderId }).populate('patientId');
      if (!order) {
        throw new Error(`Commande non trouvée: ${orderId}`);
      }

      const patient = order.patientId;
      if (!patient) {
        throw new Error(`Patient non trouvé pour la commande: ${orderId}`);
      }

      // Données pour le workflow n8n
      const workflowData = {
        order: {
          id: order.orderId,
          status: newStatus,
          readableStatus: order.getReadableStatus(patient.notificationPreferences.language),
          priority: order.priority,
          estimatedDeliveryTime: order.delivery?.estimatedDeliveryTime,
          pharmacy: order.pharmacy,
          delivery: order.delivery
        },
        patient: {
          id: patient.patientId,
          firstName: patient.firstName,
          lastName: patient.lastName,
          email: patient.email,
          phone: patient.phone,
          preferences: patient.notificationPreferences,
          fcmTokens: patient.fcmTokens
        },
        previousStatus: oldStatus,
        timestamp: new Date().toISOString()
      };

      // Déclencher le workflow n8n principal
      await this.triggerN8nWorkflow('order_status_changed', workflowData, orderId);

      // Notifications directes selon le statut
      await this.sendStatusSpecificNotifications(order, patient, newStatus);

      logger.info(`Notifications de changement de statut envoyées`, { 
        orderId, 
        oldStatus, 
        newStatus,
        patientId: patient.patientId 
      });

    } catch (error) {
      logger.error(`Erreur lors de l'envoi des notifications de changement de statut`, {
        error: error.message,
        orderId,
        oldStatus,
        newStatus
      });
      throw error;
    }
  }

  /**
   * Envoie des notifications spécifiques selon le statut
   * @param {Object} order - Commande
   * @param {Object} patient - Patient
   * @param {string} status - Nouveau statut
   */
  async sendStatusSpecificNotifications(order, patient, status) {
    const language = patient.notificationPreferences.language;
    const preferences = patient.notificationPreferences;

    const messages = this.getStatusMessages(status, language, order);

    try {
      // Email si activé
      if (preferences.email) {
        await this.sendEmail(
          patient.email,
          messages.email.subject,
          messages.email.html,
          order.orderId
        );
      }

      // SMS si activé
      if (preferences.sms) {
        await this.sendSMS(
          patient.phone,
          messages.sms,
          order.orderId
        );
      }

      // Notification push si activée
      if (preferences.push && patient.fcmTokens.length > 0) {
        await this.sendPushNotification(
          patient.fcmTokens,
          messages.push.title,
          messages.push.body,
          { orderId: order.orderId, status },
          order.orderId
        );
      }

    } catch (error) {
      logger.error(`Erreur lors de l'envoi des notifications spécifiques`, {
        error: error.message,
        orderId: order.orderId,
        status
      });
    }
  }

  /**
   * Génère les messages selon le statut et la langue
   * @param {string} status - Statut de la commande
   * @param {string} language - Langue ('fr' ou 'en')
   * @param {Object} order - Commande
   */
  getStatusMessages(status, language, order) {
    const templates = {
      fr: {
        validated: {
          email: {
            subject: 'Commande validée - Préparation en cours',
            html: `
              <h2>Votre commande a été validée</h2>
              <p>Bonjour ${order.patientId.firstName},</p>
              <p>Votre commande <strong>${order.orderId}</strong> a été validée par votre médecin et envoyée à la pharmacie centrale pour préparation.</p>
              <p>Vous recevrez une notification dès que vos médicaments seront prêts pour la livraison.</p>
              <p>Cordialement,<br>L'équipe Pharmacie Centrale</p>
            `
          },
          sms: `Votre commande ${order.orderId} a été validée et est en cours de préparation. Vous serez notifié dès qu'elle sera prête.`,
          push: {
            title: 'Commande validée',
            body: `Votre commande ${order.orderId} est en cours de préparation`
          }
        },
        ready_for_delivery: {
          email: {
            subject: 'Médicaments prêts - Livraison programmée',
            html: `
              <h2>Vos médicaments sont prêts</h2>
              <p>Bonjour ${order.patientId.firstName},</p>
              <p>Votre commande <strong>${order.orderId}</strong> a été préparée avec soin par notre pharmacie centrale.</p>
              <p>La livraison sera effectuée par <strong>${order.delivery?.companyName || 'notre partenaire de livraison'}</strong>.</p>
              ${order.delivery?.estimatedDeliveryTime ? `<p>Livraison estimée: <strong>${new Date(order.delivery.estimatedDeliveryTime).toLocaleDateString('fr-FR')}</strong></p>` : ''}
              <p>Vous recevrez une notification avec les détails du livreur dès le début de la livraison.</p>
            `
          },
          sms: `Vos médicaments (commande ${order.orderId}) sont prêts ! Livraison en cours d'organisation. Vous serez notifié du départ.`,
          push: {
            title: 'Médicaments prêts',
            body: `Commande ${order.orderId} prête pour livraison`
          }
        },
        in_transit: {
          email: {
            subject: 'Livraison en cours - Suivi temps réel',
            html: `
              <h2>Votre livraison est en cours</h2>
              <p>Bonjour ${order.patientId.firstName},</p>
              <p>Votre commande <strong>${order.orderId}</strong> est actuellement en cours de livraison.</p>
              ${order.delivery?.driverName ? `<p>Livreur: <strong>${order.delivery.driverName}</strong></p>` : ''}
              ${order.delivery?.driverPhone ? `<p>Contact livreur: <strong>${order.delivery.driverPhone}</strong></p>` : ''}
              <p>Merci de vous assurer d'être disponible à l'adresse de livraison.</p>
            `
          },
          sms: `🚚 Votre commande ${order.orderId} est en cours de livraison. ${order.delivery?.driverPhone ? `Contact livreur: ${order.delivery.driverPhone}` : 'Vous serez contacté par le livreur.'}`,
          push: {
            title: 'Livraison en cours',
            body: `Le livreur se dirige vers vous avec la commande ${order.orderId}`
          }
        },
        delivered: {
          email: {
            subject: 'Livraison réussie - Merci pour votre confiance',
            html: `
              <h2>Livraison réussie !</h2>
              <p>Bonjour ${order.patientId.firstName},</p>
              <p>Votre commande <strong>${order.orderId}</strong> a été livrée avec succès.</p>
              <p>Nous espérons que vous êtes satisfait(e) de notre service. N'hésitez pas à nous faire part de vos commentaires.</p>
              <p>Prenez soin de vous,<br>L'équipe Pharmacie Centrale</p>
            `
          },
          sms: `✅ Livraison réussie ! Commande ${order.orderId} livrée. Merci pour votre confiance.`,
          push: {
            title: 'Livraison réussie',
            body: `Commande ${order.orderId} livrée avec succès`
          }
        }
      },
      en: {
        validated: {
          email: {
            subject: 'Order Validated - Preparation in Progress',
            html: `
              <h2>Your order has been validated</h2>
              <p>Hello ${order.patientId.firstName},</p>
              <p>Your order <strong>${order.orderId}</strong> has been validated by your doctor and sent to the central pharmacy for preparation.</p>
              <p>You will receive a notification as soon as your medications are ready for delivery.</p>
              <p>Best regards,<br>Central Pharmacy Team</p>
            `
          },
          sms: `Your order ${order.orderId} has been validated and is being prepared. You will be notified when ready.`,
          push: {
            title: 'Order Validated',
            body: `Your order ${order.orderId} is being prepared`
          }
        }
        // ... autres statuts en anglais
      }
    };

    return templates[language]?.[status] || templates.fr[status] || {
      email: { subject: 'Mise à jour de commande', html: 'Votre commande a été mise à jour.' },
      sms: 'Mise à jour de votre commande.',
      push: { title: 'Mise à jour', body: 'Votre commande a été mise à jour.' }
    };
  }

  /**
   * Enregistre une notification dans l'historique de la commande
   * @param {string} orderId - ID de la commande
   * @param {string} type - Type de notification
   * @param {string} recipient - Destinataire
   * @param {string} message - Message envoyé
   * @param {string} status - Statut d'envoi
   * @param {string} externalId - ID externe (Twilio SID, n8n execution ID, etc.)
   */
  async logNotification(orderId, type, recipient, message, status, externalId = null) {
    try {
      await Order.findOneAndUpdate(
        { orderId },
        {
          $push: {
            notifications: {
              type,
              recipient,
              message: message.substring(0, 500), // Limiter la taille
              status,
              sentAt: new Date(),
              n8nExecutionId: externalId,
              retryCount: 0
            }
          }
        }
      );
    } catch (error) {
      logger.error(`Erreur lors de l'enregistrement de la notification`, {
        error: error.message,
        orderId,
        type
      });
    }
  }

  /**
   * Gère les relances automatiques pour les notifications échouées
   * @param {string} orderId - ID de la commande
   * @param {number} maxRetries - Nombre maximum de tentatives
   */
  async retryFailedNotifications(orderId, maxRetries = 3) {
    try {
      const order = await Order.findOne({ orderId }).populate('patientId');
      if (!order) return;

      const failedNotifications = order.notifications.filter(
        n => n.status === 'failed' && n.retryCount < maxRetries
      );

      for (const notification of failedNotifications) {
        try {
          logger.info(`Tentative de relance notification`, { 
            orderId, 
            type: notification.type, 
            retryCount: notification.retryCount + 1 
          });

          // Relancer selon le type
          switch (notification.type) {
            case 'email':
              await this.sendEmail(notification.recipient, 'Relance', notification.message, orderId);
              break;
            case 'sms':
              await this.sendSMS(notification.recipient, notification.message, orderId);
              break;
            case 'push':
              const patient = order.patientId;
              await this.sendPushNotification(patient.fcmTokens, 'Notification', notification.message, {}, orderId);
              break;
          }

          // Marquer comme relancée
          await Order.findOneAndUpdate(
            { orderId, 'notifications._id': notification._id },
            { 
              $set: { 
                'notifications.$.retryCount': notification.retryCount + 1,
                'notifications.$.status': 'sent'
              }
            }
          );

        } catch (retryError) {
          logger.error(`Échec de la relance`, {
            error: retryError.message,
            orderId,
            notificationId: notification._id
          });
        }
      }

    } catch (error) {
      logger.error(`Erreur lors de la gestion des relances`, {
        error: error.message,
        orderId
      });
    }
  }

  /**
   * Envoie une notification de satisfaction après livraison
   * @param {string} orderId - ID de la commande
   */
  async sendSatisfactionSurvey(orderId) {
    try {
      const order = await Order.findOne({ orderId }).populate('patientId');
      if (!order || order.status !== 'delivered') return;

      const patient = order.patientId;
      const surveyData = {
        orderId,
        patientId: patient.patientId,
        surveyUrl: `${process.env.FRONTEND_URL}/survey/${orderId}`,
        patient: {
          firstName: patient.firstName,
          email: patient.email,
          phone: patient.phone,
          language: patient.notificationPreferences.language
        }
      };

      // Déclencher le workflow n8n pour l'enquête de satisfaction
      await this.triggerN8nWorkflow('satisfaction_survey', surveyData, orderId);

      logger.info(`Enquête de satisfaction envoyée`, { orderId, patientId: patient.patientId });

    } catch (error) {
      logger.error(`Erreur lors de l'envoi de l'enquête de satisfaction`, {
        error: error.message,
        orderId
      });
    }
  }
}

module.exports = new NotificationService();