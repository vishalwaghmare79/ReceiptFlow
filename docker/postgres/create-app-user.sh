#!/bin/sh
# Runs once, when the database is first created. Migrations give this user access to each table.
set -e
psql -v ON_ERROR_STOP=1 -v password="$APP_DB_PASSWORD" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE receiptflow_app LOGIN PASSWORD :'password';
SQL
