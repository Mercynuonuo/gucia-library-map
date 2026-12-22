//! Keep the WebView on its existing local origin. Only missing media from
//! a managed release can leave this process. Coalesce requests for the same
//! file (e.g. map preview + game card) and bound concurrent cache misses.
use crate::{Paths, assets};
use anyhow::Result;
use percent_encoding::percent_decode_str;
use std::{
    collections::HashMap,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex, mpsc},
    thread,
};
use wry::{RequestAsyncResponder, http::Request};

pub fn managed(home: &Path, map: &Path) -> bool {
    map.join(".gucia-web.json").is_file()
        && map.canonicalize().is_ok_and(|actual| {
            home.join("maps")
                .canonicalize()
                .is_ok_and(|root| actual.parent() == Some(&root))
        })
}

fn media_path(url: &str) -> Option<String> {
    let name = percent_decode_str(url.strip_prefix('/')?)
        .decode_utf8()
        .ok()?;
    let kind = ["assets/screenshots/", "assets/audio/", "assets/intro/"];
    if !kind.iter().any(|prefix| name.starts_with(prefix))
        || name.len() > 512
        || name.contains(['\\', ':', '\0'])
        || name.split('/').any(|v| v.is_empty() || v.starts_with('.'))
        || !matches!(
            Path::new(name.as_ref()).extension()?.to_str()?,
            "webp" | "png" | "mp3" | "mp4"
        )
    {
        return None;
    }
    Some(name.into_owned())
}

type Pending = HashMap<String, Vec<(Request<Vec<u8>>, RequestAsyncResponder)>>;

struct Media {
    pending: Arc<Mutex<Pending>>,
    sender: mpsc::SyncSender<String>,
}

impl Media {
    fn new(paths: &Paths, map: &Path) -> Self {
        let pending = Arc::new(Mutex::new(Pending::new()));
        let (sender, queue) = mpsc::sync_channel::<String>(24);
        let queue = Arc::new(Mutex::new(queue));
        for _ in 0..3 {
            let queue = queue.clone();
            let pending = pending.clone();
            let (python, cwd, map) = (paths.python(), paths.desktop.clone(), map.to_owned());
            thread::spawn(move || {
                loop {
                    let next = queue.lock().unwrap().recv();
                    let Ok(name) = next else { break };
                    if !map.join(&name).is_file() {
                        let _ = Command::new(&python)
                            .current_dir(&cwd)
                            .args(["-I", "-B", "-X", "utf8", "worker/updates.py", "media"])
                            .arg(&map)
                            .arg(&name)
                            .creation_flags(0x0800_0000)
                            .stdin(Stdio::null())
                            .stdout(Stdio::null())
                            .stderr(Stdio::null())
                            .status();
                    }
                    let batch = pending.lock().unwrap().remove(&name).unwrap_or_default();
                    for (req, reply) in batch {
                        reply.respond(assets::serve(&map, req));
                    }
                }
            });
        }
        Self { pending, sender }
    }
}

pub struct Source {
    root: PathBuf,
    media: Option<Media>,
}

impl Source {
    pub fn new(paths: &Paths, map: &Path) -> Result<Self> {
        let root = map.canonicalize()?;
        let media = (!paths.demo && managed(&paths.home, &root)).then(|| Media::new(paths, &root));
        Ok(Self { root, media })
    }

    pub fn serve(&self, request: Request<Vec<u8>>, reply: RequestAsyncResponder) {
        if let Some(media) = &self.media
            && let Some(name) = media_path(request.uri().path())
            && !self.root.join(&name).is_file()
        {
            let mut pending = media.pending.lock().unwrap();
            if let Some(batch) = pending.get_mut(&name) {
                batch.push((request, reply));
                return;
            }
            if media.sender.try_send(name.clone()).is_ok() {
                pending.insert(name, vec![(request, reply)]);
                return;
            }
        }
        reply.respond(assets::serve(&self.root, request));
    }
}

#[test]
fn only_deferred_media_is_downloadable() {
    assert_eq!(
        media_path("/assets/screenshots/First%20Crown/LP0910.webp").as_deref(),
        Some("assets/screenshots/First Crown/LP0910.webp")
    );
    for url in [
        "/assets/map.webp",
        "/assets/intro/../index.html",
        "/assets/audio/x.js",
        "/assets/screenshots/%2e%2e/a.webp",
        "/assets/intro/c%3atemp.mp4",
        "//host/file.png",
    ] {
        assert!(media_path(url).is_none());
    }
}
