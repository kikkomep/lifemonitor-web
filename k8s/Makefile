SHELL := /bin/bash

NAMESPACE       ?= lifemonitor
RELEASE         ?= lm-web
BACKEND_RELEASE ?= lm-api
CHART_DIR       := ./lifemonitor-web
IMAGE_REPO      ?= crs4/lifemonitor-web
IMAGE_TAG       ?= 0.20.2
PULL_POLICY     ?= IfNotPresent
API_URL         ?= /api
CLIENT_ID       ?=
INGRESS_CLASS   ?= traefik
TIMEOUT         ?= 120s
KUBECONFIG      ?= /etc/rancher/k3s/k3s.yaml

export KUBECONFIG

K8S_NODE_IP     ?= $(shell kubectl get nodes -o jsonpath='{.items[0].status.addresses[?(@.type=="InternalIP")].address}' 2>/dev/null)
APP_HOST        ?= $(if $(K8S_NODE_IP),app.lm.$(K8S_NODE_IP).nip.io,localhost)

bold  := $(shell tput bold 2>/dev/null || true)
reset := $(shell tput sgr0 2>/dev/null || true)
green := $(shell tput setaf 2 2>/dev/null || true)
done  := $(shell echo "$(green)DONE$(reset)")

.DEFAULT_GOAL := help

import-images: ## Import local frontend Docker image into k3s containerd
	@printf "\n$(bold)Importing $(IMAGE_REPO):$(IMAGE_TAG) into k3s...$(reset)\n"
	@docker save $(IMAGE_REPO):$(IMAGE_TAG) | sudo k3s ctr images import -
	@printf "$(done)\n"

lint: ## Lint the frontend Helm chart
	@printf "\n$(bold)Linting frontend Helm chart...$(reset)\n"
	@helm lint $(CHART_DIR)
	@printf "$(done)\n"

template: ## Render Helm templates locally
	@helm template $(RELEASE) $(CHART_DIR) \
		--namespace $(NAMESPACE) \
		--set image.repository=$(IMAGE_REPO) \
		--set image.tag=$(IMAGE_TAG) \
		--set image.pullPolicy=$(PULL_POLICY) \
		--set service.type=ClusterIP \
		--set externalServerName=$(APP_HOST) \
		--set ingress.enabled=true \
		--set ingress.className=$(INGRESS_CLASS) \
		--set ingress.hosts[0].host=$(APP_HOST) \
		--set ingress.hosts[0].paths[0]=/ \
		--set ingress.tls[0].hosts[0]=$(APP_HOST) \
		--set backend.apiUrl=$(API_URL) \
		--set backend.clientId=$(CLIENT_ID) \
		--set backend.serviceHost=$(BACKEND_RELEASE)-backend \
		--set backend.nginxHost=$(BACKEND_RELEASE)-nginx \
		--set backend.wssHost=$(BACKEND_RELEASE)-wss

deploy: ## Deploy or upgrade LifeMonitor Web on k8s (Ingress: app.lm.<node-ip>.nip.io)
	@printf "\n$(bold)Deploying $(RELEASE) to namespace $(NAMESPACE) (host: $(APP_HOST))...$(reset)\n"
	@helm upgrade --install $(RELEASE) $(CHART_DIR) \
		--namespace $(NAMESPACE) --create-namespace \
		--set image.repository=$(IMAGE_REPO) \
		--set image.tag=$(IMAGE_TAG) \
		--set image.pullPolicy=$(PULL_POLICY) \
		--set service.type=ClusterIP \
		--set externalServerName=$(APP_HOST) \
		--set ingress.enabled=true \
		--set ingress.className=$(INGRESS_CLASS) \
		--set ingress.hosts[0].host=$(APP_HOST) \
		--set ingress.hosts[0].paths[0]=/ \
		--set ingress.tls[0].hosts[0]=$(APP_HOST) \
		--set backend.apiUrl=$(API_URL) \
		--set backend.clientId=$(CLIENT_ID) \
		--set backend.serviceHost=$(BACKEND_RELEASE)-backend \
		--set backend.nginxHost=$(BACKEND_RELEASE)-nginx \
		--set backend.wssHost=$(BACKEND_RELEASE)-wss \
		--wait --timeout $(TIMEOUT)
	@printf "$(done)\n"
	@echo "Frontend Ingress URL: https://$(APP_HOST)/ (or http://$(APP_HOST)/)"

undeploy: ## Uninstall the frontend Helm release
	@printf "\n$(bold)Uninstalling $(RELEASE) from namespace $(NAMESPACE)...$(reset)\n"
	@helm uninstall $(RELEASE) --namespace $(NAMESPACE) || true
	@printf "$(done)\n"

status: ## Show pods, services, and ingresses in $(NAMESPACE)
	@kubectl -n $(NAMESPACE) get pods,svc,ingress

logs: ## Follow frontend pod logs
	@kubectl -n $(NAMESPACE) logs -l app.kubernetes.io/instance=$(RELEASE) -f

test: ## Verify frontend HTTP/HTTPS, config.json, and /api/health via Ingress
	@printf "\n$(bold)Testing Ingress host $(APP_HOST)...$(reset)\n"
	@curl --noproxy '*' -fI "http://$(APP_HOST)/"
	@echo "--- config.json ---"
	@curl --noproxy '*' -fs "http://$(APP_HOST)/assets/config.json"; echo ""
	@echo "--- /api/health (HTTP) ---"
	@curl --noproxy '*' -fs "http://$(APP_HOST)/api/health"; echo ""
	@echo "--- /api/health (HTTPS) ---"
	@curl --noproxy '*' -fks "https://$(APP_HOST)/api/health"; echo ""
	@printf "$(done)\n"

clean: undeploy ## Uninstall release (leaves shared namespace intact)
	@printf "$(done)\n"

help: ## Show help
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z_-]+:.*?## / {printf "\033[36m%-18s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

.PHONY: import-images lint template deploy undeploy status logs test clean help
