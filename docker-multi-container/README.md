# Docker multi-container app

This project extends the Express app from `docker-basics` and `docker-compose` with PostgreSQL persistence, Redis response caching, and RabbitMQ user-created events. A worker consumes and logs those events.

## Run

```sh
docker compose up --build
```

The API is at `http://localhost:5000`; RabbitMQ Management is at `http://localhost:15672` (default login `app` / `app`). PostgreSQL, Redis, and RabbitMQ data persist in named volumes. Set `PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, or `RABBITMQ_UI_PORT` in the environment to customize the defaults.

## API

- `GET /` — basic status
- `GET /health` — checks PostgreSQL and Redis connectivity
- `GET /api/users` — lists persisted users; `X-Cache` reports `HIT` or `MISS`
- `POST /api/users` — create a user with JSON body `{"name":"John"}`; invalidates the user cache and publishes a `user.created` event

For example:

```sh
curl -X POST http://localhost:5000/api/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"John"}'
curl http://localhost:5000/api/users
```
