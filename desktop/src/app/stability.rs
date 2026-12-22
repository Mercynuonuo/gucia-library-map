//! One disposable event loop, never connected to a live client. The first
//! worker exits; the second stops replying. The replacements use real images.
use super::*;
use std::{fs, path::Path};
use tao::{
    event::Event as Native,
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::{run_return::EventLoopExtRunReturn, windows::EventLoopBuilderExtWindows},
};

fn copy_map(root: &Path, dest: &Path) {
    fn copy(src: &Path, dst: &Path) {
        fs::create_dir_all(dst).unwrap();
        for file in fs::read_dir(src).unwrap() {
            let file = file.unwrap();
            let target = dst.join(file.file_name());
            if file.file_type().unwrap().is_dir() {
                copy(&file.path(), &target);
            } else {
                fs::copy(file.path(), target).unwrap();
            }
        }
    }
    fs::create_dir_all(dest.join("assets/screenshots/First Crown")).unwrap();
    for file in fs::read_dir(root).unwrap() {
        let f = file.unwrap();
        if f.path()
            .extension()
            .is_some_and(|ext| ["js", "css", "html"].iter().any(|v| ext == *v))
        {
            fs::copy(f.path(), dest.join(f.file_name())).unwrap();
        }
    }
    for dir in ["assets/vendor", "assets/icons"] {
        copy(&root.join(dir), &dest.join(dir));
    }
    fs::copy(root.join("assets/map.webp"), dest.join("assets/map.webp")).unwrap();
    fs::copy(
        root.join("assets/screenshots/First Crown/LP0906.webp"),
        dest.join("assets/screenshots/First Crown/LP0910.webp"),
    )
    .unwrap();
    fs::write(dest.join("folder-probe.js"), "second-folder").unwrap();
}

#[test]
#[ignore = "isolated Windows / WebView2 integration test with child-process faults"]
fn recovers_and_changes_map() {
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR"));
    let source = desktop.parent().unwrap();
    let temp = tempfile::tempdir_in(desktop.join("target")).unwrap();
    let base = temp.path();
    let second = base.join("地图目录 B");
    let broken = base.join("损坏的网页");
    let home = base.join("profile");
    fs::create_dir_all(&home).unwrap();
    copy_map(source, &second);
    copy_map(source, &broken);
    fs::write(
        broken.join("index.html"),
        "<!DOCTYPE html><title>Incompatible</title>",
    )
    .unwrap();
    let worker = base.join("worker");
    fs::create_dir_all(&worker).unwrap();
    fs::copy(desktop.join("worker/vision.py"), worker.join("vision.py")).unwrap();
    fs::copy(desktop.join("worker/reader.py"), worker.join("actual.py")).unwrap();
    fs::write(
        worker.join("reader.py"),
        r#"
from pathlib import Path
import sys, time
p = Path('attempt')
n = int(p.read_text())+1 if p.exists() else 1
p.write_text(str(n))
if n <= 2:
    print('{"ready":true}', flush=True)
    sys.stdin.readline()
    if n == 2: time.sleep(60)
    sys.exit(3)
from actual import run
run(True)
"#,
    )
    .unwrap();

    let mut events = EventLoopBuilder::<Event>::with_user_event()
        .with_any_thread(true)
        .build();
    let mut app = App::new(
        Paths {
            desktop: base.into(),
            home: home.clone(),
            map: source.into(),
            demo: true,
        },
        &events,
        events.create_proxy(),
    )
    .unwrap();
    let original = app.map.hwnd();
    let start = Instant::now();
    let (tx, rx) = std::sync::mpsc::channel();
    let mut phase = 0;
    events.run_return(|event, target, flow| {
        *flow = ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(20));
        match event {
            Native::UserEvent(event) => return app.event(event, target),
            Native::MainEventsCleared => app.tick(target),
            _ => return,
        }
        if start.elapsed() > Duration::from_secs(45) { *flow = ControlFlow::Exit; return; }
        let Some(fix) = app.track.position.filter(|_| app.track.fresh(Instant::now())) else { return };
        if phase == 0 {
            assert_eq!(fs::read_to_string(base.join("attempt")).unwrap(), "3");
            assert!((fix.x-1734.).abs()<5.);
            assert!(app.switch_map(base.join("missing")).is_err());
            assert_eq!(app.paths.map, source);
            app.map.eval("localStorage.setItem('sp_test_switch','retained')");
            app.switch_map(second.clone()).unwrap();
            assert!(!app.track.fresh(Instant::now()));
            app.event(Event::Stopped(0), target);
            assert!(app.reader.status().is_none());
            phase = 1;
        } else if phase == 1 && (fix.x-1814.).abs()<5. {
            assert_eq!(app.map.hwnd(), original);
            assert_eq!(app.paths.map, second);
            assert_eq!(fs::read_to_string(home.join("map-folder.txt")).unwrap(), second.to_string_lossy());
            app.map.eval("fetch('/folder-probe.js').then(r=>r.text()).then(s=>window.folderProbe=s)");
            phase = 2;
        } else if phase == 2 {
            if rx.try_recv().is_ok_and(|response: String| response == "true") {
                app.switch_map(broken.clone()).unwrap();
                assert_eq!(fs::read_to_string(home.join("map-folder.txt")).unwrap(), second.to_string_lossy());
                phase = 3;
                return;
            }
            let writer = tx.clone();
            app.map.web.evaluate_script_with_callback(
                "window.folderProbe==='second-folder' && localStorage.sp_test_switch==='retained' && document.querySelector('[data-act=choose_map] small').textContent.includes('目录 B')",
                move |result| {let _ = writer.send(result);}
            ).unwrap();
        } else if phase == 3 && app.pending_map.is_none() && app.paths.map == second {
            assert!((fix.x-1814.).abs()<5.);
            assert!(app.updates.view()["error"].as_str().unwrap().contains("已切回"));
            assert_eq!(app.map.hwnd(), original);
            app.switch_map(source.to_owned()).unwrap();
            phase = 4;
        } else if phase == 4 && app.pending_map.is_none() && app.paths.map == source {
            assert!((fix.x-1734.).abs()<5.);
            assert_eq!(fs::read_to_string(home.join("map-folder.txt")).unwrap(), source.to_string_lossy());
            phase = 5;
            *flow = ControlFlow::Exit;
        }
    });
    app.shutdown();
    assert_eq!(phase, 5, "worker, map and browser probe should all recover");
}
