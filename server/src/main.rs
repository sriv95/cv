//! cv-server: `cv-server` runs the server; `cv-server backup <path>` writes an online SQLite backup.
//! Env: CV_DB (/data/cv.db), CV_SEED (/seed), CV_DIST (dist), CV_ADDR (0.0.0.0:8095).
use std::path::PathBuf;

fn env(k: &str, d: &str) -> String {
    std::env::var(k).unwrap_or_else(|_| d.to_string())
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let db = PathBuf::from(env("CV_DB", "/data/cv.db"));
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("backup") {
        let Some(out) = args.get(2) else {
            eprintln!("usage: cv-server backup <path>");
            std::process::exit(2);
        };
        match cv_server::backup(&db, std::path::Path::new(out)) {
            Ok(()) => println!("backup written to {out}"),
            Err(e) => {
                eprintln!("backup failed: {e}");
                std::process::exit(1);
            }
        }
        return;
    }
    if args.get(1).map(String::as_str) == Some("healthcheck") {
        // Container healthcheck: FROM scratch has no curl. GET /healthz on the local port.
        use std::io::{Read, Write};
        let port = env("CV_ADDR", "0.0.0.0:8095");
        let port = port.rsplit(':').next().unwrap_or("8095").to_string();
        let ok = std::net::TcpStream::connect(format!("127.0.0.1:{port}"))
            .and_then(|mut c| {
                c.set_read_timeout(Some(std::time::Duration::from_secs(3)))?;
                c.write_all(b"GET /healthz HTTP/1.0\r\nHost: localhost\r\n\r\n")?;
                let mut r = String::new();
                c.read_to_string(&mut r)?;
                Ok(r.starts_with("HTTP/1.0 200") || r.starts_with("HTTP/1.1 200"))
            })
            .unwrap_or(false);
        std::process::exit(if ok { 0 } else { 1 });
    }
    let seed = PathBuf::from(env("CV_SEED", "/seed"));
    let dist = PathBuf::from(env("CV_DIST", "dist"));
    let addr = env("CV_ADDR", "0.0.0.0:8095");
    let conn = cv_server::open_db(&db).expect("open db");
    match cv_server::seed_if_empty(&conn, &seed) {
        Ok(true) => eprintln!("seeded version main from {}", seed.display()),
        Ok(false) => {}
        Err(e) => eprintln!("seed import failed: {e}"),
    }
    let app = cv_server::app(conn, Some(dist));
    let l = tokio::net::TcpListener::bind(&addr).await.expect("bind");
    eprintln!("listening on {addr}");
    axum::serve(l, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .expect("serve");
}
