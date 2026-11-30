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
