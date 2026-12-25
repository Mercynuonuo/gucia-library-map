//! Serve the checked-out map in WebView2 without binding a TCP port or copying assets.
use percent_encoding::percent_decode_str;
use std::{
    borrow::Cow,
    fs,
    path::{Path, PathBuf},
};
use wry::http::{Request, Response, header};

type Resource = Response<Cow<'static, [u8]>>;

fn public_file(root: &Path, url: &str) -> Option<(PathBuf, &'static str)> {
    let path = percent_decode_str(url.strip_prefix('/')?)
        .decode_utf8()
        .ok()?;
    // Windows accepts backslashes, drive prefixes and named streams too.
    if path.contains(['\\', ':', '\0'])
        || path.split('/').any(|s| s.is_empty() || s.starts_with('.'))
    {
        return None;
    }
    let asset = path.starts_with("assets/");
    let script = !path.contains('/') || path.starts_with("assets/vendor/");
    let mime = match Path::new(path.as_ref()).extension()?.to_str()? {
        "js" if script => "text/javascript; charset=utf-8",
        "css" if script => "text/css; charset=utf-8",
        "webp" if asset => "image/webp",
        "png" if asset => "image/png",
        "svg" if asset => "image/svg+xml",
        "mp3" if asset => "audio/mpeg",
        "mp4" if asset => "video/mp4",
        _ => return None,
    };
    let file = root.join(path.as_ref()).canonicalize().ok()?;
    let allowed = if asset {
        root.join("assets")
    } else {
        root.to_owned()
    };
    if !file.starts_with(allowed) || (!asset && file.parent() != Some(root)) {
        return None;
    }
    Some((file, mime))
}

fn missing() -> Resource {
    Response::builder()
        .status(404)
        .body(Cow::Owned(Vec::new()))
        .unwrap()
}

pub fn serve(root: &Path, request: Request<Vec<u8>>) -> Resource {
    let path = request.uri().path();
    let html = "text/html; charset=utf-8";
    let js = "text/javascript; charset=utf-8";
    let (mime, body): (&str, Cow<'static, [u8]>) = match path {
        "/desktop.html" => (html, Cow::Borrowed(include_bytes!("../ui/desktop.html"))),
        "/index.html" => {
            // Do not rewrite the author's HTML, even in memory.
            let Ok(bytes) = fs::read(root.join("index.html")) else {
                return missing();
            };
            (html, bytes.into())
        }
        "/pointer.css" => (
            "text/css; charset=utf-8",
            Cow::Borrowed(include_bytes!("../ui/pointer.css")),
        ),
        "/adapter.js" => (js, Cow::Borrowed(include_bytes!("../ui/adapter.js"))),
        "/card.html" => (html, Cow::Borrowed(include_bytes!("../ui/card.html"))),
        "/hud.html" => (html, Cow::Borrowed(include_bytes!("../ui/hud.html"))),
        "/hud.css" => (
            "text/css; charset=utf-8",
            Cow::Borrowed(include_bytes!("../ui/hud.css")),
        ),
        "/hud.js" => (js, Cow::Borrowed(include_bytes!("../ui/hud.js"))),
        "/mini-editor.js" => (js, Cow::Borrowed(include_bytes!("../ui/mini-editor.js"))),
        "/mini-editor.css" => (
            "text/css; charset=utf-8",
            Cow::Borrowed(include_bytes!("../ui/mini-editor.css")),
        ),
        "/display.js" => (js, Cow::Borrowed(include_bytes!("../ui/display.js"))),
        "/updates.js" => (js, Cow::Borrowed(include_bytes!("../ui/updates.js"))),
        "/program.js" => (js, Cow::Borrowed(include_bytes!("../ui/program.js"))),
        "/calibrate.html" => (html, Cow::Borrowed(include_bytes!("../ui/calibrate.html"))),
        "/companion.css" => (
            "text/css; charset=utf-8",
            Cow::Borrowed(include_bytes!("../ui/companion.css")),
        ),
        "/pointer.js" => (js, Cow::Borrowed(include_bytes!("../ui/pointer.js"))),
        "/keys.js" => (js, Cow::Borrowed(include_bytes!("../ui/keys.js"))),
        "/ui.js" => (js, Cow::Borrowed(include_bytes!("../ui/ui.js"))),
        "/card.js" => (js, Cow::Borrowed(include_bytes!("../ui/card.js"))),
        _ => {
            let Some((bytes, mime)) =
                public_file(root, path).and_then(|(file, mime)| Some((fs::read(file).ok()?, mime)))
            else {
                return missing();
            };
            (mime, bytes.into())
        }
    };
    const POLICY: &str = concat!(
        "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; ",
        "style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; ",
        "frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"
    );
    Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::CONTENT_SECURITY_POLICY, POLICY)
        .body(body)
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn serves_upstream_html_styles_and_scripts_byte_for_byte() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .canonicalize()
            .unwrap();
        for entry in root.read_dir().unwrap() {
            let path = entry.unwrap().path();
            let name = path.file_name().unwrap().to_str().unwrap();
            if name != "index.html" && !name.ends_with(".js") && !name.ends_with(".css") {
                continue;
            }
            let request = Request::builder()
                .uri(format!("gucia://localhost/{name}"))
                .body(vec![])
                .unwrap();
            let reply = serve(&root, request);
            assert_eq!(reply.status(), 200, "{name}");
            assert!(
                reply.body().as_ref() == fs::read(&path).unwrap(),
                "{name} must stay unchanged"
            );
        }
    }

    #[test]
    fn allows_public_map_files_only() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .canonicalize()
            .unwrap();
        for url in [
            "/main.js",
            "/assets/map.webp",
            "/assets/screenshots/First%20Crown/LP0910.webp",
        ] {
            assert!(public_file(&root, url).is_some(), "{url}");
        }
        for url in [
            "/desktop/ui/ui.js",
            "/.git/config",
            "/assets/%2e%2e/main.js",
            "/assets/foo%5c..%5cmain.js",
            "/assets/C%3A/foo.png",
            "/desktop/local/settings.json",
            "/README.md",
            "//main.js",
        ] {
            assert!(public_file(&root, url).is_none(), "{url}");
        }
    }
}
