SHELL := /bin/bash

bold   := $(shell tput bold 2>/dev/null || true)
reset  := $(shell tput sgr0 2>/dev/null || true)
green  := $(shell tput setaf 2 2>/dev/null || true)
yellow := $(shell tput setaf 3 2>/dev/null || true)
done   := $(shell echo "$(green)DONE$(reset)")

docker_compose := docker compose
prod_compose   := $(docker_compose) -f docker-compose.yaml
dev_compose    := $(docker_compose) -f docker-compose.dev.yaml

.DEFAULT_GOAL := help

all: images

certs: ## Ensure self-signed TLS certificates exist in the shared lifemonitor_certs volume
	@printf "\n$(bold)Ensuring TLS certificates in lifemonitor_certs...$(reset)\n"
	@$(prod_compose) run --rm --build certs-init
	@printf "$(done)\n"

images: build ## Alias for build

build: ## Build production Docker images
	@printf "\n$(bold)Building production Docker images...$(reset)\n"
	@$(prod_compose) build
	@printf "$(done)\n"

build-dev: ## Build development Docker images
	@printf "\n$(bold)Building development Docker images...$(reset)\n"
	@$(dev_compose) build
	@printf "$(done)\n"

start: ## Start LifeMonitor Web in Production mode (OpenResty on :4200)
	@printf "\n$(bold)Starting production services...$(reset)\n"
	@$(prod_compose) up -d
	@printf "$(done)\n"

start-dev: ## Start LifeMonitor Web in Development mode (ng serve HTTPS with autoreload on :4200)
	@printf "\n$(bold)Starting development services...$(reset)\n"
	@$(dev_compose) up -d
	@printf "$(done)\n"

stop: ## Stop Production services
	@printf "\n$(bold)Stopping production services...$(reset)\n"
	@$(prod_compose) down
	@printf "$(done)\n"

stop-dev: ## Stop Development services
	@printf "\n$(bold)Stopping development services...$(reset)\n"
	@$(dev_compose) down
	@printf "$(done)\n"

restart: stop start ## Restart Production services

restart-dev: stop-dev start-dev ## Restart Development services

logs: ## Follow Production logs
	@$(prod_compose) logs -f

logs-dev: ## Follow Development logs
	@$(dev_compose) logs -f

ps: ## Show status of Production and Development containers
	@$(prod_compose) ps -a

config: ## Validate and print resolved Production Compose configuration
	@$(prod_compose) config

config-dev: ## Validate and print resolved Development Compose configuration
	@$(dev_compose) config

clean: ## Tear down containers, networks, volumes, and generated dev config
	@printf "\n$(bold)Cleaning up LifeMonitor Web environment...$(reset)\n"
	@$(prod_compose) down -v --remove-orphans || true
	@$(dev_compose) down -v --remove-orphans || true
	@rm -f src/assets/config.json
	@printf "$(done)\n"

help: ## Show help
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z_-]+:.*?## / {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

.PHONY: all certs images build build-dev start start-dev stop stop-dev \
	restart restart-dev logs logs-dev ps config config-dev clean help
