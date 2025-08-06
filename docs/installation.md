# Guide d'Installation - Système de Notifications Pharmaceutiques

## Prérequis

### Systèmes requis
- **Docker** et **Docker Compose** (version 3.8+)
- **Node.js** (version 18+) pour le développement local
- **npm** ou **yarn** pour la gestion des packages

### Services externes requis
- **Compte Twilio** pour les SMS
- **Compte SendGrid** pour les emails
- **Projet Firebase** pour les notifications push
- **Base de données PostgreSQL** (fournie via Docker)
- **Instance Redis** (fournie via Docker)

## Installation

### 1. Clonage du projet

```bash
git clone <repository-url>
cd pharmacy-notification-system
```

### 2. Configuration de l'environnement

```bash
# Copier le fichier d'exemple
cp .env.example .env

# Éditer le fichier .env avec vos propres paramètres
nano .env
```

### 3. Configuration des services externes

#### Twilio (SMS)
1. Créez un compte sur [Twilio](https://www.twilio.com)
2. Obtenez votre `Account SID`, `Auth Token` et numéro de téléphone
3. Ajoutez ces informations dans `.env`:
```env
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=your_auth_token
TWILIO_PHONE_NUMBER=+1234567890
```

#### SendGrid (Email)
1. Créez un compte sur [SendGrid](https://sendgrid.com)
2. Générez une clé API avec les permissions d'envoi
3. Ajoutez dans `.env`:
```env
SENDGRID_API_KEY=SG.xxxxxxxxxxxxxxxxxxxxx
SENDGRID_FROM_EMAIL=notifications@votre-domaine.com
SENDGRID_FROM_NAME=Système Pharmaceutique
```

#### Firebase (Notifications Push)
1. Créez un projet sur [Firebase Console](https://console.firebase.google.com)
2. Activez Firebase Cloud Messaging (FCM)
3. Générez une clé privée pour le compte de service
4. Ajoutez les informations dans `.env`:
```env
FIREBASE_PROJECT_ID=votre-projet-id
FIREBASE_PRIVATE_KEY_ID=your_key_id
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxx@votre-projet.iam.gserviceaccount.com
```

### 4. Démarrage avec Docker

```bash
# Construction et démarrage de tous les services
docker-compose up -d

# Vérifier que tous les conteneurs sont démarrés
docker-compose ps
```

### 5. Configuration de la base de données

```bash
# Exécuter les migrations
npm run migrate

# Générer les clients Prisma
npm run generate
```

### 6. Importation des workflows n8n

```bash
# Importer les workflows prédéfinis
npm run import-workflows
```

## Vérification de l'installation

### 1. Vérification des services

```bash
# API Backend
curl http://localhost:3000/health

# Interface patient
curl http://localhost:3001

# n8n
curl http://localhost:5678/healthz
```

### 2. Test des notifications

```bash
# Test webhook SIH
curl -X POST http://localhost:3000/webhooks/sih/order-validated \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Signature: sha256=signature" \
  -d '{
    "orderId": "TEST-001",
    "patientId": "patient-123",
    "prescriptionId": "rx-456",
    "medications": [
      {
        "name": "Paracétamol",
        "quantity": 20,
        "unit": "comprimés"
      }
    ]
  }'
```

## Configuration avancée

### Sécurité

#### SSL/TLS (Production)
1. Placez vos certificats dans `docker/nginx/ssl/`
2. Modifiez `docker/nginx/nginx.conf` pour activer HTTPS
3. Redémarrez le proxy Nginx

#### Secrets et clés
```bash
# Générer une clé JWT sécurisée
openssl rand -base64 64

# Générer un secret webhook
openssl rand -hex 32
```

### Monitoring

#### Logs
```bash
# Consulter les logs en temps réel
docker-compose logs -f api
docker-compose logs -f n8n

# Logs persistants
tail -f logs/app.log
```

#### Métriques
- Dashboard n8n: http://localhost:5678
- API Health: http://localhost:3000/health
- Database: Connection via port 5432

### Sauvegarde

#### Base de données
```bash
# Sauvegarde
docker exec pharmacy_postgres pg_dump -U pharmacy_user pharmacy_notifications > backup.sql

# Restauration
docker exec -i pharmacy_postgres psql -U pharmacy_user pharmacy_notifications < backup.sql
```

#### Workflows n8n
```bash
# Export des workflows
docker exec pharmacy_n8n n8n export:workflow --all --output=/tmp/workflows.json
docker cp pharmacy_n8n:/tmp/workflows.json ./backup/workflows.json
```

## Développement local

### Installation sans Docker

```bash
# Installation des dépendances
npm install
cd patient-interface && npm install && cd ..

# Démarrage de PostgreSQL et Redis localement
# (ou utiliser Docker pour ces services uniquement)
docker-compose up postgres redis -d

# Démarrage de l'API
npm run dev

# Démarrage de l'interface patient
npm run dev:client
```

### Variables d'environnement pour le développement

```env
NODE_ENV=development
DATABASE_URL=postgresql://pharmacy_user:pharmacy_password@localhost:5432/pharmacy_notifications
REDIS_URL=redis://:redis_password@localhost:6379
REACT_APP_API_URL=http://localhost:3000/api
```

## Déploiement en production

### 1. Configuration production

```bash
# Copier l'environnement de production
cp .env.production .env

# Construire les images pour la production
docker-compose -f docker-compose.prod.yml build
```

### 2. Variables d'environnement production

```env
NODE_ENV=production
DATABASE_URL=postgresql://user:password@production-db:5432/pharmacy_notifications
REDIS_URL=redis://production-redis:6379
REACT_APP_API_URL=https://api.votre-domaine.com/api
```

### 3. Déploiement

```bash
# Démarrage en production
docker-compose -f docker-compose.prod.yml up -d

# Vérification
docker-compose -f docker-compose.prod.yml ps
```

## Dépannage

### Problèmes courants

#### n8n ne démarre pas
```bash
# Vérifier les logs
docker logs pharmacy_n8n

# Recréer le conteneur
docker-compose down
docker-compose up n8n -d
```

#### Notifications non envoyées
1. Vérifier les credentials dans `.env`
2. Consulter les logs du service de notification
3. Tester les endpoints de webhook

#### Base de données inaccessible
```bash
# Vérifier l'état de PostgreSQL
docker exec pharmacy_postgres pg_isready

# Recréer la base de données
docker-compose down postgres
docker volume rm pharmacy-notification-system_postgres_data
docker-compose up postgres -d
```

### Support et maintenance

#### Mise à jour
```bash
# Sauvegarder avant mise à jour
./scripts/backup.sh

# Mettre à jour le code
git pull origin main

# Reconstruire et redémarrer
docker-compose down
docker-compose up --build -d
```

#### Logs de debug
```bash
# Activer le mode debug
export LOG_LEVEL=debug

# Consulter les logs détaillés
docker-compose logs -f api | grep DEBUG
```

## Contact et assistance

Pour toute question ou problème :
- Documentation : [Wiki du projet]
- Issues : [GitHub Issues]
- Email : admin@pharmacy-system.com

---

**Note**: Ce guide suppose une installation sur un système Linux. Pour Windows ou macOS, adaptez les commandes selon votre environnement.