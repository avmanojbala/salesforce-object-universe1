-- Salesforce Object Universe: local metadata schema.
-- Portable on purpose: TEXT/INTEGER only, JSON stored as TEXT, no SQLite-only features,
-- so the same DDL can move to PostgreSQL (swap TEXT JSON columns for JSONB if desired).
-- Every metadata row carries provenance columns:
--   source        officially_documented | derived_from_relationships | curated_classification | not_documented | not_applicable
--   doc_url       official documentation URL (nullable)
--   last_verified ISO date the entry was last checked against the documentation (NULL = never)
--   api_version   API version the entry applies to (NULL = not documented)
--   availability  available | not_documented | not_applicable
--   verification  unverified | verified | not_applicable

CREATE TABLE catalog_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE api_versions (
  version    TEXT PRIMARY KEY,
  label      TEXT NOT NULL,
  status     TEXT NOT NULL,
  notes      TEXT,
  sort_order INTEGER NOT NULL
);

CREATE TABLE clouds (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  color       TEXT NOT NULL,
  description TEXT
);

CREATE TABLE objects (
  api_name      TEXT PRIMARY KEY,
  label         TEXT,
  plural_label  TEXT,
  description   TEXT,
  is_custom     INTEGER NOT NULL DEFAULT 0,
  cloud_id      TEXT REFERENCES clouds(id),
  cloud_source  TEXT,
  cloud_note    TEXT,
  notes         TEXT,
  source        TEXT NOT NULL,
  doc_url       TEXT,
  last_verified TEXT,
  api_version   TEXT,
  availability  TEXT NOT NULL,
  verification  TEXT NOT NULL
);

CREATE TABLE fields (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  object_api_name         TEXT NOT NULL REFERENCES objects(api_name),
  api_name                TEXT NOT NULL,
  label                   TEXT,
  data_type               TEXT,
  description             TEXT,
  properties_json         TEXT,
  reference_to_json       TEXT,
  relationship_name       TEXT,
  child_relationship_name TEXT,
  polymorphic             INTEGER NOT NULL DEFAULT 0,
  introduced_in           TEXT,   -- API version, only when the documentation states it
  possible_values_json    TEXT,
  sort_order              INTEGER NOT NULL,
  source                  TEXT NOT NULL,
  doc_url                 TEXT,
  last_verified           TEXT,
  api_version             TEXT,
  availability            TEXT NOT NULL,
  verification            TEXT NOT NULL,
  UNIQUE (object_api_name, api_name)
);

-- One row per (reference field -> target object). The parent-to-child view is
-- derived at query time by reading these rows in reverse.
CREATE TABLE relationships (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  from_object             TEXT NOT NULL REFERENCES objects(api_name),
  from_field              TEXT NOT NULL,
  to_object               TEXT NOT NULL,
  to_in_catalog           INTEGER NOT NULL,
  relationship_name       TEXT,
  child_relationship_name TEXT,
  polymorphic             INTEGER NOT NULL DEFAULT 0,
  source                  TEXT NOT NULL,
  doc_url                 TEXT,
  last_verified           TEXT,
  api_version             TEXT,
  availability            TEXT NOT NULL,
  verification            TEXT NOT NULL,
  UNIQUE (from_object, from_field, to_object)
);

CREATE TABLE api_properties (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  object_api_name TEXT NOT NULL REFERENCES objects(api_name),
  name            TEXT NOT NULL,
  value_json      TEXT,
  source          TEXT NOT NULL,
  doc_url         TEXT,
  last_verified   TEXT,
  api_version     TEXT,
  availability    TEXT NOT NULL,
  verification    TEXT NOT NULL,
  UNIQUE (object_api_name, name)
);

CREATE TABLE doc_references (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type   TEXT NOT NULL,   -- catalog | object | field
  entity_key    TEXT NOT NULL,   -- '' | Object | Object.Field
  title         TEXT NOT NULL,
  url           TEXT NOT NULL,
  kind          TEXT,
  api_version   TEXT,
  last_verified TEXT,
  UNIQUE (entity_type, entity_key, url)
);

-- Per-version availability is derived at query time from fields.introduced_in (documented values only);
-- fields with no documented introduction version are reported as 'not documented', never assumed.

CREATE INDEX idx_fields_object ON fields(object_api_name);
CREATE INDEX idx_rel_from ON relationships(from_object);
CREATE INDEX idx_rel_to ON relationships(to_object);
