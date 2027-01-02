import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { splitPersonName } from "../core/profile";

export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS occupants (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      occupant_id TEXT PRIMARY KEY REFERENCES occupants(id),
      full_name TEXT NOT NULL DEFAULT '',
      onboarding_completed_at TEXT,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS resumes (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS model_connections (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      hosting TEXT NOT NULL,
      base_url TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      api_key TEXT,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS job_source_settings (
      occupant_id TEXT PRIMARY KEY REFERENCES occupants(id),
      settings_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS map_settings (
      occupant_id TEXT PRIMARY KEY REFERENCES occupants(id),
      provider TEXT NOT NULL,
      google_maps_api_key TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS home_settings (
      occupant_id TEXT PRIMARY KEY REFERENCES occupants(id),
      rest_minimum_hours INTEGER NOT NULL DEFAULT 10,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS home_step_set_asides (
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      step_kind TEXT NOT NULL,
      until TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (occupant_id, step_kind)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_history (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      company TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL DEFAULT '',
      end_date TEXT NOT NULL DEFAULT '',
      is_current INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      achievements_json TEXT NOT NULL DEFAULT '[]',
      canvas_boards_json TEXT NOT NULL DEFAULT '[]',
      canvas_revision INTEGER NOT NULL DEFAULT 0,
      degree TEXT NOT NULL DEFAULT '',
      field TEXT NOT NULL DEFAULT '',
      career_group TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS resume_import_markers (
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      evidence_id TEXT NOT NULL,
      item_key TEXT NOT NULL,
      work_history_id TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (occupant_id, evidence_id, item_key)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS import_fact_pending (
      occupant_id TEXT NOT NULL,
      work_history_id TEXT NOT NULL,
      evidence_id TEXT NOT NULL,
      achievement_evidence_json TEXT NOT NULL DEFAULT '[]',
      retire_missing INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      PRIMARY KEY (occupant_id, work_history_id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS canvas_library (
      occupant_id TEXT PRIMARY KEY REFERENCES occupants(id),
      boards_json TEXT NOT NULL DEFAULT '[]',
      revision INTEGER NOT NULL DEFAULT 0
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS skills (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS evidence (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      source_type TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      title TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      checksum TEXT NOT NULL,
      sensitivity TEXT NOT NULL,
      content_json TEXT NOT NULL,
      UNIQUE(occupant_id, source_type, source_ref)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS career_facts (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      fact_type TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      value_json TEXT NOT NULL,
      evidence_ids_json TEXT NOT NULL,
      sensitivity TEXT NOT NULL,
      version INTEGER NOT NULL,
      status TEXT NOT NULL,
      supersedes_id TEXT,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS change_sets (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      purpose TEXT NOT NULL,
      destination TEXT NOT NULL,
      operations_json TEXT NOT NULL,
      change_hash TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      change_set_id TEXT NOT NULL REFERENCES change_sets(id),
      change_hash TEXT NOT NULL,
      destination TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      expires_at TEXT
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      event_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      change_set_id TEXT,
      approval_id TEXT,
      detail_json TEXT NOT NULL,
      occurred_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      purpose TEXT NOT NULL,
      capability_grant_json TEXT NOT NULL,
      inputs_json TEXT NOT NULL,
      outputs_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      completed_at TEXT
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS command_sessions (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS command_messages (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      session_id TEXT NOT NULL REFERENCES command_sessions(id),
      speaker TEXT NOT NULL,
      body TEXT NOT NULL,
      agent_run_id TEXT REFERENCES agent_runs(id),
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS worklog_entries (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      occurred_on TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      role_id TEXT,
      project TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_history_details (
      work_history_id TEXT PRIMARY KEY REFERENCES work_history(id),
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      details_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS residences (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      label TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      start_date TEXT,
      end_date TEXT,
      created_at TEXT NOT NULL
    )
  `);
  relaxResidenceCoordinates(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS life_anchors (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      label TEXT NOT NULL,
      icon TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      weight INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_history_locations (
      id TEXT PRIMARY KEY,
      work_history_id TEXT NOT NULL REFERENCES work_history(id),
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      label TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      kind TEXT NOT NULL,
      is_public INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_history_media (
      id TEXT PRIMARY KEY,
      work_history_id TEXT NOT NULL REFERENCES work_history(id),
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      is_public INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_history_linked_evidence (
      id TEXT PRIMARY KEY,
      work_history_id TEXT NOT NULL REFERENCES work_history(id),
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      evidence_id TEXT REFERENCES evidence(id),
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      outlet TEXT NOT NULL DEFAULT '',
      published_on TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      contribution TEXT NOT NULL DEFAULT '',
      credit TEXT NOT NULL,
      quote TEXT NOT NULL DEFAULT '',
      timestamp TEXT NOT NULL DEFAULT '',
      pin_json TEXT NOT NULL DEFAULT 'null',
      is_public INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_map_publication_settings (
      occupant_id TEXT PRIMARY KEY REFERENCES occupants(id),
      settings_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_map_snapshots (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      slug TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      source_fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS resume_variants (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      name TEXT NOT NULL,
      target_role TEXT NOT NULL,
      audience TEXT NOT NULL DEFAULT '',
      intent TEXT NOT NULL DEFAULT '',
      selected_fact_ids_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS resume_revisions (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      variant_id TEXT NOT NULL REFERENCES resume_variants(id),
      revision_number INTEGER NOT NULL,
      revision_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(variant_id, revision_number)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS role_distinct_pairs (
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      first_role_id TEXT NOT NULL,
      second_role_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (occupant_id, first_role_id, second_role_id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS interactive_projections (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      revision_id TEXT REFERENCES resume_revisions(id),
      snapshot_id TEXT REFERENCES work_map_snapshots(id),
      slug TEXT NOT NULL,
      visibility TEXT NOT NULL,
      projection_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(occupant_id, slug)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS publications (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      projection_id TEXT NOT NULL REFERENCES interactive_projections(id),
      slug TEXT NOT NULL,
      audience TEXT NOT NULL,
      published_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS projection_access_requests (
      id TEXT PRIMARY KEY,
      projection_id TEXT NOT NULL REFERENCES interactive_projections(id),
      requester_name TEXT NOT NULL,
      requester_email TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL,
      opportunity_id TEXT,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS projection_access_grants (
      id TEXT PRIMARY KEY,
      projection_id TEXT NOT NULL REFERENCES interactive_projections(id),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS projection_events (
      id TEXT PRIMARY KEY,
      projection_id TEXT NOT NULL REFERENCES interactive_projections(id),
      event_type TEXT NOT NULL,
      section TEXT,
      occurred_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS opportunities (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      organization TEXT NOT NULL,
      source_url TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      fit_summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      opportunity_id TEXT NOT NULL REFERENCES opportunities(id),
      resume_revision_id TEXT,
      stage TEXT NOT NULL,
      next_step TEXT NOT NULL DEFAULT '',
      deadline TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS interviews (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      application_id TEXT NOT NULL REFERENCES applications(id),
      kind TEXT NOT NULL,
      scheduled_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS offers (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      application_id TEXT NOT NULL REFERENCES applications(id),
      summary TEXT NOT NULL,
      decision_due_at TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      name TEXT NOT NULL,
      organization TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS outgoing_requests (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      contact_id TEXT,
      recipient_name TEXT NOT NULL,
      recipient_email TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      body TEXT NOT NULL,
      link_token TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      seen_status TEXT,
      recipient_note TEXT NOT NULL DEFAULT '',
      opened_at TEXT,
      answered_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      contact_id TEXT NOT NULL REFERENCES contacts(id),
      direction TEXT NOT NULL,
      body TEXT NOT NULL,
      evidence_id TEXT NOT NULL REFERENCES evidence(id),
      change_set_id TEXT REFERENCES change_sets(id),
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS career_plans (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      title TEXT NOT NULL,
      outcome TEXT NOT NULL DEFAULT '',
      horizon TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS career_tasks (
      id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL REFERENCES career_plans(id),
      title TEXT NOT NULL,
      due_on TEXT,
      status TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS external_actions (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      kind TEXT NOT NULL,
      destination TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      change_set_id TEXT NOT NULL REFERENCES change_sets(id),
      result_json TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS resume_set_asides (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      organization TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      media_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      checksum TEXT NOT NULL,
      category TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS integration_connections (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      config_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS gmail_accounts (
      occupant_id TEXT PRIMARY KEY REFERENCES occupants(id),
      email TEXT NOT NULL,
      client_id TEXT NOT NULL,
      client_secret TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS integration_accounts (
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      name TEXT NOT NULL,
      secrets_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (occupant_id, name)
    )
  `);
  addColumnIfMissing(db, "gmail_accounts", "enabled", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing(db, "gmail_accounts", "nango_connection_id", "TEXT");
  addColumnIfMissing(db, "gmail_accounts", "nango_provider_key", "TEXT");
  addColumnIfMissing(db, "integration_accounts", "enabled", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing(db, "integration_accounts", "nango_connection_id", "TEXT");
  addColumnIfMissing(db, "integration_accounts", "nango_provider_key", "TEXT");
  addColumnIfMissing(db, "profiles", "first_name", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "profiles", "last_name", "TEXT NOT NULL DEFAULT ''");
  splitStoredProfileNames(db);
  addColumnIfMissing(db, "profiles", "headline", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "profiles", "address", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "profiles", "address_latitude", "REAL");
  addColumnIfMissing(db, "profiles", "address_longitude", "REAL");
  addColumnIfMissing(db, "profiles", "city", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "profiles", "state", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "profiles", "bio", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "profiles", "linkedin_url", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "profiles", "github_url", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(
    db,
    "profiles",
    "portfolio_url",
    "TEXT NOT NULL DEFAULT ''",
  );
  addColumnIfMissing(
    db,
    "interactive_projections",
    "snapshot_id",
    "TEXT REFERENCES work_map_snapshots(id)",
  );
  makeLegacyProjectionRevisionOptional(db);
  addColumnIfMissing(db, "profiles", "avatar_stored_name", "TEXT");
  // First run after onboarding: the welcome card was seen, and the tour was finished or skipped.
  addColumnIfMissing(db, "profiles", "welcome_seen_at", "TEXT");
  addColumnIfMissing(db, "profiles", "tour_completed_at", "TEXT");
  addColumnIfMissing(db, "work_history_media", "stored_name", "TEXT");
  addColumnIfMissing(
    db,
    "work_history",
    "canvas_boards_json",
    "TEXT NOT NULL DEFAULT '[]'",
  );
  addColumnIfMissing(db, "work_history", "canvas_revision", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "work_history", "career_group", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "work_history", "current_confirmed_at", "TEXT");
  // Moves with every change to a role's start, end or current, by whatever writes it (a save, an undo, an import).
  addColumnIfMissing(db, "work_history", "dates_revision", "INTEGER NOT NULL DEFAULT 0");
  db.exec(`CREATE TRIGGER IF NOT EXISTS work_history_dates_revision
    AFTER UPDATE OF start_date, end_date, is_current ON work_history
    WHEN OLD.start_date IS NOT NEW.start_date OR OLD.end_date IS NOT NEW.end_date OR OLD.is_current IS NOT NEW.is_current
    BEGIN
      UPDATE work_history SET dates_revision = OLD.dates_revision + 1 WHERE id = NEW.id;
    END`);
  addColumnIfMissing(db, "resume_import_markers", "work_history_id", "TEXT");
  addColumnIfMissing(db, "canvas_library", "revision", "INTEGER NOT NULL DEFAULT 0");
  // The revision a restore left; a save based on anything older was made before it.
  addColumnIfMissing(db, "canvas_library", "restored_revision", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(
    db,
    "career_plans",
    "kind",
    "TEXT NOT NULL DEFAULT 'career'",
  );
  addColumnIfMissing(db, "projection_access_requests", "opportunity_id", "TEXT");
  // Requests (#169): who joined from a sent request, and received requests pulled from the Relay.
  addColumnIfMissing(db, "outgoing_requests", "join_status", "TEXT");
  addColumnIfMissing(db, "outgoing_requests", "joined_contact_id", "TEXT");
  addColumnIfMissing(db, "projection_access_requests", "relay_request_id", "TEXT");
  addColumnIfMissing(db, "projection_access_requests", "owner_note", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "projection_access_requests", "answered_at", "TEXT");
  // Which access request a link answered, so the owner can see who it is for.
  addColumnIfMissing(db, "projection_access_grants", "request_id", "TEXT");
  // A received request the occupant cleared from Requests. It stays, marked, so
  // it isn't pulled in from the Relay again; Access keeps any link it led to.
  addColumnIfMissing(db, "projection_access_requests", "cleared_at", "TEXT");
  // A received request deleted for good from History: its personal details are
  // emptied, and the row stays only so the Relay can't bring it back.
  addColumnIfMissing(db, "projection_access_requests", "deleted_at", "TEXT");
  // A sent request cleared from the lists; it stays in History.
  addColumnIfMissing(db, "outgoing_requests", "cleared_at", "TEXT");
  // A "worked together" request is about one person's link to a role, and an
  // answer may come from the page or from the recipient's own Docier.
  addColumnIfMissing(db, "outgoing_requests", "role_link_id", "TEXT");
  addColumnIfMissing(db, "outgoing_requests", "answered_from", "TEXT");
  // A photo on a My Network contact, stored in uploads like the profile photo.
  addColumnIfMissing(db, "contacts", "photo_stored_name", "TEXT");
  // A resume added in onboarding is listed in My Docs, where its kind can change like any file (#189).
  addColumnIfMissing(db, "resumes", "category", "TEXT NOT NULL DEFAULT 'resume'");
  // Access (managed from the Relay menu): who each link is for, what it opens,
  // the link itself so it can be copied again, and when it was last opened.
  addColumnIfMissing(db, "projection_access_grants", "person_name", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "projection_access_grants", "person_email", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "projection_access_grants", "source", "TEXT NOT NULL DEFAULT 'shared'");
  addColumnIfMissing(db, "projection_access_grants", "sections_json", "TEXT");
  addColumnIfMissing(db, "projection_access_grants", "link_token", "TEXT");
  addColumnIfMissing(db, "projection_access_grants", "open_count", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projection_access_grants", "last_opened_at", "TEXT");
  db.exec(`
    CREATE TABLE IF NOT EXISTS access_activity (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      grant_id TEXT,
      request_id TEXT,
      kind TEXT NOT NULL,
      sections_json TEXT,
      expires_at TEXT,
      message TEXT NOT NULL DEFAULT '',
      relay_open_id TEXT UNIQUE,
      occurred_at TEXT NOT NULL
    )
  `);
  // Whether a publish or link reached the Relay. 1 means a copy lives there, so
  // removing or revoking it must reach the Relay too. Older rows are NULL.
  addColumnIfMissing(db, "publications", "relayed", "INTEGER");
  addColumnIfMissing(db, "projection_access_grants", "relayed", "INTEGER");
  addColumnIfMissing(
    db,
    "contacts",
    "unread_inbound",
    "INTEGER NOT NULL DEFAULT 0",
  );
  addColumnIfMissing(db, "opportunities", "contact_id", "TEXT");
  // People worked with on a role: a My Network contact linked to a role, with a
  // note and the month you started working together that belong to that job.
  db.exec(`
    CREATE TABLE IF NOT EXISTS role_contacts (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      role_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      since TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (occupant_id, role_id, contact_id)
    )
  `);
  // Work shifts: a day and wall-clock times on a role. A repeat shares a series_id.
  db.exec(`
    CREATE TABLE IF NOT EXISTS role_shifts (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      role_id TEXT NOT NULL,
      day TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      series_id TEXT,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(
    "CREATE INDEX IF NOT EXISTS role_shifts_by_day ON role_shifts(occupant_id, day)",
  );
  // Listing shifts counts each repeat's members; without this the count scans all of an occupant's shifts.
  db.exec(
    "CREATE INDEX IF NOT EXISTS role_shifts_by_series ON role_shifts(occupant_id, series_id)",
  );
  // Where a repeat with no end date was first marked; no longer written (see role_shift_repeats).
  addColumnIfMissing(db, "role_shifts", "repeat_through", "TEXT");
  // A repeat with no end date, kept apart from its weeks: the times, name, and note each
  // new week gets, and the last day filled to. Changing, moving, or removing one week
  // leaves it as it is; removing a week and the later ones ends it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS role_shift_repeats (
      series_id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      role_id TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      through TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  carryOverShiftRepeats(db);
  // The repeat day a week was made for. Moving the week to another day leaves it, so a
  // moved week is never taken for the one its new day was made for.
  addColumnIfMissing(db, "role_shifts", "slot_day", "TEXT");
  markShiftSlotDays(db);
  // Pay schedules: when pay periods run and pay lands. Jobs link to one by id in their pay.
  db.exec(`
    CREATE TABLE IF NOT EXISTS pay_schedules (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      period_start TEXT,
      month_days TEXT NOT NULL DEFAULT '[]',
      every_days INTEGER,
      payday_after INTEGER NOT NULL DEFAULT 5,
      weekend TEXT NOT NULL DEFAULT 'friday-before',
      created_at TEXT NOT NULL
    )
  `);
  // Payday changes: what happened on a payday or a run of them, for a job, or a schedule's payday moved.
  db.exec(`
    CREATE TABLE IF NOT EXISTS payday_changes (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      schedule_id TEXT NOT NULL,
      job_id TEXT,
      from_day TEXT NOT NULL,
      through_day TEXT,
      outcome TEXT NOT NULL,
      paid_on TEXT,
      amount REAL,
      rate REAL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);
  // Events on Schedule: a day or a run of days, all day or with clock times, and maybe a job.
  // Removing the job keeps the event and clears role_id.
  db.exec(`
    CREATE TABLE IF NOT EXISTS schedule_events (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      title TEXT NOT NULL,
      first_day TEXT NOT NULL,
      last_day TEXT NOT NULL,
      start_time TEXT,
      end_time TEXT,
      role_id TEXT,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);
  db.exec("CREATE INDEX IF NOT EXISTS schedule_events_by_day ON schedule_events(occupant_id, first_day)");
  // Documents kept with a role: a file in Documents linked to a role. One file
  // can sit on several roles; taking it off a role keeps it in Documents.
  db.exec(`
    CREATE TABLE IF NOT EXISTS role_documents (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      role_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (occupant_id, role_id, document_id)
    )
  `);
  // My Tools: the occupant's own tools, their photos (files in uploads), and
  // the roles each was used on. Never published.
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_tools (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      ownership TEXT NOT NULL,
      maker TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      serial TEXT NOT NULL DEFAULT '',
      condition TEXT NOT NULL DEFAULT '',
      skill INTEGER,
      acquired TEXT NOT NULL DEFAULT '',
      paid REAL,
      worth REAL,
      kept_at TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      draft INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_tool_photos (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      tool_id TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      media_type TEXT NOT NULL,
      is_cover INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_tool_roles (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      tool_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (occupant_id, tool_id, role_id)
    )
  `);
  // A record of changes to a role. The role's own fields and its details keep
  // what each change replaced, so it can be undone; the rest is only logged.
  db.exec(`
    CREATE TABLE IF NOT EXISTS role_edits (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      role_id TEXT NOT NULL,
      at TEXT NOT NULL,
      area TEXT NOT NULL,
      summary TEXT NOT NULL,
      keys_json TEXT NOT NULL DEFAULT '[]',
      before_json TEXT,
      after_json TEXT,
      undone_at TEXT,
      undoes_id TEXT
    )
  `);
  db.exec("CREATE INDEX IF NOT EXISTS role_edits_role ON role_edits (occupant_id, role_id, at)");
  // Confirmed from here, answering their "worked together" request from this
  // Docier: it then counts on both sides.
  // My Tools kits: named groups of tools. Deleting a kit keeps its tools.
  db.exec(`
    CREATE TABLE IF NOT EXISTS tool_kits (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS tool_kit_items (
      id TEXT PRIMARY KEY,
      occupant_id TEXT NOT NULL REFERENCES occupants(id),
      kit_id TEXT NOT NULL,
      tool_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (occupant_id, kit_id, tool_id)
    )
  `);
  // How a tool photo shows: a quarter turn, flips, zoom, and the point kept in view.
  addColumnIfMissing(db, "personal_tool_photos", "rotation", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "personal_tool_photos", "flip_h", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "personal_tool_photos", "flip_v", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "personal_tool_photos", "zoom", "REAL NOT NULL DEFAULT 1");
  addColumnIfMissing(db, "personal_tool_photos", "focus_x", "REAL NOT NULL DEFAULT 50");
  addColumnIfMissing(db, "personal_tool_photos", "focus_y", "REAL NOT NULL DEFAULT 50");
  addColumnIfMissing(db, "personal_tools", "on_career_page", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "role_contacts", "confirmed_at", "TEXT");
  addColumnIfMissing(db, "role_contacts", "confirmed_note", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "map_settings", "pin_theme", "TEXT NOT NULL DEFAULT 'kind'");
  addColumnIfMissing(db, "home_settings", "time_format", "TEXT NOT NULL DEFAULT '24h'");
  addColumnIfMissing(
    db,
    "map_settings",
    "pin_icons_json",
    "TEXT NOT NULL DEFAULT '{}'",
  );
  return db;
}

function relaxResidenceCoordinates(db: DatabaseSync) {
  const columns = db.prepare("PRAGMA table_info(residences)").all() as Array<{
    name: string;
    notnull: number;
  }>;
  if (!columns.some((column) => column.name === "latitude" && column.notnull)) {
    return;
  }
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    db.exec(`
      BEGIN;
      CREATE TABLE residences_next (
        id TEXT PRIMARY KEY,
        occupant_id TEXT NOT NULL REFERENCES occupants(id),
        label TEXT NOT NULL,
        address TEXT NOT NULL,
        latitude REAL,
        longitude REAL,
        start_date TEXT,
        end_date TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO residences_next
        (id, occupant_id, label, address, latitude, longitude, start_date, end_date, created_at)
      SELECT id, occupant_id, label, address, latitude, longitude, start_date, end_date, created_at
      FROM residences;
      DROP TABLE residences;
      ALTER TABLE residences_next RENAME TO residences;
      COMMIT;
    `);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

function splitStoredProfileNames(db: DatabaseSync) {
  const rows = db
    .prepare(
      `SELECT occupant_id AS occupantId, full_name AS fullName,
              first_name AS firstName, last_name AS lastName
       FROM profiles`,
    )
    .all() as Array<{
    occupantId: string;
    fullName: string;
    firstName: string;
    lastName: string;
  }>;
  const update = db.prepare(
    "UPDATE profiles SET first_name = ?, last_name = ? WHERE occupant_id = ?",
  );
  for (const row of rows) {
    if (row.firstName.trim() || row.lastName.trim() || !row.fullName.trim()) continue;
    const parts = splitPersonName(row.fullName);
    update.run(parts.firstName, parts.lastName, row.occupantId);
  }
}

/**
 * Repeats saved before they had their own table were marked on their weeks: carry each
 * over once and clear the mark. Opening the database and restoring a backup both run it.
 */
export function carryOverShiftRepeats(db: DatabaseSync): void {
  db.exec(`
    INSERT OR IGNORE INTO role_shift_repeats
      (series_id, occupant_id, role_id, start_time, end_time, name, note, through, created_at)
    SELECT s.series_id, s.occupant_id, s.role_id, s.start_time, s.end_time, s.name, s.note, s.repeat_through, s.created_at
      FROM role_shifts s
     WHERE s.repeat_through IS NOT NULL AND s.series_id IS NOT NULL
       AND s.day = (SELECT MIN(x.day) FROM role_shifts x WHERE x.occupant_id = s.occupant_id AND x.series_id = s.series_id)
  `);
  db.exec("UPDATE role_shifts SET repeat_through = NULL WHERE repeat_through IS NOT NULL");
}

/**
 * Weeks saved before they said which repeat day they fill: a week of a repeat with no end
 * date that still says what the repeat says, on the repeat's weekday, is taken as made for
 * its own day. A changed week isn't marked, so it never stands in for another. Opening the
 * database and restoring a backup both run it.
 */
export function markShiftSlotDays(db: DatabaseSync): void {
  db.exec(`
    UPDATE role_shifts SET slot_day = day
     WHERE slot_day IS NULL AND series_id IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM role_shift_repeats r
          WHERE r.occupant_id = role_shifts.occupant_id AND r.series_id = role_shifts.series_id
            AND r.role_id = role_shifts.role_id AND r.start_time = role_shifts.start_time
            AND r.end_time = role_shifts.end_time AND r.name = role_shifts.name AND r.note = role_shifts.note
            AND strftime('%w', r.through) = strftime('%w', role_shifts.day)
       )
  `);
}

function addColumnIfMissing(
  db: DatabaseSync,
  table: string,
  name: string,
  spec: string,
) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (cols.some((col) => col.name === name)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${spec}`);
}

function makeLegacyProjectionRevisionOptional(db: DatabaseSync) {
  const columns = db
    .prepare("PRAGMA table_info(interactive_projections)")
    .all() as Array<{ name: string; notnull: number }>;
  if (!columns.some((column) => column.name === "revision_id" && column.notnull)) {
    return;
  }
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    db.exec(`
      BEGIN;
      CREATE TABLE interactive_projections_next (
        id TEXT PRIMARY KEY,
        occupant_id TEXT NOT NULL REFERENCES occupants(id),
        revision_id TEXT REFERENCES resume_revisions(id),
        snapshot_id TEXT REFERENCES work_map_snapshots(id),
        slug TEXT NOT NULL,
        visibility TEXT NOT NULL,
        projection_json TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(occupant_id, slug)
      );
      INSERT INTO interactive_projections_next
        (id, occupant_id, revision_id, snapshot_id, slug, visibility,
         projection_json, status, created_at)
      SELECT id, occupant_id, revision_id, snapshot_id, slug, visibility,
             projection_json, status, created_at
      FROM interactive_projections;
      DROP TABLE interactive_projections;
      ALTER TABLE interactive_projections_next RENAME TO interactive_projections;
      COMMIT;
    `);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

export function pingDatabase(db: DatabaseSync): "ok" {
  db.prepare("SELECT 1 AS n").get();
  return "ok";
}
