use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, put},
    Json, Router,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::Write,
    path::{Path as FsPath, PathBuf},
    sync::{Arc, Mutex},
};
use tower_http::services::{ServeDir, ServeFile};

pub const FILE_NAMES: [&str; 7] = [
    "header",
    "education",
    "experience",
    "projects",
    "skills",
    "awards",
    "presets",
];
const MAX_FILE: usize = 1024 * 1024;
const MAX_PHOTO: usize = 5 * 1024 * 1024;
const MAX_NAME: usize = 100;

type Db = Arc<Mutex<Connection>>;

pub struct ApiErr(StatusCode, String);
impl IntoResponse for ApiErr {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}
impl From<rusqlite::Error> for ApiErr {
    fn from(e: rusqlite::Error) -> Self {
        eprintln!("db error: {e}");
        ApiErr(StatusCode::INTERNAL_SERVER_ERROR, "database error".into())
    }
}
fn err(c: StatusCode, m: &str) -> ApiErr {
    ApiErr(c, m.to_string())
}
type R<T> = Result<T, ApiErr>;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS versions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS files(
  version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  name TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY(version_id, name));
CREATE TABLE IF NOT EXISTS layout(
  version_id INTEGER PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS photos(
  version_id INTEGER PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE,
  mime TEXT NOT NULL, bytes BLOB NOT NULL);
";

/// Parses one YAML document into a JSON value (YAML mapping order is kept).
fn yaml_to_json(text: &str) -> Result<Value, String> {
    serde_saphyr::from_str::<Value>(text).map_err(|e| e.to_string())
}

/// user_version 1: files.text holds JSON. Converts every row that is not valid JSON from YAML,
/// all in one transaction, then sets user_version. Runs once; a rerun finds nothing to convert.
fn migrate_to_json(c: &Connection) -> Result<(), String> {
    let v: i64 = c
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if v >= 1 {
        return Ok(());
    }
    let tx = c.unchecked_transaction().map_err(|e| e.to_string())?;
    let rows: Vec<(i64, String, String)> = {
        let mut s = tx
            .prepare("SELECT version_id,name,text FROM files")
            .map_err(|e| e.to_string())?;
        let r = s
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<_, _>>()
            .map_err(|e: rusqlite::Error| e.to_string())?;
        r
    };
    for (id, name, text) in rows {
        if serde_json::from_str::<Value>(&text).is_ok() {
            continue;
        }
        let j =
            yaml_to_json(&text).map_err(|e| format!("migrate version {id} file {name}: {e}"))?;
        tx.execute(
            "UPDATE files SET text=?1 WHERE version_id=?2 AND name=?3",
            params![j.to_string(), id, name],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute_batch("PRAGMA user_version = 1")
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
}

pub fn open_db(path: &FsPath) -> Result<Connection, String> {
    if let Some(p) = path.parent() {
        let _ = std::fs::create_dir_all(p);
    }
    let e = |e: rusqlite::Error| e.to_string();
    let c = Connection::open(path).map_err(e)?;
    c.pragma_update(None, "journal_mode", "WAL").map_err(e)?;
    c.pragma_update(None, "foreign_keys", "ON").map_err(e)?;
    c.pragma_update(None, "synchronous", "NORMAL").map_err(e)?;
    c.execute_batch(SCHEMA).map_err(e)?;
    migrate_to_json(&c)?;
    Ok(c)
}

pub fn backup(db: &FsPath, out: &FsPath) -> Result<(), String> {
    if out.exists() {
        return Err(format!("{} already exists", out.display()));
    }
    let c = open_db(db)?;
    c.execute("VACUUM INTO ?1", [out.to_string_lossy().as_ref()])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn mime_for(name: &str) -> Option<&'static str> {
    let l = name.to_lowercase();
    if l.ends_with(".png") {
        Some("image/png")
    } else if l.ends_with(".jpg") || l.ends_with(".jpeg") {
        Some("image/jpeg")
    } else if l.ends_with(".webp") {
        Some("image/webp")
    } else {
        None
    }
}

/// Imports `seed` (data/ layout: 7 yaml files + header.photo image) as version "main" when the DB has no version.
/// Returns Ok(true) when imported. Never runs again once a version exists.
pub fn seed_if_empty(c: &Connection, seed: &FsPath) -> Result<bool, String> {
    let n: i64 = c
        .query_row("SELECT count(*) FROM versions", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if n > 0 {
        return Ok(false);
    }
    let mut texts = vec![];
    for f in FILE_NAMES {
        if let Ok(t) = std::fs::read_to_string(seed.join(format!("{f}.yaml"))) {
            let j = yaml_to_json(&t).map_err(|e| format!("{f}.yaml: {e}"))?;
            texts.push((f, j));
        }
    }
    if texts.is_empty() {
        return Ok(false);
    }
    let tx = c.unchecked_transaction().map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO versions(name) VALUES('main')", [])
        .map_err(|e| e.to_string())?;
    let id = tx.last_insert_rowid();
    for (f, t) in &texts {
        tx.execute(
            "INSERT INTO files(version_id,name,text) VALUES(?1,?2,?3)",
            params![id, f, t.to_string()],
        )
        .map_err(|e| e.to_string())?;
    }
    let photo_name = texts
        .iter()
        .find(|(f, _)| *f == "header")
        .and_then(|(_, h)| {
            h.get("photo")
                .and_then(Value::as_str)
                .map(|v| v.trim().to_string())
        })
        .filter(|n| {
            !n.is_empty() && !n.contains('/') && !n.contains('\\') && mime_for(n).is_some()
        });
    if let Some(pn) = photo_name {
        if let Ok(b) = std::fs::read(seed.join(&pn)) {
            if b.len() <= MAX_PHOTO {
                tx.execute(
                    "INSERT INTO photos(version_id,mime,bytes) VALUES(?1,?2,?3)",
                    params![id, mime_for(&pn).unwrap(), b],
                )
                .map_err(|e| e.to_string())?;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn app(conn: Connection, dist: Option<PathBuf>) -> Router {
    let db: Db = Arc::new(Mutex::new(conn));
    let api = Router::new()
        .route("/versions", get(list).post(create))
        .route(
            "/versions/{id}",
            get(get_version).patch(rename).delete(delete),
        )
        .route(
            "/versions/{id}/files/{name}",
            put(put_file).layer(DefaultBodyLimit::max(MAX_FILE + 1024)),
        )
        .route(
            "/versions/{id}/layout",
            put(put_layout).layer(DefaultBodyLimit::max(MAX_FILE + 1024)),
        )
        .route(
            "/versions/{id}/photo",
            get(get_photo)
                .put(put_photo)
                .delete(del_photo)
                .layer(DefaultBodyLimit::max(MAX_PHOTO + 1024)),
        )
        .route("/versions/{id}/export", get(export))
        .with_state(db);
    let mut r = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .nest("/api", api);
    if let Some(d) = dist {
        r = r.fallback_service(ServeDir::new(&d).fallback(ServeFile::new(d.join("index.html"))));
    }
    // Same app under /cv too: the UI is built with base /cv/, so direct access (no proxy
    // stripping the prefix) must work. Root stays the app itself because Caddy strips /cv.
    Router::new().nest("/cv", r.clone()).merge(r)
}

fn lock(db: &Db) -> std::sync::MutexGuard<'_, Connection> {
    db.lock().unwrap_or_else(|e| e.into_inner())
}

fn exists(c: &Connection, id: i64) -> R<()> {
    let n: i64 = c.query_row("SELECT count(*) FROM versions WHERE id=?1", [id], |r| {
        r.get(0)
    })?;
    if n == 0 {
        return Err(err(StatusCode::NOT_FOUND, "version not found"));
    }
    Ok(())
}

fn touch(c: &Connection, id: i64) -> R<()> {
    c.execute(
        "UPDATE versions SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?1",
        [id],
    )?;
    Ok(())
}

fn clean_name(n: &str) -> R<String> {
    let n = n.trim();
    if n.is_empty() || n.chars().count() > MAX_NAME || n.chars().any(|c| c.is_control()) {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "name must be 1 to 100 characters",
        ));
    }
    Ok(n.to_string())
}

fn name_taken(e: rusqlite::Error) -> ApiErr {
    if let rusqlite::Error::SqliteFailure(f, _) = &e {
        if f.code == rusqlite::ErrorCode::ConstraintViolation {
            return err(StatusCode::CONFLICT, "a version with that name exists");
        }
    }
    e.into()
}

async fn list(State(db): State<Db>) -> R<Json<Value>> {
    let c = lock(&db);
    let mut s = c.prepare("SELECT id,name,updated_at FROM versions ORDER BY id")?;
    let v: Vec<Value> = s
        .query_map([], |r| Ok(json!({"id": r.get::<_, i64>(0)?, "name": r.get::<_, String>(1)?, "updated_at": r.get::<_, String>(2)?})))?
        .collect::<Result<_, _>>()?;
    Ok(Json(Value::Array(v)))
}

#[derive(Deserialize)]
struct NewVersion {
    name: String,
    from: i64,
}

async fn create(State(db): State<Db>, Json(b): Json<NewVersion>) -> R<(StatusCode, Json<Value>)> {
    let name = clean_name(&b.name)?;
    let c = lock(&db);
    exists(&c, b.from)?;
    let tx = c.unchecked_transaction()?;
    tx.execute("INSERT INTO versions(name) VALUES(?1)", [&name])
        .map_err(name_taken)?;
    let id = tx.last_insert_rowid();
    tx.execute(
        "INSERT INTO files SELECT ?1,name,text FROM files WHERE version_id=?2",
        params![id, b.from],
    )?;
    tx.execute(
        "INSERT INTO layout SELECT ?1,json FROM layout WHERE version_id=?2",
        params![id, b.from],
    )?;
    tx.execute(
        "INSERT INTO photos SELECT ?1,mime,bytes FROM photos WHERE version_id=?2",
        params![id, b.from],
    )?;
    tx.commit()?;
    Ok((StatusCode::CREATED, Json(json!({"id": id, "name": name}))))
}

#[derive(Deserialize)]
struct Rename {
    name: String,
}

async fn rename(
    State(db): State<Db>,
    Path(id): Path<i64>,
    Json(b): Json<Rename>,
) -> R<Json<Value>> {
    let name = clean_name(&b.name)?;
    let c = lock(&db);
    exists(&c, id)?;
    c.execute("UPDATE versions SET name=?1 WHERE id=?2", params![name, id])
        .map_err(name_taken)?;
    touch(&c, id)?;
    Ok(Json(json!({"id": id, "name": name})))
}

async fn delete(State(db): State<Db>, Path(id): Path<i64>) -> R<StatusCode> {
    let c = lock(&db);
    exists(&c, id)?;
    let n: i64 = c.query_row("SELECT count(*) FROM versions", [], |r| r.get(0))?;
    if n <= 1 {
        return Err(err(StatusCode::CONFLICT, "cannot delete the last version"));
    }
    c.execute("DELETE FROM versions WHERE id=?1", [id])?;
    Ok(StatusCode::NO_CONTENT)
}

async fn get_version(State(db): State<Db>, Path(id): Path<i64>) -> R<Json<Value>> {
    let c = lock(&db);
    exists(&c, id)?;
    let mut s = c.prepare("SELECT name,text FROM files WHERE version_id=?1 ORDER BY name")?;
    let rows: Vec<(String, String)> = s
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut files = serde_json::Map::new();
    for (n, t) in rows {
        let v: Value = serde_json::from_str(&t)
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "stored file is not JSON"))?;
        files.insert(n, v);
    }
    let layout: Option<String> = c
        .query_row("SELECT json FROM layout WHERE version_id=?1", [id], |r| {
            r.get(0)
        })
        .optional()?;
    let layout: Value = layout
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_else(|| json!({}));
    let has: i64 = c.query_row(
        "SELECT count(*) FROM photos WHERE version_id=?1",
        [id],
        |r| r.get(0),
    )?;
    Ok(Json(
        json!({"files": files, "layout": layout, "hasPhoto": has > 0}),
    ))
}

async fn put_file(
    State(db): State<Db>,
    Path((id, name)): Path<(i64, String)>,
    headers: HeaderMap,
    body: Bytes,
) -> R<StatusCode> {
    let json_ct = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| {
            v.trim()
                .to_ascii_lowercase()
                .starts_with("application/json")
        });
    if !json_ct {
        return Err(err(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "content type must be application/json",
        ));
    }
    if !FILE_NAMES.contains(&name.as_str()) {
        return Err(err(StatusCode::BAD_REQUEST, "unknown file name"));
    }
    if body.len() > MAX_FILE {
        return Err(err(StatusCode::PAYLOAD_TOO_LARGE, "file larger than 1 MB"));
    }
    let text = String::from_utf8(body.to_vec())
        .map_err(|_| err(StatusCode::BAD_REQUEST, "body must be UTF-8 text"))?;
    serde_json::from_str::<Value>(&text)
        .map_err(|_| err(StatusCode::BAD_REQUEST, "body must be JSON"))?;
    let c = lock(&db);
    exists(&c, id)?;
    c.execute(
        "INSERT INTO files(version_id,name,text) VALUES(?1,?2,?3) ON CONFLICT(version_id,name) DO UPDATE SET text=excluded.text",
        params![id, name, text],
    )?;
    touch(&c, id)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn put_layout(State(db): State<Db>, Path(id): Path<i64>, body: Bytes) -> R<StatusCode> {
    if body.len() > MAX_FILE {
        return Err(err(
            StatusCode::PAYLOAD_TOO_LARGE,
            "layout larger than 1 MB",
        ));
    }
    let v: Value = serde_json::from_slice(&body)
        .map_err(|_| err(StatusCode::BAD_REQUEST, "layout must be JSON"))?;
    if !v.is_object() {
        return Err(err(StatusCode::BAD_REQUEST, "layout must be a JSON object"));
    }
    let c = lock(&db);
    exists(&c, id)?;
    c.execute(
        "INSERT INTO layout(version_id,json) VALUES(?1,?2) ON CONFLICT(version_id) DO UPDATE SET json=excluded.json",
        params![id, v.to_string()],
    )?;
    touch(&c, id)?;
    Ok(StatusCode::NO_CONTENT)
}

fn sniff(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(&[0x89, b'P', b'N', b'G']) {
        Some("image/png")
    } else if b.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

async fn put_photo(State(db): State<Db>, Path(id): Path<i64>, body: Bytes) -> R<StatusCode> {
    if body.len() > MAX_PHOTO {
        return Err(err(StatusCode::PAYLOAD_TOO_LARGE, "photo larger than 5 MB"));
    }
    let mime = sniff(&body).ok_or_else(|| {
        err(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "photo must be png, jpeg or webp",
        )
    })?;
    let c = lock(&db);
    exists(&c, id)?;
    c.execute(
        "INSERT INTO photos(version_id,mime,bytes) VALUES(?1,?2,?3) ON CONFLICT(version_id) DO UPDATE SET mime=excluded.mime, bytes=excluded.bytes",
        params![id, mime, body.to_vec()],
    )?;
    touch(&c, id)?;
    Ok(StatusCode::NO_CONTENT)
}

fn photo_row(c: &Connection, id: i64) -> R<Option<(String, Vec<u8>)>> {
    exists(c, id)?;
    Ok(c.query_row(
        "SELECT mime,bytes FROM photos WHERE version_id=?1",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()?)
}

async fn get_photo(State(db): State<Db>, Path(id): Path<i64>) -> R<Response> {
    let c = lock(&db);
    let (m, b) = photo_row(&c, id)?.ok_or_else(|| err(StatusCode::NOT_FOUND, "no photo"))?;
    Ok((
        [
            (header::CONTENT_TYPE, m),
            (header::CACHE_CONTROL, "no-cache".to_string()),
        ],
        b,
    )
        .into_response())
}

async fn del_photo(State(db): State<Db>, Path(id): Path<i64>) -> R<StatusCode> {
    let c = lock(&db);
    exists(&c, id)?;
    c.execute("DELETE FROM photos WHERE version_id=?1", [id])?;
    touch(&c, id)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn export(State(db): State<Db>, Path(id): Path<i64>) -> R<Response> {
    let c = lock(&db);
    exists(&c, id)?;
    let zerr = |_| err(StatusCode::INTERNAL_SERVER_ERROR, "zip failed");
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let o = zip::write::SimpleFileOptions::default();
    let mut s = c.prepare("SELECT name,text FROM files WHERE version_id=?1 ORDER BY name")?;
    let rows: Vec<(String, String)> = s
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    for (n, t) in rows {
        z.start_file(format!("{n}.json"), o).map_err(zerr)?;
        z.write_all(t.as_bytes())
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "zip failed"))?;
    }
    if let Some((m, b)) = photo_row(&c, id)? {
        let ext = match m.as_str() {
            "image/png" => "png",
            "image/webp" => "webp",
            _ => "jpg",
        };
        z.start_file(format!("photo.{ext}"), o).map_err(zerr)?;
        z.write_all(&b)
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "zip failed"))?;
    }
    let bytes = z.finish().map_err(zerr)?.into_inner();
    Ok((
        [
            (header::CONTENT_TYPE, "application/zip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"cv-{id}.zip\""),
            ),
        ],
        bytes,
    )
        .into_response())
}
