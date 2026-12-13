#!/bin/sh
# Creates a scratch database for the test suite alongside the main one.
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -c "CREATE DATABASE payments_test OWNER $POSTGRES_USER"
