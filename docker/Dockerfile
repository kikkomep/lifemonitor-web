##############################################################
# "builder" stage: build webapp with npm and Angular-CLI
##############################################################
FROM node:22-alpine AS builder

# Set the working dir
WORKDIR /app

# Copy dependency index
COPY package*.json ./

# Install dependencies cleanly from lockfile
RUN --mount=type=cache,target=/root/.npm \
    npm ci --legacy-peer-deps

# Copy application sources
COPY . .

# Build front-end for production deployments using local Angular CLI from lockfile
RUN npx ng build --configuration production


##############################################################
# target stage: serve angular app through NGINX
##############################################################
FROM crs4/lifemonitor-web-base:1.31.9.1

# comment user directive as master process is run as user in OpenShift anyhow
# RUN sed -i.bak 's/^user/#user/' /etc/nginx/nginx.conf
# Copy the compiled angular app from the 'frontend-build' stage
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
# Copy NGINX site configuration
COPY --from=builder /app/dist/lifemonitor/browser /app

# Fix permissions
RUN mkdir -p /var/cache/nginx /var/log/nginx \
    && chmod -R g+rwx /var/cache/nginx /var/run/ /var/log/nginx

# Set the working dir
WORKDIR /app

# Expose service port
EXPOSE 4200
