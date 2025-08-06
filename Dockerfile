FROM node:18-alpine

WORKDIR /app

# Copie des fichiers de dépendances
COPY package*.json ./

# Installation des dépendances
RUN npm ci --only=production && npm cache clean --force

# Copie du code source
COPY src/ ./src/
COPY .env.example ./.env

# Création du répertoire de logs
RUN mkdir -p logs

# Utilisateur non-root pour la sécurité
RUN addgroup -g 1001 -S nodejs && \
    adduser -S pharmaapp -u 1001

USER pharmaapp

EXPOSE 3000

CMD ["npm", "start"]