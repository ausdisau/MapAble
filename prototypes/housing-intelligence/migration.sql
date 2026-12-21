-- Schema only. Run once in an EMPTY isolated database. No personal or case-derived seed records.
BEGIN;
CREATE SCHEMA housing_poc;

CREATE TABLE housing_poc.property (id text PRIMARY KEY, record jsonb NOT NULL CHECK(record->>'id'=id), synthetic boolean NOT NULL DEFAULT true CHECK(synthetic));

CREATE TABLE housing_poc.profile (id text PRIMARY KEY, constraints jsonb NOT NULL, synthetic boolean NOT NULL DEFAULT true CHECK(synthetic));

CREATE TABLE housing_poc.source_reference (id text PRIMARY KEY, url text NOT NULL, provider text NOT NULL, purpose text NOT NULL, retrieved_on date NOT NULL, status text NOT NULL);

CREATE TABLE housing_poc.assessment (property_id text REFERENCES housing_poc.property(id), profile_id text REFERENCES housing_poc.profile(id), result jsonb NOT NULL, PRIMARY KEY(property_id,profile_id), CHECK(result->>'synthetic'='true'));

CREATE TABLE housing_poc.usage_event (request_id text PRIMARY KEY, operation text NOT NULL, units integer NOT NULL CHECK(units>=0), simulated boolean NOT NULL DEFAULT true CHECK(simulated), created_at timestamptz NOT NULL DEFAULT now());
COMMIT;
