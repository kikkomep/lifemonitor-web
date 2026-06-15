##############################################################
# "builder" stage: build webapp with npm and Angular-CLI
##############################################################
FROM node:22-alpine AS builder

RUN echo $(npm --version && node --version)

RUN apk update && apk add bash

# Set the working dir
WORKDIR /app

# Copy dependency index
COPY package*.json ./

# Install dependencies
RUN npm update -g npm && npm install -g @angular/cli@20.3.13 && npm ci --force --legacy-peer-deps

# Copy sources from a clone of the repository @ https://github.com/crs4/LifeMonitorWeb
COPY  . .

# Build front-end for production deployments
RUN ng build --configuration production

# Expose service port
EXPOSE 4200
