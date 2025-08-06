const twilio = require('twilio');
const sgMail = require('@sendgrid/mail');
const admin = require('firebase-admin');
const logger = require('../utils/logger');
const templateService = require('./templateService');
const auditService = require('./auditService');

class NotificationService {
  constructor() {
    this.initializeServices();
  }

  initializeServices() {
    // Configuration Twilio pour SMS
    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
      this.twilioClient = twilio(
        process.env.TWILIO_ACCOUNT_SID,
        process.env.TWILIO_AUTH_TOKEN
      );
      logger.info('Twilio SMS service initialized');
    } else {
      logger.warn('Twilio credentials not provided, SMS service disabled');
    }

    // Configuration SendGrid pour emails
    if (process.env.SENDGRID_API_KEY) {
      sgMail.setApiKey(process.env.SENDGRID_API_KEY);
      logger.info('SendGrid email service initialized');
    } else {
      logger.warn('SendGrid API key not provided, email service disabled');
    }

    // Configuration Firebase pour notifications push
    if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PRIVATE_KEY) {
      try {
        const serviceAccount = {
          type: "service_account",
          project_id: process.env.FIREBASE_PROJECT_ID,
          private_key_id: process.env.FIREBASE_PRIVATE_KEY_ID,
          private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
          client_email: process.env.FIREBASE_CLIENT_EMAIL,
          client_id: process.env.FIREBASE_CLIENT_ID,
          auth_uri: process.env.FIREBASE_AUTH_URI,
          token_uri: process.env.FIREBASE_TOKEN_URI
        };

        admin.initializeApp({
          credential: admin.credential.cert(serviceAccount),
          projectId: process.env.FIREBASE_PROJECT_ID
        });

        this.messaging = admin.messaging();
        logger.info('Firebase push notification service initialized');
      } catch (error) {
        logger.error('Failed to initialize Firebase', { error: error.message });
      }
    } else {
      logger.warn('Firebase credentials not provided, push notification service disabled');
    }
  }

  async sendNotification(notificationData) {
    const {
      patientId,
      orderId,
      type,
      message,
      channels = ['email'],
      templateData = {},
      priority = 'normal'
    } = notificationData;

    const results = {
      success: [],
      failed: [],
      notificationId: `notif_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    };

    logger.info('Sending notification', {
      notificationId: results.notificationId,
      patientId,
      orderId,
      type,
      channels
    });

    // Récupérer les données du patient pour les coordonnées
    const patientData = await this.getPatientContactInfo(patientId);
    if (!patientData) {
      throw new Error(`Patient ${patientId} not found`);
    }

    // Préparer les données du template
    const contextData = {
      ...templateData,
      patientName: patientData.firstName + ' ' + patientData.lastName,
      orderId,
      message,
      timestamp: new Date().toISOString(),
      trackingUrl: `${process.env.REACT_APP_API_URL}/orders/${orderId}/track`
    };

    // Envoyer selon les canaux demandés
    for (const channel of channels) {
      try {
        let result;
        switch (channel) {
          case 'email':
            result = await this.sendEmail(patientData.email, type, contextData);
            break;
          case 'sms':
            result = await this.sendSMS(patientData.phone, type, contextData);
            break;
          case 'push':
            result = await this.sendPushNotification(patientData.deviceTokens, type, contextData);
            break;
          default:
            throw new Error(`Unknown notification channel: ${channel}`);
        }

        results.success.push({
          channel,
          messageId: result.messageId,
          timestamp: new Date().toISOString()
        });

        // Log d'audit
        await auditService.logEvent({
          type: 'NOTIFICATION_SENT',
          channel,
          patientId,
          orderId,
          notificationId: results.notificationId,
          messageId: result.messageId,
          notificationType: type,
          timestamp: new Date()
        });

      } catch (error) {
        logger.error(`Failed to send ${channel} notification`, {
          error: error.message,
          patientId,
          orderId,
          type
        });

        results.failed.push({
          channel,
          error: error.message,
          timestamp: new Date().toISOString()
        });
      }
    }

    // Programmer les relances si des notifications ont échoué
    if (results.failed.length > 0 && priority === 'high') {
      await this.scheduleRetry(notificationData, results.failed);
    }

    return results;
  }

  async sendEmail(email, type, data) {
    if (!this.isEmailServiceAvailable()) {
      throw new Error('Email service not available');
    }

    const template = await templateService.getEmailTemplate(type);
    const html = await templateService.renderTemplate(template.html, data);
    const text = await templateService.renderTemplate(template.text, data);

    const msg = {
      to: email,
      from: {
        email: process.env.SENDGRID_FROM_EMAIL,
        name: process.env.SENDGRID_FROM_NAME
      },
      subject: template.subject,
      text,
      html,
      trackingSettings: {
        clickTracking: {
          enable: true
        },
        openTracking: {
          enable: true
        }
      }
    };

    const response = await sgMail.send(msg);
    
    return {
      messageId: response[0].headers['x-message-id'],
      status: 'sent'
    };
  }

  async sendSMS(phone, type, data) {
    if (!this.isSMSServiceAvailable()) {
      throw new Error('SMS service not available');
    }

    const template = await templateService.getSMSTemplate(type);
    const message = await templateService.renderTemplate(template.text, data);

    const response = await this.twilioClient.messages.create({
      body: message,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: phone
    });

    return {
      messageId: response.sid,
      status: response.status
    };
  }

  async sendPushNotification(deviceTokens, type, data) {
    if (!this.isPushServiceAvailable()) {
      throw new Error('Push notification service not available');
    }

    if (!deviceTokens || deviceTokens.length === 0) {
      throw new Error('No device tokens available');
    }

    const template = await templateService.getPushTemplate(type);
    const title = await templateService.renderTemplate(template.title, data);
    const body = await templateService.renderTemplate(template.body, data);

    const message = {
      notification: {
        title,
        body
      },
      data: {
        orderId: data.orderId || '',
        type,
        timestamp: data.timestamp,
        trackingUrl: data.trackingUrl || ''
      },
      tokens: Array.isArray(deviceTokens) ? deviceTokens : [deviceTokens]
    };

    const response = await this.messaging.sendMulticast(message);

    return {
      messageId: `push_${Date.now()}`,
      successCount: response.successCount,
      failureCount: response.failureCount,
      responses: response.responses
    };
  }

  async scheduleRetry(originalNotification, failedChannels, attempt = 1) {
    const maxAttempts = parseInt(process.env.NOTIFICATION_RETRY_ATTEMPTS) || 3;
    
    if (attempt >= maxAttempts) {
      logger.error('Max retry attempts reached', {
        notificationData: originalNotification,
        failedChannels,
        attempt
      });
      
      // Alerter l'administrateur
      await this.alertAdmin({
        type: 'NOTIFICATION_FAILED',
        data: originalNotification,
        failedChannels,
        attempts: attempt
      });
      
      return;
    }

    const delay = Math.pow(2, attempt) * parseInt(process.env.NOTIFICATION_RETRY_DELAY_MS || 5000);
    
    logger.info('Scheduling notification retry', {
      attempt: attempt + 1,
      delay,
      failedChannels: failedChannels.map(f => f.channel)
    });

    setTimeout(async () => {
      const retryChannels = failedChannels.map(f => f.channel);
      const retryNotification = {
        ...originalNotification,
        channels: retryChannels
      };

      try {
        const results = await this.sendNotification(retryNotification);
        
        if (results.failed.length > 0) {
          await this.scheduleRetry(originalNotification, results.failed, attempt + 1);
        }
      } catch (error) {
        logger.error('Retry notification failed', {
          error: error.message,
          attempt: attempt + 1
        });
        
        await this.scheduleRetry(originalNotification, failedChannels, attempt + 1);
      }
    }, delay);
  }

  async alertAdmin(alertData) {
    try {
      if (process.env.ADMIN_EMAIL) {
        await this.sendEmail(process.env.ADMIN_EMAIL, 'admin_alert', alertData);
      }
      
      if (process.env.ALERT_PHONE_NUMBER) {
        await this.sendSMS(process.env.ALERT_PHONE_NUMBER, 'admin_alert_sms', alertData);
      }
    } catch (error) {
      logger.error('Failed to alert admin', { error: error.message, alertData });
    }
  }

  async getPatientContactInfo(patientId) {
    // Cette méthode devrait récupérer les informations du patient depuis la base de données
    // Pour l'exemple, nous retournons des données fictives
    return {
      id: patientId,
      firstName: 'Jean',
      lastName: 'Dupont',
      email: 'patient@example.com',
      phone: '+33123456789',
      deviceTokens: ['device_token_example']
    };
  }

  isEmailServiceAvailable() {
    return !!process.env.SENDGRID_API_KEY;
  }

  isSMSServiceAvailable() {
    return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  }

  isPushServiceAvailable() {
    return !!this.messaging;
  }

  async getNotificationStats(timeRange = '24h') {
    return await auditService.getNotificationStats(timeRange);
  }

  async validateNotificationChannels(channels) {
    const availableChannels = [];
    
    if (channels.includes('email') && this.isEmailServiceAvailable()) {
      availableChannels.push('email');
    }
    
    if (channels.includes('sms') && this.isSMSServiceAvailable()) {
      availableChannels.push('sms');
    }
    
    if (channels.includes('push') && this.isPushServiceAvailable()) {
      availableChannels.push('push');
    }
    
    return availableChannels;
  }
}

module.exports = new NotificationService();