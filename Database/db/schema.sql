CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS floors (
    floor_id       text PRIMARY KEY,
    name           text NOT NULL,
    elevation_m    double precision NOT NULL,
    kind           text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS parking_spaces (
    object_id      text PRIMARY KEY,
    floor_id       text NOT NULL REFERENCES floors(floor_id),
    name           text NOT NULL,
    vehicle_type   text NOT NULL CHECK (vehicle_type IN ('CAR', 'MOTORBIKE')),
    status         text NOT NULL CHECK (status IN ('AVAILABLE', 'OCCUPIED', 'UNKNOWN')),
    center         geometry(PointZ, 0) NOT NULL,
    footprint      geometry(PolygonZ, 0) NOT NULL,
    width_m        double precision NOT NULL CHECK (width_m > 0),
    depth_m        double precision NOT NULL CHECK (depth_m > 0),
    row_number     integer NOT NULL,
    data_source    text NOT NULL DEFAULT 'SIMULATED',
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS parking_spaces_center_gix ON parking_spaces USING gist(center);
CREATE INDEX IF NOT EXISTS parking_spaces_footprint_gix ON parking_spaces USING gist(footprint);
CREATE INDEX IF NOT EXISTS parking_spaces_floor_status_idx ON parking_spaces(floor_id, status);

CREATE TABLE IF NOT EXISTS pois (
    poi_id          text PRIMARY KEY,
    floor_id        text NOT NULL REFERENCES floors(floor_id),
    name            text NOT NULL,
    poi_type        text NOT NULL,
    location        geometry(PointZ, 0) NOT NULL,
    properties      jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS pois_location_gix ON pois USING gist(location);

CREATE TABLE IF NOT EXISTS routing_nodes (
    node_id         text PRIMARY KEY,
    floor_id        text NOT NULL REFERENCES floors(floor_id),
    node_type       text NOT NULL,
    location        geometry(PointZ, 0) NOT NULL
);

CREATE INDEX IF NOT EXISTS routing_nodes_location_gix ON routing_nodes USING gist(location);

CREATE TABLE IF NOT EXISTS routing_edges (
    edge_id         bigserial PRIMARY KEY,
    floor_id        text NOT NULL REFERENCES floors(floor_id),
    source_node_id  text NOT NULL REFERENCES routing_nodes(node_id),
    target_node_id  text NOT NULL REFERENCES routing_nodes(node_id),
    cost_m          double precision NOT NULL CHECK (cost_m >= 0),
    allowed_modes   text[] NOT NULL DEFAULT ARRAY['DRIVING','WALKING','ACCESSIBLE'],
    connector_type  text NOT NULL DEFAULT 'AISLE',
    path            geometry(LineStringZ, 0) NOT NULL,
    CONSTRAINT routing_edges_distinct_nodes CHECK (source_node_id <> target_node_id),
    CONSTRAINT routing_edges_unique UNIQUE (source_node_id, target_node_id)
);

ALTER TABLE routing_edges ADD COLUMN IF NOT EXISTS allowed_modes text[] NOT NULL DEFAULT ARRAY['DRIVING','WALKING','ACCESSIBLE'];
ALTER TABLE routing_edges ADD COLUMN IF NOT EXISTS connector_type text NOT NULL DEFAULT 'AISLE';

CREATE INDEX IF NOT EXISTS routing_edges_path_gix ON routing_edges USING gist(path);

CREATE OR REPLACE FUNCTION touch_parking_space_updated_at()
RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS parking_spaces_touch_updated_at ON parking_spaces;
CREATE TRIGGER parking_spaces_touch_updated_at
BEFORE UPDATE ON parking_spaces
FOR EACH ROW EXECUTE FUNCTION touch_parking_space_updated_at();
