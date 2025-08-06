# Documentation API - Système de Notifications Pharmaceutiques

## Vue d'ensemble

Cette API permet l'intégration et l'automatisation des notifications dans la chaîne logistique pharmaceutique. Elle sert d'interface entre les différents systèmes (SIH, pharmacie, livraison) et n8n pour orchestrer les communications.

**URL de base**: `http://localhost:3000` (développement) / `https://api.pharmacy-system.com` (production)

## Authentification

L'API utilise l'authentification JWT (JSON Web Tokens). 

### Obtenir un token

```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "password123"
}
```

**Réponse**:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "user_123",
    "email": "user@example.com",
    "role": "patient"
  },
  "expiresIn": "24h"
}
```

### Utiliser le token

Incluez le token dans l'en-tête Authorization de vos requêtes :

```http
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

## Endpoints des Webhooks

### 1. Validation de commande (SIH)

Déclenché quand une prescription est validée par l'hôpital.

```http
POST /webhooks/sih/order-validated
Content-Type: application/json
X-Webhook-Signature: sha256=signature_calculée

{
  "orderId": "ORDER_001",
  "patientId": "PATIENT_123",
  "prescriptionId": "RX_456",
  "medications": [
    {
      "name": "Paracétamol 500mg",
      "quantity": 20,
      "unit": "comprimés",
      "dosage": "1 comprimé toutes les 6h",
      "instructions": "À prendre avec de l'eau"
    }
  ],
  "priority": "normal",
  "deliveryAddress": {
    "street": "123 Rue de la Santé",
    "city": "Paris",
    "postalCode": "75001",
    "country": "France"
  },
  "validatedBy": "Dr. Martin",
  "validatedAt": "2024-01-15T10:30:00Z"
}
```

**Réponse**:
```json
{
  "message": "Order validation processed successfully",
  "orderId": "ORDER_001",
  "status": "processed",
  "timestamp": "2024-01-15T10:30:05Z"
}
```

### 2. Commande prête (Pharmacie)

Déclenché quand la pharmacie a préparé la commande.

```http
POST /webhooks/pharmacy/order-ready
Content-Type: application/json
X-Webhook-Signature: sha256=signature_calculée

{
  "orderId": "ORDER_001",
  "pharmacyId": "PHARMACY_CENTRAL",
  "preparationTime": "45 minutes",
  "medications": [
    {
      "name": "Paracétamol 500mg",
      "quantity": 20,
      "batchNumber": "LOT123456",
      "expiryDate": "2025-12-31"
    }
  ],
  "pickupInstructions": "Commande disponible au comptoir principal",
  "pharmacyAddress": "456 Avenue des Médicaments, 75002 Paris",
  "contactPerson": "Pharmacien Dupont",
  "contactPhone": "+33123456789",
  "readyAt": "2024-01-15T11:15:00Z"
}
```

### 3. Livraison commencée

Déclenché quand le livreur commence la livraison.

```http
POST /webhooks/delivery/started
Content-Type: application/json
X-Webhook-Signature: sha256=signature_calculée

{
  "orderId": "ORDER_001",
  "deliveryId": "DELIVERY_789",
  "patientId": "PATIENT_123",
  "driverId": "DRIVER_456",
  "driverName": "Jean Livreur",
  "driverPhone": "+33987654321",
  "vehicleInfo": {
    "type": "Scooter",
    "plate": "AB123CD",
    "color": "Bleu"
  },
  "estimatedDeliveryTime": "30 minutes",
  "trackingUrl": "https://track.delivery.com/DELIVERY_789",
  "startedAt": "2024-01-15T12:00:00Z"
}
```

### 4. Livraison terminée

Déclenché quand la livraison est complétée.

```http
POST /webhooks/delivery/completed
Content-Type: application/json
X-Webhook-Signature: sha256=signature_calculée

{
  "orderId": "ORDER_001",
  "deliveryId": "DELIVERY_789",
  "patientId": "PATIENT_123",
  "deliveredAt": "2024-01-15T12:25:00Z",
  "recipientName": "Jean Dupont",
  "signatureUrl": "https://signatures.delivery.com/sign_123.png",
  "photoUrl": "https://photos.delivery.com/delivery_123.jpg",
  "deliveryNotes": "Livraison effectuée en main propre",
  "location": {
    "latitude": 48.8566,
    "longitude": 2.3522
  }
}
```

### 5. Échec de livraison

Déclenché en cas de problème lors de la livraison.

```http
POST /webhooks/delivery/failed
Content-Type: application/json
X-Webhook-Signature: sha256=signature_calculée

{
  "orderId": "ORDER_001",
  "deliveryId": "DELIVERY_789",
  "patientId": "PATIENT_123",
  "failureReason": "Personne au domicile",
  "failureTime": "2024-01-15T12:30:00Z",
  "nextAttemptTime": "2024-01-16T10:00:00Z",
  "maxAttempts": 3,
  "currentAttempt": 1,
  "driverNotes": "Aucune réponse à la porte, boîte aux lettres pleine"
}
```

### 6. Mise à jour de statut en temps réel

Pour les mises à jour de position pendant la livraison.

```http
POST /webhooks/delivery/status-update
Content-Type: application/json
X-Webhook-Signature: sha256=signature_calculée

{
  "orderId": "ORDER_001",
  "deliveryId": "DELIVERY_789",
  "patientId": "PATIENT_123",
  "currentLocation": "En route, 5 minutes de votre domicile",
  "estimatedTimeRemaining": 5,
  "status": "approaching",
  "message": "Le livreur arrive dans 5 minutes",
  "coordinates": {
    "latitude": 48.8566,
    "longitude": 2.3522
  },
  "updateTime": "2024-01-15T12:20:00Z"
}
```

## Endpoints API pour l'interface patient

### Authentification

#### Connexion
```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "patient@example.com",
  "password": "password123"
}
```

#### Inscription
```http
POST /api/auth/register
Content-Type: application/json

{
  "firstName": "Jean",
  "lastName": "Dupont",
  "email": "jean.dupont@example.com",
  "password": "password123",
  "phone": "+33123456789",
  "dateOfBirth": "1990-01-15",
  "address": {
    "street": "123 Rue Example",
    "city": "Paris",
    "postalCode": "75001",
    "country": "France"
  }
}
```

### Commandes

#### Obtenir les détails d'une commande
```http
GET /api/orders/{orderId}
Authorization: Bearer {token}
```

**Réponse**:
```json
{
  "id": "ORDER_001",
  "status": "in_transit",
  "createdAt": "2024-01-15T10:30:00Z",
  "estimatedDelivery": "2024-01-15T12:30:00Z",
  "medications": [
    {
      "name": "Paracétamol 500mg",
      "quantity": 20,
      "unit": "comprimés",
      "dosage": "1 comprimé toutes les 6h"
    }
  ],
  "delivery": {
    "driver": {
      "name": "Jean Livreur",
      "phone": "+33987654321"
    },
    "vehicle": {
      "type": "Scooter",
      "plate": "AB123CD"
    },
    "trackingUrl": "https://track.delivery.com/DELIVERY_789"
  },
  "history": [
    {
      "status": "validated",
      "timestamp": "2024-01-15T10:30:00Z",
      "message": "Commande validée par l'hôpital"
    },
    {
      "status": "pharmacy_preparing",
      "timestamp": "2024-01-15T10:35:00Z",
      "message": "Préparation en cours à la pharmacie"
    }
  ],
  "currentLocation": "En route vers votre domicile",
  "estimatedTimeRemaining": 10
}
```

#### Obtenir l'historique des commandes
```http
GET /api/orders/history?page=1&limit=10
Authorization: Bearer {token}
```

#### Soumettre un feedback
```http
POST /api/orders/{orderId}/feedback
Authorization: Bearer {token}
Content-Type: application/json

{
  "rating": 5,
  "comment": "Livraison rapide et professionnelle",
  "timestamp": "2024-01-15T13:00:00Z"
}
```

### Notifications

#### Envoyer une notification patient
```http
POST /api/notifications/patient
Content-Type: application/json
Authorization: Bearer {token}

{
  "patientId": "PATIENT_123",
  "orderId": "ORDER_001",
  "type": "order_validated",
  "message": "Votre commande a été validée",
  "channels": ["email", "sms", "push"],
  "priority": "normal",
  "templateData": {
    "orderNumber": "ORDER_001",
    "estimatedDelivery": "15 janvier 2024 à 12h30"
  }
}
```

#### Demander une enquête de satisfaction
```http
POST /api/notifications/feedback-request
Content-Type: application/json
Authorization: Bearer {token}

{
  "patientId": "PATIENT_123",
  "orderId": "ORDER_001",
  "type": "satisfaction_survey",
  "surveyUrl": "https://survey.pharmacy-system.com/ORDER_001"
}
```

### Profil patient

#### Obtenir le profil
```http
GET /api/patients/profile
Authorization: Bearer {token}
```

#### Mettre à jour le profil
```http
PUT /api/patients/profile
Authorization: Bearer {token}
Content-Type: application/json

{
  "firstName": "Jean",
  "lastName": "Dupont",
  "phone": "+33123456789",
  "address": {
    "street": "123 Rue Example",
    "city": "Paris",
    "postalCode": "75001",
    "country": "France"
  },
  "notificationPreferences": {
    "email": true,
    "sms": true,
    "push": true
  }
}
```

### Dashboard et statistiques

#### Obtenir les statistiques du dashboard
```http
GET /api/dashboard/stats
Authorization: Bearer {token}
```

**Réponse**:
```json
{
  "totalOrders": 45,
  "activeOrders": 3,
  "completedOrders": 42,
  "averageDeliveryTime": "35 minutes",
  "recentOrders": [
    {
      "id": "ORDER_001",
      "status": "delivered",
      "createdAt": "2024-01-15T10:30:00Z",
      "medicationCount": 1
    }
  ],
  "notificationStats": {
    "sent": 156,
    "delivered": 152,
    "failed": 4
  }
}
```

## Monitoring et santé

### Vérification de l'état de l'API
```http
GET /health
```

**Réponse**:
```json
{
  "status": "healthy",
  "timestamp": "2024-01-15T14:00:00Z",
  "version": "1.0.0",
  "services": {
    "database": "connected",
    "redis": "connected",
    "n8n": "connected",
    "twilio": "available",
    "sendgrid": "available",
    "firebase": "available"
  },
  "uptime": "2 days, 3 hours, 15 minutes"
}
```

### État des webhooks
```http
GET /webhooks/status
```

**Réponse**:
```json
{
  "status": "active",
  "webhookEndpoints": {
    "sih": "/webhooks/sih/order-validated",
    "pharmacy": "/webhooks/pharmacy/order-ready",
    "deliveryStarted": "/webhooks/delivery/started",
    "deliveryCompleted": "/webhooks/delivery/completed",
    "deliveryFailed": "/webhooks/delivery/failed",
    "statusUpdate": "/webhooks/delivery/status-update"
  },
  "stats": {
    "totalWebhooksReceived": 1234,
    "successfulProcessing": 1220,
    "failedProcessing": 14,
    "last24Hours": 45
  },
  "timestamp": "2024-01-15T14:00:00Z"
}
```

## Codes d'erreur

| Code | Description | Action recommandée |
|------|-------------|-------------------|
| 400 | Requête invalide | Vérifier le format des données |
| 401 | Non autorisé | Vérifier le token d'authentification |
| 403 | Accès interdit | Vérifier les permissions |
| 404 | Ressource non trouvée | Vérifier l'URL et l'ID |
| 429 | Trop de requêtes | Attendre avant de réessayer |
| 500 | Erreur serveur | Contacter le support |

## Exemple de réponse d'erreur

```json
{
  "error": "Validation failed",
  "message": "Les données fournies ne sont pas valides",
  "details": [
    {
      "field": "patientId",
      "message": "Le champ patientId est requis"
    }
  ],
  "timestamp": "2024-01-15T14:00:00Z",
  "requestId": "req_123456789"
}
```

## Rate Limiting

- **Limite**: 100 requêtes par 15 minutes par IP
- **En-têtes de réponse**:
  - `X-RateLimit-Limit`: Limite maximale
  - `X-RateLimit-Remaining`: Requêtes restantes
  - `X-RateLimit-Reset`: Timestamp de reset

## Sécurité

### Validation des webhooks

Toutes les requêtes webhook doivent inclure une signature HMAC-SHA256 dans l'en-tête `X-Webhook-Signature`:

```javascript
const crypto = require('crypto');
const signature = crypto
  .createHmac('sha256', process.env.WEBHOOK_SECRET)
  .update(JSON.stringify(payload))
  .digest('hex');
  
// En-tête: X-Webhook-Signature: sha256=signature_calculée
```

### HTTPS obligatoire en production

Toutes les communications doivent utiliser HTTPS en environnement de production.

### Conformité RGPD

L'API respecte les exigences RGPD :
- Chiffrement des données sensibles
- Audit des accès aux données patient
- Droit à l'effacement (sur demande)
- Portabilité des données

---

Pour plus d'informations ou support technique : admin@pharmacy-system.com