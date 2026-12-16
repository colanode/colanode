# Colanode (ColanodeVM)

Self-hosted fork of [colanode/colanode](https://github.com/colanode/colanode) with prebuilt Docker images, NodeJS 26 security updates, and optional OIDC SSO.

---

## Quick Start (Docker)

```bash
mkdir -p colanode && cd colanode

curl -fsSLO https://raw.githubusercontent.com/Lexaul/ColanodeVM/main/hosting/docker/docker-compose.yaml
curl -fsSL  https://raw.githubusercontent.com/Lexaul/ColanodeVM/main/hosting/docker/config.example.json -o config.json
curl -fsSL  https://raw.githubusercontent.com/Lexaul/ColanodeVM/main/hosting/docker/.env.example -o .env

chmod 600 .env
docker compose up -d
```

- **Web App:** `http://localhost:4000`
- **API Server:** `http://localhost:3000`

---

## Configuration Reference

### 1. `.env` Parameters

| Parameter | Default | Required | Description |
| :--- | :--- | :---: | :--- |
| `POSTGRES_USER` | `colanode_user` | Yes | PostgreSQL database username. |
| `POSTGRES_PASSWORD` | `postgrespass123` | Yes | PostgreSQL database password. Change in production. |
| `POSTGRES_DB` | `colanode_db` | Yes | PostgreSQL database name. |
| `VALKEY_PASSWORD` | `your_valkey_password` | Yes | Valkey authentication password. Change in production. |

### 2. `config.json` Parameters

| Key | Type | Default / Example | Description |
| :--- | :--- | :--- | :--- |
| `server.url` | `string` | `http://localhost:3000` | Public API server URL. |
| `web.domain` | `string` | `localhost:4000` | Public Web UI domain or host with port. |
| `web.protocol` | `string` | `http` | Public Web UI protocol, `http` or `https`. |
| `cors.origin` | `string \| string[]` | `["http://localhost:4000"]` | Allowed Web UI origins for CORS requests. |
| `cors.maxAge` | `number` | `7200` | CORS preflight cache duration in seconds. |
| `storage.provider.type` | `string` | `"file"` | File storage backend type. |
| `storage.provider.directory` | `string` | `"/var/lib/colanode/storage"` | Container path for local file storage. |

---

## Optional Features

Additional options including **OIDC SSO**, **Google OAuth**, **S3/MinIO storage**, custom host ports, and version overrides are supported via [`hosting/docker/.env.example`](hosting/docker/.env.example) and [`hosting/docker/config.example.json`](hosting/docker/config.example.json).

## Frequently asked

### Blank page on Colanode Web
The Web UI must be accessed over HTTPS, or via http://localhost:4000 / http://127.0.0.1:4000

- **Production / LAN:** Serve the Web UI over **HTTPS** behind a reverse proxy.


### Cannot add server (CORS error)
Error pops up: There was an error initializing the server. Please make sure the URL is correct and the server is running.

Ensure cors.origin in config.json matches the exact URL in your browser address bar (localhost and 127.0.0.1 are treated as different origins), then run docker compose restart server.

## Reference

- Colanode GitHub: https://github.com/colanode/colanode
- Colanode Self-Hosting Overview: https://colanode.com/docs/self-hosting/overview/
- Colanode Official: https://colanode.com/

## License

Released under the [Apache 2.0 License](LICENSE), based on [colanode/colanode](https://github.com/colanode/colanode).

