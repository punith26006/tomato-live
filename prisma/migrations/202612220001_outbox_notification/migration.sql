CREATE FUNCTION tomato_notify_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('tomato_outbox', TG_TABLE_SCHEMA);
  RETURN NULL;
END;
$$;

CREATE TRIGGER tomato_outbox_insert
AFTER INSERT ON "Outbox"
FOR EACH STATEMENT EXECUTE FUNCTION tomato_notify_outbox();
