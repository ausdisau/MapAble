CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

CREATE SCHEMA housing_index;

REVOKE ALL ON SCHEMA housing_index FROM PUBLIC;

CREATE TABLE housing_index.settings (singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), synthetic boolean NOT NULL);

INSERT INTO housing_index.settings(synthetic) VALUES(true);

CREATE TABLE housing_index.listing (
 ref text PRIMARY KEY CHECK(ref ~ '^[a-z0-9_-]{1,64}$'),
 url text NOT NULL UNIQUE CHECK(url LIKE 'https://%'),
 lga text NOT NULL CHECK(lga IN ('16700','14500','14000','18250','11520','14170','17200','10750','16260','11570')),
 synthetic boolean NOT NULL, fingerprint text NOT NULL, revision int NOT NULL DEFAULT 1,
 claims jsonb NOT NULL, features public.vector(10) NOT NULL,
 observed timestamptz NOT NULL, expires timestamptz NOT NULL, withdrawn boolean NOT NULL,
 CHECK(expires <= observed + interval '24 hours')
);

CREATE TABLE housing_index.review (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 ref text REFERENCES housing_index.listing NOT NULL, revision int NOT NULL,
 reviewer text NOT NULL DEFAULT session_user, decision text NOT NULL CHECK(decision IN ('confirm','reject','revoke')),
 evidence_ref text NOT NULL CHECK(evidence_ref ~ '^[A-Za-z0-9_-]{6,80}$'),
 reviewed timestamptz NOT NULL DEFAULT now(), valid_until timestamptz NOT NULL
);

CREATE INDEX review_lookup ON housing_index.review(ref,revision,seq DESC);

CREATE FUNCTION housing_index.observe(p_ref text,p_url text,p_lga text,p_demo boolean,p_hash text,p_claims jsonb,p_vector public.vector,p_time timestamptz,p_until timestamptz,p_off boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,housing_index AS $$
DECLARE v integer;
BEGIN
 IF p_demo IS DISTINCT FROM (SELECT synthetic FROM settings) OR
 (p_demo AND p_url !~ '^https://demo[.]invalid/[a-z0-9_-]+$') OR p_time>clock_timestamp()+interval '60 seconds' OR p_until<=p_time THEN
 RAISE EXCEPTION 'Invalid source mode or clock'; END IF;
 INSERT INTO listing AS old(ref,url,lga,synthetic,fingerprint,claims,features,observed,expires,withdrawn)
 VALUES(p_ref,p_url,p_lga,p_demo,p_hash,p_claims,p_vector,p_time,p_until,p_off)
 ON CONFLICT(ref) DO UPDATE SET fingerprint=p_hash,claims=p_claims,features=p_vector,observed=p_time,expires=p_until,withdrawn=p_off,
 revision=old.revision+CASE WHEN old.fingerprint<>p_hash OR old.claims<>p_claims OR old.withdrawn<>p_off OR old.expires<=p_time THEN 1 ELSE 0 END
 WHERE old.observed<p_time AND old.url=p_url AND old.lga=p_lga
 RETURNING revision INTO v;
 RETURN v;
END $$;

CREATE FUNCTION housing_index.decide(p_ref text,p_revision integer,p_decision text,p_evidence text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,housing_index AS $$
BEGIN
 PERFORM 1 FROM listing WHERE ref=p_ref AND revision=p_revision AND NOT withdrawn AND expires>now() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Stale or unavailable listing'; END IF;
 INSERT INTO review(ref,revision,decision,evidence_ref,valid_until)
 VALUES(p_ref,p_revision,p_decision,p_evidence,now()+interval '7 days');
END $$;

CREATE VIEW housing_index.current_review AS
 SELECT l.*,r.decision,r.valid_until FROM housing_index.listing l
 LEFT JOIN LATERAL (SELECT decision,valid_until FROM housing_index.review
 WHERE ref=l.ref AND revision=l.revision ORDER BY seq DESC LIMIT 1) r ON true
 WHERE NOT l.withdrawn AND l.expires>now();

CREATE VIEW housing_index.confirmed AS
 SELECT ref,url,lga,claims,features,expires,valid_until FROM housing_index.current_review
 WHERE decision='confirm' AND valid_until>now() AND NOT synthetic;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA housing_index FROM PUBLIC;
