const mongoose = require('mongoose');

const medicationSchema = new mongoose.Schema({
  name: { type: String, required: true },
  dosage: { type: String, required: true },
  quantity: { type: Number, required: true, min: 1 },
  unit: { type: String, required: true }, // comprimé, ml, gélule, etc.
  frequency: { type: String, required: true }, // 3 fois par jour, etc.
  duration: { type: String, required: true }, // 7 jours, 1 mois, etc.
  instructions: String,
  cip13: { type: String, required: true }, // Code CIP13 pour identifier le médicament
  isGeneric: { type: Boolean, default: false },
  urgency: { type: String, enum: ['normal', 'urgent', 'emergency'], default: 'normal' }
});

const orderSchema = new mongoose.Schema({
  // Identifiant unique de la commande
  orderId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },

  // Patient concerné
  patientId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Patient',
    required: true,
    index: true
  },

  // Hôpital prescripteur
  hospital: {
    id: { type: String, required: true },
    name: { type: String, required: true },
    department: String,
    doctorId: { type: String, required: true },
    doctorName: { type: String, required: true },
    contact: {
      phone: String,
      email: String
    }
  },

  // Prescription électronique
  prescription: {
    prescriptionId: { type: String, required: true, unique: true },
    issueDate: { type: Date, required: true },
    validUntil: { type: Date, required: true },
    medications: [medicationSchema],
    totalEstimatedCost: Number,
    insuranceInfo: {
      number: String,
      coverage: { type: Number, min: 0, max: 100 } // Pourcentage de remboursement
    }
  },

  // Statut de la commande
  status: {
    type: String,
    enum: [
      'pending_validation',     // En attente de validation par l'hôpital
      'validated',             // Validée par l'hôpital
      'sent_to_pharmacy',      // Envoyée à la pharmacie
      'pharmacy_received',     // Reçue par la pharmacie
      'in_preparation',        // En cours de préparation
      'ready_for_delivery',    // Prête pour la livraison
      'assigned_to_delivery',  // Assignée au livreur
      'in_transit',           // En cours de livraison
      'delivered',            // Livrée
      'partially_delivered',   // Partiellement livrée
      'delivery_failed',      // Échec de livraison
      'cancelled',            // Annulée
      'expired'               // Expirée
    ],
    default: 'pending_validation',
    index: true
  },

  // Historique des statuts avec timestamps
  statusHistory: [{
    status: String,
    timestamp: { type: Date, default: Date.now },
    updatedBy: String,
    notes: String,
    location: {
      latitude: Number,
      longitude: Number,
      address: String
    }
  }],

  // Pharmacie centrale
  pharmacy: {
    id: String,
    name: String,
    address: String,
    contact: {
      phone: String,
      email: String
    },
    assignedAt: Date,
    estimatedPreparationTime: Number // en minutes
  },

  // Société de livraison
  delivery: {
    companyId: String,
    companyName: String,
    driverId: String,
    driverName: String,
    driverPhone: String,
    vehicleInfo: {
      type: String, // vélo, moto, voiture, camionnette
      licensePlate: String
    },
    assignedAt: Date,
    estimatedDeliveryTime: Date,
    actualDeliveryTime: Date,
    deliveryInstructions: String,
    deliveryPhoto: String, // URL de la photo de livraison
    signature: String // Signature électronique du patient
  },

  // Adresse de livraison (peut différer de l'adresse du patient)
  deliveryAddress: {
    street: { type: String, required: true },
    city: { type: String, required: true },
    postalCode: { type: String, required: true },
    country: { type: String, default: 'France' },
    coordinates: {
      latitude: Number,
      longitude: Number
    },
    accessInstructions: String,
    contactPerson: {
      name: String,
      phone: String,
      relationship: String // patient, famille, proche, etc.
    }
  },

  // Coûts et facturation
  billing: {
    subtotal: { type: Number, required: true },
    deliveryFee: { type: Number, default: 0 },
    insurance: { type: Number, default: 0 },
    patientShare: { type: Number, required: true },
    total: { type: Number, required: true },
    paymentStatus: { 
      type: String, 
      enum: ['pending', 'paid', 'partially_paid', 'refunded'], 
      default: 'pending' 
    },
    paymentMethod: String,
    invoiceNumber: String
  },

  // Priorité de la commande
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent', 'emergency'],
    default: 'normal',
    index: true
  },

  // Notifications envoyées
  notifications: [{
    type: { type: String, enum: ['email', 'sms', 'push', 'webhook'] },
    recipient: String,
    message: String,
    sentAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['sent', 'delivered', 'failed', 'pending'] },
    n8nExecutionId: String, // ID d'exécution n8n pour le suivi
    retryCount: { type: Number, default: 0 }
  }],

  // Conformité et traçabilité
  audit: {
    createdBy: { type: String, required: true },
    lastModifiedBy: String,
    gdprConsent: { type: Boolean, required: true },
    dataRetentionUntil: Date,
    temperatureControlRequired: { type: Boolean, default: false },
    specialHandling: [String] // réfrigération, produits stupéfiants, etc.
  },

  // Métriques pour le suivi de performance
  metrics: {
    validationTime: Number, // Temps entre création et validation (minutes)
    preparationTime: Number, // Temps de préparation en pharmacie (minutes)
    deliveryTime: Number, // Temps de livraison (minutes)
    totalProcessingTime: Number, // Temps total du processus (minutes)
    customerSatisfaction: { type: Number, min: 1, max: 5 }, // Note de satisfaction
    feedback: String
  },

  // Métadonnées
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  version: { type: Number, default: 1 } // Pour la gestion des versions

}, {
  timestamps: true,
  collection: 'orders'
});

// Index composites pour optimiser les requêtes
orderSchema.index({ patientId: 1, status: 1 });
orderSchema.index({ 'hospital.id': 1, status: 1 });
orderSchema.index({ 'pharmacy.id': 1, status: 1 });
orderSchema.index({ 'delivery.companyId': 1, status: 1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ priority: 1, createdAt: -1 });
orderSchema.index({ 'deliveryAddress.postalCode': 1 });

// Middleware pour mettre à jour le timestamp et l'historique des statuts
orderSchema.pre('save', function(next) {
  if (this.isModified('status')) {
    this.statusHistory.push({
      status: this.status,
      timestamp: new Date(),
      updatedBy: this.audit.lastModifiedBy || 'system'
    });
  }
  next();
});

// Méthode pour calculer le temps de traitement
orderSchema.methods.calculateProcessingTimes = function() {
  const history = this.statusHistory;
  if (history.length < 2) return;

  // Temps de validation
  const validated = history.find(h => h.status === 'validated');
  const created = history.find(h => h.status === 'pending_validation');
  if (validated && created) {
    this.metrics.validationTime = Math.round((validated.timestamp - created.timestamp) / (1000 * 60));
  }

  // Temps de préparation
  const ready = history.find(h => h.status === 'ready_for_delivery');
  const inPrep = history.find(h => h.status === 'in_preparation');
  if (ready && inPrep) {
    this.metrics.preparationTime = Math.round((ready.timestamp - inPrep.timestamp) / (1000 * 60));
  }

  // Temps de livraison
  const delivered = history.find(h => h.status === 'delivered');
  const inTransit = history.find(h => h.status === 'in_transit');
  if (delivered && inTransit) {
    this.metrics.deliveryTime = Math.round((delivered.timestamp - inTransit.timestamp) / (1000 * 60));
  }

  // Temps total
  if (delivered && created) {
    this.metrics.totalProcessingTime = Math.round((delivered.timestamp - created.timestamp) / (1000 * 60));
  }
};

// Méthode pour obtenir le statut lisible
orderSchema.methods.getReadableStatus = function(language = 'fr') {
  const statusMap = {
    fr: {
      'pending_validation': 'En attente de validation',
      'validated': 'Validée',
      'sent_to_pharmacy': 'Envoyée à la pharmacie',
      'pharmacy_received': 'Reçue par la pharmacie',
      'in_preparation': 'En cours de préparation',
      'ready_for_delivery': 'Prête pour la livraison',
      'assigned_to_delivery': 'Assignée au livreur',
      'in_transit': 'En cours de livraison',
      'delivered': 'Livrée',
      'partially_delivered': 'Partiellement livrée',
      'delivery_failed': 'Échec de livraison',
      'cancelled': 'Annulée',
      'expired': 'Expirée'
    },
    en: {
      'pending_validation': 'Pending validation',
      'validated': 'Validated',
      'sent_to_pharmacy': 'Sent to pharmacy',
      'pharmacy_received': 'Received by pharmacy',
      'in_preparation': 'In preparation',
      'ready_for_delivery': 'Ready for delivery',
      'assigned_to_delivery': 'Assigned to delivery',
      'in_transit': 'In transit',
      'delivered': 'Delivered',
      'partially_delivered': 'Partially delivered',
      'delivery_failed': 'Delivery failed',
      'cancelled': 'Cancelled',
      'expired': 'Expired'
    }
  };

  return statusMap[language]?.[this.status] || this.status;
};

module.exports = mongoose.model('Order', orderSchema);