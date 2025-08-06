const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const patientSchema = new mongoose.Schema({
  // Informations personnelles
  patientId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  firstName: {
    type: String,
    required: true,
    trim: true
  },
  lastName: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    validate: {
      validator: function(v) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
      },
      message: 'Email invalide'
    }
  },
  phone: {
    type: String,
    required: true,
    validate: {
      validator: function(v) {
        return /^(\+33|0)[1-9](\d{8})$/.test(v);
      },
      message: 'Numéro de téléphone français invalide'
    }
  },
  dateOfBirth: {
    type: Date,
    required: true
  },
  
  // Adresse de livraison
  address: {
    street: { type: String, required: true },
    city: { type: String, required: true },
    postalCode: { 
      type: String, 
      required: true,
      validate: {
        validator: function(v) {
          return /^\d{5}$/.test(v);
        },
        message: 'Code postal français invalide'
      }
    },
    country: { type: String, default: 'France' },
    coordinates: {
      latitude: Number,
      longitude: Number
    }
  },

  // Authentification
  password: {
    type: String,
    required: true,
    minlength: 8
  },

  // Préférences de notification
  notificationPreferences: {
    email: { type: Boolean, default: true },
    sms: { type: Boolean, default: true },
    push: { type: Boolean, default: true },
    language: { type: String, default: 'fr', enum: ['fr', 'en'] }
  },

  // Token pour notifications push
  fcmTokens: [{
    token: String,
    deviceId: String,
    platform: { type: String, enum: ['ios', 'android', 'web'] },
    createdAt: { type: Date, default: Date.now }
  }],

  // Informations médicales sensibles (chiffrées)
  medicalInfo: {
    allergies: [String],
    chronicDiseases: [String],
    emergencyContact: {
      name: String,
      phone: String,
      relationship: String
    }
  },

  // Statut du compte
  isActive: { type: Boolean, default: true },
  isVerified: { type: Boolean, default: false },
  verificationToken: String,
  
  // Conformité RGPD
  consentGiven: {
    dataProcessing: { type: Boolean, required: true },
    marketing: { type: Boolean, default: false },
    givenAt: { type: Date, required: true }
  },
  dataRetentionUntil: Date,

  // Métadonnées
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  lastLoginAt: Date
}, {
  timestamps: true,
  collection: 'patients'
});

// Index pour optimiser les recherches
patientSchema.index({ email: 1 });
patientSchema.index({ phone: 1 });
patientSchema.index({ 'address.postalCode': 1 });

// Middleware pour hasher le mot de passe
patientSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  
  try {
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Méthode pour comparer les mots de passe
patientSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

// Méthode pour obtenir les données publiques
patientSchema.methods.toPublicJSON = function() {
  const patient = this.toObject();
  delete patient.password;
  delete patient.verificationToken;
  delete patient.medicalInfo;
  return patient;
};

// Virtual pour l'âge
patientSchema.virtual('age').get(function() {
  if (!this.dateOfBirth) return null;
  const today = new Date();
  const birthDate = new Date(this.dateOfBirth);
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDifference = today.getMonth() - birthDate.getMonth();
  
  if (monthDifference < 0 || (monthDifference === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  
  return age;
});

module.exports = mongoose.model('Patient', patientSchema);