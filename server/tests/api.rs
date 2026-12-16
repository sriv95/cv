use axum::{
    body::Body,
    http::{Request, StatusCode},
    Router,
};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tower::ServiceExt;

fn example() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../data.example")
}
fn tmp(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("cv-server-test-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}
fn seeded(tag: &str) -> (Router, PathBuf) {
    let d = tmp(tag);
    let c = cv_server::open_db(&d.join("cv.db")).unwrap();
    assert!(cv_server::seed_if_empty(&c, &example()).unwrap());
    (cv_server::app(c, None), d)
}
async fn call(app: &Router, m: &str, uri: &str, body: Vec<u8>, ct: &str) -> (StatusCode, Vec<u8>) {
    let r = Request::builder()
        .method(m)
        .uri(uri)
        .header("content-type", ct)
        .body(Body::from(body))
        .unwrap();
    let res = app.clone().oneshot(r).await.unwrap();
    let s = res.status();
    (
        s,
        res.into_body().collect().await.unwrap().to_bytes().to_vec(),
    )
}
async fn js(app: &Router, m: &str, uri: &str, v: Value) -> (StatusCode, Value) {
    let (s, b) = call(app, m, uri, v.to_string().into_bytes(), "application/json").await;
    (s, serde_json::from_slice(&b).unwrap_or(Value::Null))
}
const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 1, 2, 3, 4, 5, 6, 7, 8, 9];

#[tokio::test]
async fn seed_imports_once_and_serves_files() {
    let (app, d) = seeded("seed");
    let (s, v) = js(&app, "GET", "/api/versions", json!(null)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v.as_array().unwrap().len(), 1);
    assert_eq!(v[0]["name"], "main");
    let id = v[0]["id"].as_i64().unwrap();
    let (_, v) = js(&app, "GET", &format!("/api/versions/{id}"), json!(null)).await;
    assert_eq!(v["files"].as_object().unwrap().len(), 7);
    // seed converts YAML to JSON: files come back as JSON values, equal to the parsed YAML
    let want: Value = serde_json::to_value(
        serde_saphyr::from_str::<Value>(
            &std::fs::read_to_string(example().join("header.yaml")).unwrap(),
        )
        .unwrap(),
    )
    .unwrap();
    assert!(v["files"]["header"].is_object());
    assert_eq!(v["files"]["header"], want);
    let c0 = cv_server::open_db(&d.join("cv.db")).unwrap();
    let raw: Vec<String> = c0
        .prepare("SELECT text FROM files")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    assert!(raw.iter().all(|t| serde_json::from_str::<Value>(t).is_ok()));
    assert_eq!(v["layout"], json!({}));
    // second seed is a no-op
    let c = cv_server::open_db(&d.join("cv.db")).unwrap();
    assert!(!cv_server::seed_if_empty(&c, &example()).unwrap());
    let (s, b) = call(&app, "GET", "/healthz", vec![], "text/plain").await;
    assert_eq!((s, b.as_slice()), (StatusCode::OK, &b"ok"[..]));
}

#[tokio::test]
async fn seed_imports_photo_named_in_header() {
    let d = tmp("seedphoto");
    let seed = d.join("seed");
    std::fs::create_dir_all(&seed).unwrap();
    std::fs::write(seed.join("header.yaml"), "name: A\nphoto: me.png\n").unwrap();
    std::fs::write(seed.join("me.png"), PNG).unwrap();
    let c = cv_server::open_db(&d.join("cv.db")).unwrap();
    assert!(cv_server::seed_if_empty(&c, &seed).unwrap());
    let app = cv_server::app(c, None);
    let (s, b) = call(&app, "GET", "/api/versions/1/photo", vec![], "x").await;
    assert_eq!((s, b.as_slice()), (StatusCode::OK, PNG));
}

#[tokio::test]
async fn round_trip_create_copy_save_rename_delete() {
    let (app, _d) = seeded("rt");
    let (s, v) = js(
        &app,
        "POST",
        "/api/versions",
        json!({"name": "second", "from": 1}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let id2 = v["id"].as_i64().unwrap();
    // duplicate name, bad name, unknown source
    assert_eq!(
        js(
            &app,
            "POST",
            "/api/versions",
            json!({"name": "second", "from": 1})
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        js(
            &app,
            "POST",
            "/api/versions",
            json!({"name": "  ", "from": 1})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        js(
            &app,
            "POST",
            "/api/versions",
            json!({"name": "x", "from": 99})
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    // save a file in copy only
    let (s, _) = call(
        &app,
        "PUT",
        &format!("/api/versions/{id2}/files/skills"),
        b"{\"items\":[],\"x\":1}".to_vec(),
        "application/json",
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (_, a) = js(&app, "GET", "/api/versions/1", json!(null)).await;
    let (_, b) = js(&app, "GET", &format!("/api/versions/{id2}"), json!(null)).await;
    assert_eq!(b["files"]["skills"], json!({"items": [], "x": 1}));
    assert_ne!(a["files"]["skills"], b["files"]["skills"]);
    // layout
    let l = json!({"preset": "x", "order": ["a", "b"], "photo": {"on": true}});
    assert_eq!(
        js(
            &app,
            "PUT",
            &format!("/api/versions/{id2}/layout"),
            l.clone()
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    let (_, b) = js(&app, "GET", &format!("/api/versions/{id2}"), json!(null)).await;
    assert_eq!(b["layout"], l);
    // copy of a version with layout keeps layout
    let (_, v) = js(
        &app,
        "POST",
        "/api/versions",
        json!({"name": "third", "from": id2}),
    )
    .await;
    let id3 = v["id"].as_i64().unwrap();
    let (_, c) = js(&app, "GET", &format!("/api/versions/{id3}"), json!(null)).await;
    assert_eq!(c["layout"], l);
    // rename
    assert_eq!(
        js(
            &app,
            "PATCH",
            &format!("/api/versions/{id3}"),
            json!({"name": "renamed"})
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        js(
            &app,
            "PATCH",
            &format!("/api/versions/{id3}"),
            json!({"name": "main"})
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    let (_, list) = js(&app, "GET", "/api/versions", json!(null)).await;
    assert!(list
        .as_array()
        .unwrap()
        .iter()
        .any(|x| x["name"] == "renamed"));
    // delete down to one: last is refused
    for id in [id3, id2] {
        let (s, _) = call(&app, "DELETE", &format!("/api/versions/{id}"), vec![], "x").await;
        assert_eq!(s, StatusCode::NO_CONTENT);
    }
    let (s, _) = call(&app, "DELETE", "/api/versions/1", vec![], "x").await;
    assert_eq!(s, StatusCode::CONFLICT);
    let (s, _) = call(&app, "DELETE", "/api/versions/42", vec![], "x").await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(
        js(&app, "GET", "/api/versions", json!(null))
            .await
            .1
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[tokio::test]
async fn validation_rules() {
    let (app, _d) = seeded("val");
    let put = |p: &str| format!("/api/versions/1/{p}");
    let (s, _) = call(
        &app,
        "PUT",
        &put("files/nope"),
        b"{}".to_vec(),
        "application/json",
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = call(
        &app,
        "PUT",
        &put("files/header"),
        vec![b'a'; 1024 * 1024 + 1],
        "application/json",
    )
    .await;
    assert_eq!(s, StatusCode::PAYLOAD_TOO_LARGE);
    let (s, _) = call(
        &app,
        "PUT",
        &put("files/header"),
        vec![0xff, 0xfe],
        "application/json",
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = call(
        &app,
        "PUT",
        "/api/versions/9/files/header",
        b"{}".to_vec(),
        "application/json",
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    // invalid JSON (e.g. YAML) and wrong content type are rejected, stored text unchanged
    let (_, before) = js(&app, "GET", "/api/versions/1", json!(null)).await;
    let (s, _) = call(
        &app,
        "PUT",
        &put("files/header"),
        b"name: A\n".to_vec(),
        "application/json",
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = call(
        &app,
        "PUT",
        &put("files/header"),
        b"{}".to_vec(),
        "text/plain",
    )
    .await;
    assert_eq!(s, StatusCode::UNSUPPORTED_MEDIA_TYPE);
    let (_, after) = js(&app, "GET", "/api/versions/1", json!(null)).await;
    assert_eq!(before, after);
    let (s, _) = call(
        &app,
        "PUT",
        &put("layout"),
        b"not json".to_vec(),
        "application/json",
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = call(
        &app,
        "PUT",
        &put("layout"),
        b"[1]".to_vec(),
        "application/json",
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = call(
        &app,
        "PUT",
        &put("photo"),
        b"GIF89a....".to_vec(),
        "image/gif",
    )
    .await;
    assert_eq!(s, StatusCode::UNSUPPORTED_MEDIA_TYPE);
    let mut big = PNG.to_vec();
    big.resize(5 * 1024 * 1024 + 1, 0);
    let (s, _) = call(&app, "PUT", &put("photo"), big, "image/png").await;
    assert_eq!(s, StatusCode::PAYLOAD_TOO_LARGE);
    let (s, _) = call(&app, "GET", &put("photo"), vec![], "x").await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn photo_and_export() {
    let (app, _d) = seeded("photo");
    let (s, _) = call(
        &app,
        "PUT",
        "/api/versions/1/photo",
        PNG.to_vec(),
        "image/png",
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (_, v) = js(&app, "GET", "/api/versions/1", json!(null)).await;
    assert_eq!(v["hasPhoto"], true);
    let (s, b) = call(&app, "GET", "/api/versions/1/photo", vec![], "x").await;
    assert_eq!((s, b.as_slice()), (StatusCode::OK, PNG));
    // copy carries the photo
    let (_, c) = js(
        &app,
        "POST",
        "/api/versions",
        json!({"name": "c", "from": 1}),
    )
    .await;
    let id2 = c["id"].as_i64().unwrap();
    let (s, b) = call(
        &app,
        "GET",
        &format!("/api/versions/{id2}/photo"),
        vec![],
        "x",
    )
    .await;
    assert_eq!((s, b.as_slice()), (StatusCode::OK, PNG));
    // export zip: 7 json + photo
    let (s, z) = call(&app, "GET", "/api/versions/1/export", vec![], "x").await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(&z[0..2], b"PK");
    let text = String::from_utf8_lossy(&z);
    for n in cv_server::FILE_NAMES {
        assert!(text.contains(&format!("{n}.json")), "missing {n}.json");
    }
    assert!(text.contains("photo.png"));
    // delete photo
    assert_eq!(
        call(&app, "DELETE", "/api/versions/1/photo", vec![], "x")
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        call(&app, "GET", "/api/versions/1/photo", vec![], "x")
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn backup_and_static() {
    let (_app, d) = seeded("bk");
    let out = d.join("b.db");
    cv_server::backup(&d.join("cv.db"), &out).unwrap();
    let c = cv_server::open_db(&out).unwrap();
    let n: i64 = c
        .query_row("SELECT count(*) FROM files", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 7);
    assert!(cv_server::backup(&d.join("cv.db"), &out).is_err());
    // static serving
    let dist = d.join("dist");
    std::fs::create_dir_all(&dist).unwrap();
    std::fs::write(dist.join("index.html"), "<html>cv</html>").unwrap();
    let app = cv_server::app(cv_server::open_db(&d.join("cv.db")).unwrap(), Some(dist));
    let (s, b) = call(&app, "GET", "/", vec![], "x").await;
    assert_eq!((s, b.as_slice()), (StatusCode::OK, &b"<html>cv</html>"[..]));
    assert_eq!(
        call(&app, "GET", "/healthz", vec![], "x").await.0,
        StatusCode::OK
    );
}

#[tokio::test]
async fn serves_under_cv_prefix_and_stripped() {
    let d = tmp("prefix");
    let dist = d.join("dist");
    std::fs::create_dir_all(dist.join("assets")).unwrap();
    std::fs::write(dist.join("index.html"), "<html>cv</html>").unwrap();
    std::fs::write(dist.join("assets/app.js"), "console.log(1)").unwrap();
    let c = cv_server::open_db(&d.join("cv.db")).unwrap();
    assert!(cv_server::seed_if_empty(&c, &example()).unwrap());
    let app = cv_server::app(c, Some(dist));
    let get = |uri: &'static str| {
        let app = app.clone();
        async move {
            let r = Request::builder().uri(uri).body(Body::empty()).unwrap();
            let res = app.oneshot(r).await.unwrap();
            let s = res.status();
            let ct = res
                .headers()
                .get("content-type")
                .map(|v| v.to_str().unwrap().to_string())
                .unwrap_or_default();
            (
                s,
                ct,
                res.into_body().collect().await.unwrap().to_bytes().to_vec(),
            )
        }
    };
    for p in ["/cv/healthz", "/healthz"] {
        assert_eq!(get(p).await.0, StatusCode::OK, "{p}");
    }
    for p in ["/cv/api/versions", "/api/versions"] {
        let (s, ct, b) = get(p).await;
        assert_eq!(s, StatusCode::OK, "{p}");
        assert!(ct.starts_with("application/json"), "{p} {ct}");
        assert_eq!(
            serde_json::from_slice::<Value>(&b)
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }
    for p in ["/cv/assets/app.js", "/assets/app.js"] {
        let (s, ct, b) = get(p).await;
        assert_eq!(s, StatusCode::OK, "{p}");
        assert!(ct.contains("javascript"), "{p} {ct}");
        assert_eq!(b, b"console.log(1)");
    }
    for p in ["/cv/", "/cv", "/", "/cv/some/route"] {
        let (s, ct, b) = get(p).await;
        assert_eq!(
            (s, b.as_slice()),
            (StatusCode::OK, &b"<html>cv</html>"[..]),
            "{p}"
        );
        assert!(ct.starts_with("text/html"), "{p} {ct}");
    }
}

const YAML_ROW: &str = "name: Alex\nitems:\n  - id: a\n    text: \"hi: there\"\n  - id: b\n";

#[tokio::test]
async fn migration_converts_yaml_rows_once_and_is_idempotent() {
    let d = tmp("mig");
    let path = d.join("cv.db");
    {
        // an old DB: schema, user_version 0, one YAML row and one already-JSON row
        let c = rusqlite::Connection::open(&path).unwrap();
        c.execute_batch(
            "CREATE TABLE versions(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
               created_at TEXT NOT NULL DEFAULT 'x', updated_at TEXT NOT NULL DEFAULT 'x');
             CREATE TABLE files(version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
               name TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY(version_id, name));
             INSERT INTO versions(name) VALUES('main');",
        )
        .unwrap();
        c.execute("INSERT INTO files VALUES(1,'header',?1)", [YAML_ROW])
            .unwrap();
        c.execute(
            "INSERT INTO files VALUES(1,'skills',?1)",
            [r#"{"items":[]}"#],
        )
        .unwrap();
    }
    let want = json!({"name": "Alex", "items": [{"id": "a", "text": "hi: there"}, {"id": "b"}]});
    let c = cv_server::open_db(&path).unwrap();
    let t: String = c
        .query_row("SELECT text FROM files WHERE name='header'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(serde_json::from_str::<Value>(&t).unwrap(), want);
    let k: String = c
        .query_row("SELECT text FROM files WHERE name='skills'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(k, r#"{"items":[]}"#);
    let uv: i64 = c
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    assert_eq!(uv, 1);
    drop(c);
    // second open: nothing changes (byte-identical rows)
    let c = cv_server::open_db(&path).unwrap();
    let t2: String = c
        .query_row("SELECT text FROM files WHERE name='header'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(t, t2);
    // a later bad row is left alone: the migration does not run again
    c.execute("UPDATE files SET text='a: [' WHERE name='skills'", [])
        .unwrap();
    drop(c);
    assert!(cv_server::open_db(&path).is_ok());
}

#[tokio::test]
async fn migration_failure_rolls_back_everything() {
    let d = tmp("migfail");
    let path = d.join("cv.db");
    {
        let c = cv_server::open_db(&path).unwrap();
        c.execute("PRAGMA user_version = 0", []).ok();
        c.execute_batch("PRAGMA user_version = 0; INSERT INTO versions(name) VALUES('main');")
            .unwrap();
        c.execute("INSERT INTO files VALUES(1,'header',?1)", [YAML_ROW])
            .unwrap();
        c.execute("INSERT INTO files VALUES(1,'skills',?1)", ["a: [unclosed"])
            .unwrap();
    }
    assert!(cv_server::open_db(&path).is_err());
    let c = rusqlite::Connection::open(&path).unwrap();
    let t: String = c
        .query_row("SELECT text FROM files WHERE name='header'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(t, YAML_ROW);
    let uv: i64 = c
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    assert_eq!(uv, 0);
}
