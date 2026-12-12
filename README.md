# CloudSync · LAMP

CloudSync is the Linux web migration of the original Objective-C iPad event-log application. The original Xcode project remains in `CloudSync/` for reference.

The original Core Data Event entity stored a timestamp. This version supports creating timestamped events, listing them newest first, viewing event details, and deleting events. MariaDB persists records across container restarts. All timestamps use UTC. The original project does not implement remote synchronization; this migration does not claim to add it.

## Quick start on Linux

Prerequisites: Docker Engine, Docker Compose v2, and OpenSSL.

```sh
./setup-lamp.sh
```

Open http://localhost:8004. The setup script creates a private ignored `.env` with random database passwords and starts PHP 8.4 / Apache and MariaDB 11.4. The database is not exposed on a host port. Set `APP_PORT` in `.env` to change the HTTP port.

```sh
docker compose ps
docker compose logs -f web
python3 lamp/tests/smoke.py
docker compose down
```

Use `APP_URL` for a non-default smoke-test URL. Stopping the application preserves the database volume. Do not remove the volume unless you intend to erase all records.

## Development

- `lamp/public/`: responsive web UI and request handling
- `lamp/src/`: PDO connection and event persistence
- `lamp/db/schema.sql`: initial database schema
- `lamp/tests/smoke.py`: end-to-end HTTP smoke test
- `compose.yaml`: reproducible Linux stack

After PHP/CSS edits, run `docker compose up -d --build --wait`.

This is a single shared development workspace, without user accounts. Keep it on a trusted local network or behind an authentication gateway; add authentication and HTTPS before exposing it publicly. Do not commit the generated `.env`.

## Apple Business 设备管理平台

[设备工作区与接入说明](device-console/README.md)包含管理员控制台、员工工作台和受管 App 分配流程。使用 Node.js 24，在 `device-console/` 下运行 `npm test` 验证，运行 `npm start` 启动本地演示。
