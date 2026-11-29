GRANT USAGE ON SCHEMA abilitypay TO abilitypay_runtime;

GRANT SELECT ON abilitypay.environment TO abilitypay_runtime;

GRANT SELECT, INSERT ON abilitypay.invoice TO abilitypay_runtime;

GRANT UPDATE (review, collection) ON abilitypay.invoice TO abilitypay_runtime;

GRANT SELECT, INSERT ON abilitypay.operation TO abilitypay_runtime;

GRANT UPDATE (state, external_id, receipt) ON abilitypay.operation TO abilitypay_runtime;

GRANT SELECT, INSERT ON abilitypay.audit_event, abilitypay.review_receipt, abilitypay.stripe_event TO abilitypay_runtime;
