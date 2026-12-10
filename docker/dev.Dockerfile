##############################################################
# "builder" stage: build webapp with npm and Angular-CLI
##############################################################
FROM node:22-alpine AS builder

RUN --mount=type=cache,target=/var/cache/apk \
    apk add --no-cache bash

# Set the working dir
WORKDIR /app

# Copy dependency index
COPY package*.json ./

# Install dependencies cleanly from lockfile
RUN --mount=type=cache,target=/root/.npm \
    npm ci --legacy-peer-deps

# Copy application sources
COPY . .

# Expose service port
EXPOSE 4200
