//! Early test builds used a profile next to the executable. Read
//! only the companion's origin through WebView2, without opening the original
//! profile, merging databases, or importing cookies, caches or other origins.
use crate::{Event, Paths, settings::Settings};
use anyhow::{Context, Result, ensure};
use std::{
    collections::BTreeMap,
    env,
    fs::{self, OpenOptions},
    io::Write,
    os::windows::fs::OpenOptionsExt,
    path::{Path, PathBuf},
    sync::mpsc,
    time::{Duration, Instant},
};
use tao::{event_loop::EventLoopWindowTarget, window::WindowBuilder};
use windows_sys::Win32::UI::WindowsAndMessaging::*;
use wry::{WebContext, WebViewBuilder, http::Response};

const STORAGE: &str = "EBWebView/Default/Local Storage/leveldb";
const RECEIPT: &str = "migration-v021.txt";
type Values = BTreeMap<String, String>;

pub fn home() -> Result<PathBuf> {
    if let Some(custom) = env::var_os("GUCIA_HOME") {
        return Ok(custom.into());
    }
    Ok(
        PathBuf::from(env::var_os("LOCALAPPDATA").context("无法确定 Windows 用户数据目录")?)
            .join("GuciaLibrary/Companion"),
    )
}

pub fn legacy(dir: &Path) -> Option<PathBuf> {
    let adjacent = dir.join("local/rust");
    let parent = dir.parent().map(|p| p.join("local/rust"));
    std::iter::once(adjacent).chain(parent).find(|folder| {
        folder.join("settings.json").is_file()
            && (folder
                .join("webview")
                .join(STORAGE)
                .join("CURRENT")
                .is_file()
                || folder.join("initial-map.json").is_file())
    })
}

pub fn write_atomic(path: &Path, data: &[u8]) -> Result<()> {
    let mut file = tempfile::NamedTempFile::new_in(path.parent().context("配置目录无效")?)?;
    file.write_all(data)?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}

fn snapshot(source: &Path, target: &Path) -> Result<()> {
    fs::create_dir_all(target)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let name = entry.file_name();
        if !entry.file_type()?.is_file()
            || matches!(name.to_str(), Some("LOCK" | "LOG" | "LOG.old"))
        {
            continue;
        }
        fs::copy(entry.path(), target.join(name))?;
    }
    ensure!(target.join("CURRENT").is_file(), "旧存档快照不完整");
    Ok(())
}

fn allowed(name: &str) -> bool {
    name.starts_with("game_map_") || name.starts_with("sp_") || name == "silver_follow_zoom"
}

// Read a disposable copy on a hidden window. Do not load the actual website,
// which might initialize empty progress before the migration is checked.
fn read_storage(source: &Path, target: &EventLoopWindowTarget<Event>) -> Result<Values> {
    let temp = tempfile::Builder::new().prefix("gucia-import-").tempdir()?;
    snapshot(source, &temp.path().join(STORAGE))?;
    let window = WindowBuilder::new()
        .with_visible(false)
        .with_focused(false)
        .build(target)?;
    let mut ctx = WebContext::new(Some(temp.path().to_owned()));
    let (tx, rx) = mpsc::channel();
    let page = r#"<!doctype html><meta charset="utf-8"><script>
      try {
        const items = Object.entries(localStorage).filter(([k]) => /^(game_map_|sp_|silver_follow_zoom$)/.test(k));
        window.ipc.postMessage(JSON.stringify(Object.fromEntries(items)));
      } catch (_) { window.ipc.postMessage('null'); }
    </script>"#;
    let _view = WebViewBuilder::new_with_web_context(&mut ctx)
        .with_custom_protocol("gucia".into(), move |_, _| {
            Response::builder()
                .header("Content-Type", "text/html; charset=utf-8")
                .body(page.as_bytes().into())
                .unwrap()
        })
        .with_url("gucia://localhost/migration.html")
        .with_ipc_handler(move |msg| {
            let _ = tx.send(msg.body().to_owned());
        })
        .build(&window)?;
    let start = Instant::now();
    loop {
        if let Ok(data) = rx.try_recv() {
            let mut values: Values = serde_json::from_str(&data).context("读取旧版地图进度失败")?;
            values.retain(|k, _| allowed(k));
            ensure!(
                !values.is_empty(),
                "未读到旧版随行地图记录，请确认旧版已退出"
            );
            return Ok(values);
        }
        ensure!(
            start.elapsed() < Duration::from_secs(15),
            "读取旧版进度超时"
        );
        // WebView2 callbacks are dispatched on this thread, before Tao's loop starts.
        unsafe {
            let mut msg = MSG::default();
            if PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                ensure!(msg.message != WM_QUIT, "迁移已取消");
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            } else {
                std::thread::sleep(Duration::from_millis(6));
            }
        }
    }
}

#[derive(PartialEq, Debug)]
enum Outcome {
    Imported,
    Existing,
    Done,
}

fn import(old: &Path, dest: &Path, read: impl FnOnce(&Path) -> Result<Values>) -> Result<Outcome> {
    let receipt = dest.join(RECEIPT);
    if receipt.exists() || old == dest {
        return Ok(Outcome::Done);
    }
    if dest.join("settings.json").exists()
        || dest.join("initial-map.json").exists()
        || dest.join("webview").join(STORAGE).join("CURRENT").exists()
    {
        write_atomic(&receipt, b"kept-existing")?;
        return Ok(Outcome::Existing);
    }
    let lock = old.join("app.lock");
    let _guard = if lock.exists() {
        Some(
            OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(lock)
                .context("请先完整退出旧版随行地图，再重新启动新版")?,
        )
    } else {
        None
    };
    let settings = Settings::read(old)?;
    let storage = old.join("webview").join(STORAGE);
    let mut values = if storage.join("CURRENT").is_file() {
        read(&storage)?
    } else {
        serde_json::from_slice(&fs::read(old.join("initial-map.json"))?)?
    };
    values.retain(|k, _| allowed(k));
    ensure!(!values.is_empty(), "未找到可迁移的地图记录");
    write_atomic(
        &dest.join("initial-map.json"),
        &serde_json::to_vec(&values)?,
    )?;
    settings.save(dest)?;
    write_atomic(&receipt, b"imported")?;
    Ok(Outcome::Imported)
}

pub fn migrate(paths: &Paths, target: &EventLoopWindowTarget<Event>) -> Result<()> {
    if paths.demo || env::var_os("GUCIA_HOME").is_some() || paths.home.join(RECEIPT).exists() {
        return Ok(());
    }
    let exe = env::current_exe()?;
    let Some(old) = exe.parent().and_then(legacy) else {
        return Ok(());
    };
    let outcome = import(&old, &paths.home, |db| read_storage(db, target))
        .context("旧版进度迁移未完成，原文件已保留")?;
    if outcome == Outcome::Existing {
        crate::windows::message(
            "检测到两份随行地图进度，已保留当前用户目录的存档。要合并旧进度，请在旧版导出 JSON，再通过地图「设置 → 进度管理」导入。",
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tao::{event_loop::EventLoopBuilder, platform::windows::EventLoopBuilderExtWindows};

    fn fixture(old: &Path) {
        fs::create_dir_all(old).unwrap();
        let mut prefs = Settings::default();
        prefs.preferences.keys.peek = "Ctrl+Shift+Q".into();
        prefs.save(old).unwrap();
        fs::write(
            old.join("initial-map.json"),
            br#"{"sp_theme":"night","game_map_progress_region_v1":"[1]","other":"ignore"}"#,
        )
        .unwrap();
    }

    #[test]
    fn migration_keeps_source_and_never_replaces_new_progress() {
        let old = tempfile::tempdir().unwrap();
        let home = tempfile::tempdir().unwrap();
        let original = old.path().join("local/rust");
        fixture(&original);
        assert_eq!(legacy(old.path()).unwrap(), original);
        let saved = fs::read(original.join("initial-map.json")).unwrap();
        assert_eq!(
            import(&original, home.path(), |_| unreachable!()).unwrap(),
            Outcome::Imported
        );
        let values: Values =
            serde_json::from_slice(&fs::read(home.path().join("initial-map.json")).unwrap())
                .unwrap();
        assert_eq!(values.len(), 2);
        assert_eq!(
            Settings::read(home.path()).unwrap().preferences.keys.peek,
            "Ctrl+Shift+Q"
        );
        assert_eq!(fs::read(original.join("initial-map.json")).unwrap(), saved);
        assert_eq!(
            import(&original, home.path(), |_| unreachable!()).unwrap(),
            Outcome::Done
        );
        let existing = tempfile::tempdir().unwrap();
        Settings::default().save(existing.path()).unwrap();
        assert_eq!(
            import(&original, existing.path(), |_| unreachable!()).unwrap(),
            Outcome::Existing
        );
        assert_eq!(
            Settings::read(existing.path())
                .unwrap()
                .preferences
                .keys
                .peek,
            "\x60"
        );
        assert!(!existing.path().join("initial-map.json").exists());
    }

    #[test]
    fn active_or_unreadable_source_never_creates_empty_migration() {
        let old = tempfile::tempdir().unwrap();
        let home = tempfile::tempdir().unwrap();
        fixture(old.path());
        let lock = OpenOptions::new()
            .write(true)
            .create_new(true)
            .share_mode(1)
            .open(old.path().join("app.lock"))
            .unwrap();
        assert!(import(old.path(), home.path(), |_| unreachable!()).is_err());
        drop(lock);
        let db = old.path().join("webview").join(STORAGE);
        fs::create_dir_all(&db).unwrap();
        fs::write(db.join("CURRENT"), "missing").unwrap();
        assert!(import(old.path(), home.path(), |_| anyhow::bail!("unreadable")).is_err());
        assert_eq!(fs::read_dir(home.path()).unwrap().count(), 0);
    }

    #[test]
    #[ignore = "run the real migration and initialization on a disposable WebView2 profile"]
    fn migrate_profile_into_map() {
        use crate::shell::{Command, Host, Page};
        use tao::{
            event::Event as Native, event_loop::ControlFlow,
            platform::run_return::EventLoopExtRunReturn,
        };
        let source =
            PathBuf::from(env::var_os("GUCIA_VERIFY_PROFILE").expect("provide a snapshot"));
        let mut events = EventLoopBuilder::<Event>::with_user_event()
            .with_any_thread(true)
            .build();
        let dest = tempfile::tempdir().unwrap();
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let outcome = import(&source, dest.path(), |db| read_storage(db, &events)).unwrap();
        assert_eq!(outcome, Outcome::Imported);
        let seed: Values =
            serde_json::from_slice(&fs::read(dest.path().join("initial-map.json")).unwrap())
                .unwrap();
        let mut host = Host::for_test(root, dest.path(), false, events.create_proxy()).unwrap();
        let view = host
            .view(
                &events,
                Page::Map,
                crate::settings::Bounds {
                    x: -15000,
                    y: -15000,
                    width: 1300,
                    height: 860,
                },
                None,
            )
            .unwrap();
        let mut seeded = false;
        let mut synced = false;
        let (tx, rx) = mpsc::channel();
        let start = Instant::now();
        events.run_return(|event, _, flow| {
            *flow = ControlFlow::WaitUntil(Instant::now()+Duration::from_millis(30));
            match event {
                Native::UserEvent(Event::Ui(Command::Seeded)) => seeded = true,
                Native::UserEvent(Event::Ui(Command::Sync{..})) if !synced => {
                    synced = true;
                    let sender = tx.clone();
                    view.web.evaluate_script_with_callback(
                        "Object.fromEntries(Object.entries(localStorage).filter(([name])=>name.startsWith('game_map_')))",
                        move |data| { let _=sender.send(data); }).unwrap();
                }
                Native::MainEventsCleared => {
                    if let Ok(data) = rx.try_recv() {
                        let result: Values = serde_json::from_str(&data).unwrap();
                        for key in ["game_map_progress_region_v1","game_map_notes_region_v1","game_map_item_visibility"] {
                            assert!(seed.get(key) == result.get(key), "value changed for {key}");
                        }
                        *flow = ControlFlow::Exit;
                    } else if start.elapsed() > Duration::from_secs(20) {
                        panic!("map migration did not complete");
                    }
                }
                _ => ()
            }
        });
        assert!(seeded && synced, "map must acknowledge the imported seed");
    }

    #[test]
    #[ignore = "verify an offline copy of the companion's own storage, without printing saves"]
    fn verify_offline_snapshot() {
        let source =
            PathBuf::from(env::var_os("GUCIA_VERIFY_PROFILE").expect("provide a test profile"));
        let event_loop = EventLoopBuilder::<Event>::with_user_event()
            .with_any_thread(true)
            .build();
        let values = read_storage(&source.join("webview").join(STORAGE), &event_loop).unwrap();
        let records: serde_json::Value =
            serde_json::from_str(&values["game_map_progress_region_v1"]).unwrap();
        let n = match &records {
            serde_json::Value::Object(obj) => obj.len(),
            serde_json::Value::Array(arr) => arr.len(),
            _ => panic!("Unexpected progress format"),
        };
        println!(
            "profile readable: {} allowed keys; {} top-level progress entries",
            values.len(),
            n
        );
        if let Some(other) = env::var_os("GUCIA_COMPARE_PROFILE") {
            let other = PathBuf::from(other);
            let migrated = read_storage(&other.join("webview").join(STORAGE), &event_loop).unwrap();
            for key in [
                "game_map_progress_region_v1",
                "game_map_notes_region_v1",
                "game_map_item_visibility",
            ] {
                assert!(values.get(key) == migrated.get(key), "mismatch for {key}");
            }
            println!("progress, notes and filters match");
        }
    }
}
