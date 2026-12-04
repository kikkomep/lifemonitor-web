[![main workflow](https://github.com/crs4/lifemonitor-web/actions/workflows/docker.yaml/badge.svg)](https://github.com/crs4/lifemonitor-web/actions/workflows/docker.yaml)


<div align="center" style="text-align: center; margin-top: 50px;">
<img src="/src/assets/img/logo/lm/LifeMonitorLogo.png" alt="Life-Monitor logo"
     width="300px" style="margin-top: 50px;" align="center" />
</div>

<br/>
<br/>

LifeMonitor is a testing and monitoring service for computational
workflows. Head over to the [LifeMonitor back-end repository](https://github.com/crs4/life_monitor) and the [LifeMonitor web
site](https://crs4.github.io/life_monitor) for more information.


## Development server

Run `npm run start:dev` for a dev server. Navigate to `http://localhost:4200/`. The app will automatically reload if you change any of the source files.

## Build

Run `npm build --configuration production` to build the project. The build artifacts will be stored in the `dist/` directory.

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI README](https://github.com/angular/angular-cli/blob/master/README.md).

## Docker Compose Deployment

A `Makefile` is provided to manage both production (OpenResty) and development (`ng serve`) containerised deployments. Run `make help` to list all available targets.

### Production Mode

1. Ensure the `life_monitor` Docker network and backend services are running (see the [LifeMonitor back-end repository](https://github.com/crs4/life_monitor)), or generate self-signed TLS certificates in the shared `lifemonitor_certs` volume:
   ```bash
   make certs
   ```
2. Build and start the frontend container:
   ```bash
   make build
   make start
   ```
3. Access the application at `https://localhost:4200` (API requests under `/api` and Socket.IO traffic under `/socket.io` are proxied to the backend container, enabling session-cookie authentication on the same origin).

### Development Mode

Start the live-reloading Angular dev server (`ng serve` over HTTPS on `:4200`) with:

```bash
make start-dev
```

Use `make logs` / `make logs-dev` to follow logs and `make stop` / `make clean` to tear down services.

## Kubernetes (Helm) Deployment

The Helm chart under `k8s/lifemonitor-web` (v0.15.0) defaults to a simplified Ingress-based setup that pairs with the `lifemonitor` backend chart in the same namespace (`lifemonitor`):

* **Ingress host**: `app.lm.<node-ip>.nip.io` (auto-detected from the Kubernetes node IP via `k8s/Makefile`).
* **Same-origin API & static proxying**: The frontend OpenResty proxy routes `/api`, `/socket.io`, `/oauth2`, `/static`, and `/openapi.json` directly to the backend cluster services (`lm-api-backend`, `lm-api-nginx`, `lm-api-wss`), using Kubernetes CoreDNS (`kube-dns.kube-system.svc.cluster.local`) for runtime upstream resolution.

Manage the deployment from `k8s/` with `make`:

```bash
cd k8s
make import-images   # optional: import local crs4/lifemonitor-web image into k3s
make deploy          # install or upgrade release lm-web in namespace lifemonitor
make test            # verify /, /assets/config.json, and /api/health via Ingress
make status          # inspect pods, services, and ingress
```

Run `make help` inside `k8s/` to see all available overrides (`NAMESPACE`, `RELEASE`, `BACKEND_RELEASE`, `IMAGE_TAG`, `INGRESS_CLASS`, `API_URL`).


<br><br><br>
<div align="center" style="text-align: center;">
  <div><b style="font-size: larger">Acknowledgements</b></div>
  <div>
    Life Monitor is being developed as part of the <a href="https://www.eosc-life.eu/">EOSC-Life project</a>.
  </div>
  <img alt="EOSC-Life, CRS4, BBMRI-ERIC Logos"
       src="https://github.com/crs4/life_monitor/raw/master/docs/footer-logo.svg"
	   width="350" align="center"/>

</div>
