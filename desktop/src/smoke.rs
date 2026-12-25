//! Opt-in, offscreen WebView2 test using the real map and the bundled LP0910 screenshot.
mod hud;
mod online;
mod overlay;
mod program;

use crate::{
    Event, Paths,
    app::App,
    settings::Bounds,
    shell::{Host, Page},
    windows,
};
use ::windows::{Win32::UI::Shell::SHCreateStreamOnFileW, core::HSTRING};
use std::{
    fs,
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};
use tao::{
    event::Event as NativeEvent,
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::{run_return::EventLoopExtRunReturn, windows::EventLoopBuilderExtWindows},
};
use webview2_com::{
    CapturePreviewCompletedHandler,
    Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG as PNG,
};
use wry::{WebView, WebViewExtWindows};

pub fn test_export() -> std::path::PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join("preview")
        .join(format!("export-{}.json", std::process::id()))
}

pub(crate) fn capture(web: &WebView, path: &Path, done: mpsc::Sender<String>) {
    // Capture this control only. This test never reads the desktop or the game.
    unsafe {
        let stream = SHCreateStreamOnFileW(&HSTRING::from(path.as_os_str()), 0x1011).unwrap();
        let callback = CapturePreviewCompletedHandler::create(Box::new(move |result| {
            let _ = done.send(
                if result.is_ok() {
                    "captured"
                } else {
                    "capture failed"
                }
                .to_string(),
            );
            result
        }));
        web.webview()
            .CapturePreview(PNG, &stream, &callback)
            .unwrap();
    }
}

const EXPORT: &str = "document.querySelector('#atlas').contentDocument
    .getElementById('btnExportProgress').click()";
const DAY_THEME: &str = "document.querySelector('#atlas').contentWindow.applyTheme('parchment');
    document.querySelector('#sc-settings').click()";
const RIGHT_CLICK_MAIL: &str = r#"(() => {
  const frame = document.querySelector('#atlas').contentWindow;
  const marker = frame.document.querySelector('.leaflet-marker-icon[data-point="MB0905"]');
  marker.dispatchEvent(new frame.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
})()"#;

const CHECK: &str = r#"(() => {
  const q=s=>document.querySelector(s);
  const atlas=q('#atlas')?.contentWindow;
  const doc=atlas?.document;
  return {
    url:location.href,
    map:typeof atlas?.map,
    bridge:typeof window.desktop,
    pointer:!!doc?.querySelector('.silver-player svg'),
    locked:!!doc?.querySelector('.silver-locked svg') && !q('#sc-unlock').hidden,
    isolated:!!doc && !doc.querySelector('link[href*="companion.css"],#sc-bar') && !!doc.querySelector('#sidebar'),
    status:q('#sc-status')?.innerText,
    target:q('.sc-card:not([hidden]) small')?.textContent,
    ready:q('[data-act=collect]')?.disabled===false,
    flow:window.flowResult,
    undo:q('[data-act=undo]')?.disabled===false,
    collected:!!atlas?.collectedIds?.().includes('LP0910'),
    photo:q('.sc-photo')?.naturalWidth,
    fits:q('#sc-bar')?.scrollWidth<=innerWidth,
    day:document.documentElement.dataset.theme==='parchment'
  };
})()"#;

#[test]
#[ignore = "needs a Windows desktop and WebView2"]
fn shared_windows() {
    // Exercise the three regular controllers on a private profile. No hotkeys, game or capture.
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR"));
    let home = desktop.join("target/preview/windows");
    fs::create_dir_all(&home).unwrap();
    let mut events = EventLoopBuilder::<Event>::with_user_event()
        .with_any_thread(true)
        .build();
    let mut host = Host::for_test(
        desktop.parent().unwrap(),
        &home,
        false,
        events.create_proxy(),
    )
    .unwrap();
    let area = Bounds {
        x: -16000,
        y: -16000,
        width: 1000,
        height: 700,
    };
    let _map = host.view(&events, Page::Map, area, None).expect("main map");
    let card = host
        .view(&events, Page::Card, area, None)
        .expect("resource card");
    let _guide = host
        .view(&events, Page::Calibrate, area, None)
        .expect("calibration");
    let overlay = crate::overlay::Overlay::new(&events, card).unwrap();
    overlay::check(&mut events, overlay, &home);
}

#[test]
#[ignore = "needs WebView2, Windows desktop, and the vision worker"]
fn map_collect_undo() {
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf();
    let home = desktop.join("target").join("preview");
    fs::create_dir_all(&home).unwrap();
    let mut events = EventLoopBuilder::<Event>::with_user_event()
        .with_any_thread(true)
        .build();
    let mut app = App::new(
        Paths {
            map: desktop.parent().unwrap().to_owned(),
            desktop,
            home: home.clone(),
            demo: true,
        },
        &events,
        events.create_proxy(),
    )
    .unwrap();
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Step {
        WaitForFix,
        CaptureNight,
        WaitForLock,
        CaptureLock,
        WaitForRelease,
        Collect,
        Undo,
        WaitForDay,
        CaptureDay,
        WaitKeys,
        CaptureKeys,
        WaitDisplay,
        CaptureDisplay,
        VerifyMap,
        Finished,
    }
    use Step::*;

    let start = Instant::now();
    let (tx, rx) = mpsc::channel::<String>();
    let mut next = start;
    let mut step = WaitForFix;
    let mut pending = false;
    let mut last = String::new();
    events.run_return(|event, target, flow| {
        let now = Instant::now();
        *flow = ControlFlow::WaitUntil(now + Duration::from_millis(20));
        match event {
            NativeEvent::UserEvent(event) => return app.event(event, target),
            NativeEvent::MainEventsCleared => app.tick(target),
            _ => return,
        }
        if start.elapsed() > Duration::from_secs(55) || step == Finished || last.contains("failed ")
        {
            *flow = ControlFlow::Exit;
            return;
        }

        if let Ok(result) = rx.try_recv() {
            pending = false;
            if result != last {
                eprintln!("{step:?} {result}");
                last = result.clone();
            }
            let state: serde_json::Value = serde_json::from_str(&result).unwrap_or_default();
            let shows = |id: &str| {
                state["ready"] == true
                    && state["isolated"] == true
                    && state["pointer"] == true
                    && state["fits"] == true
                    && state["target"].as_str().is_some_and(|s| s.contains(id))
            };
            let photo = state["photo"].as_u64().unwrap_or_default() > 0;
            match step {
                WaitForFix
                    if shows("LP0910")
                        && photo
                        && start.elapsed() > Duration::from_millis(1700) =>
                {
                    capture(&app.map.web, &home.join("map.png"), tx.clone());
                    pending = true;
                    step = CaptureNight;
                }
                CaptureNight if result == "captured" => {
                    app.map.eval(RIGHT_CLICK_MAIL);
                    step = WaitForLock;
                }
                WaitForLock if shows("MB0905") && state["locked"] == true && photo => {
                    capture(&app.map.web, &home.join("locked.png"), tx.clone());
                    pending = true;
                    step = CaptureLock;
                }
                CaptureLock if result == "captured" => {
                    app.map.eval(RIGHT_CLICK_MAIL);
                    step = WaitForRelease;
                }
                WaitForRelease if shows("LP0910") && state["locked"] == false => {
                    app.map
                        .eval("document.querySelector('[data-act=collect]').click()");
                    step = Collect;
                }
                Collect
                    if shows("MB0905") && state["collected"] == true && state["undo"] == true =>
                {
                    app.map.eval(EXPORT);
                    app.map
                        .eval("document.querySelector('[data-act=undo]').click()");
                    step = Undo;
                }
                Undo if shows("LP0910")
                    && state["collected"] == false
                    && state["undo"] == false =>
                {
                    app.map.eval(DAY_THEME);
                    let compact = Bounds {
                        x: -16000,
                        y: -16000,
                        width: 1000,
                        height: 700,
                    };
                    windows::place(app.map.hwnd(), compact);
                    next = now + Duration::from_millis(500);
                    step = WaitForDay;
                }
                WaitForDay if shows("LP0910") && state["day"] == true && photo => {
                    capture(&app.map.web, &home.join("compact.png"), tx.clone());
                    pending = true;
                    step = CaptureDay;
                }
                CaptureDay if result == "captured" => {
                    app.map
                        .eval("document.querySelector('#sc-edit-keys').click()");
                    step = WaitKeys;
                    next = now + Duration::from_millis(250);
                }
                WaitKeys if shows("LP0910") => {
                    capture(&app.map.web, &home.join("shortcuts.png"), tx.clone());
                    pending = true;
                    step = CaptureKeys;
                }
                CaptureKeys if result == "captured" => {
                    app.map.eval(
                        "document.querySelector('#sc-key-done').click();
                        document.querySelector('#sc-edit-display').click();
                        document.querySelector('[data-mode=single]').click()",
                    );
                    next = now + Duration::from_millis(500);
                    step = WaitDisplay;
                }
                WaitDisplay if shows("LP0910") => {
                    capture(&app.map.web, &home.join("display.png"), tx.clone());
                    pending = true;
                    step = CaptureDisplay;
                }
                CaptureDisplay if result == "captured" => {
                    app.map.eval(include_str!("../tests/map-flow.js"));
                    step = VerifyMap;
                }
                VerifyMap if state["flow"] == "passed" => step = Finished,
                _ => {}
            }
        }

        if !pending && now >= next {
            let tx = tx.clone();
            app.map
                .web
                .evaluate_script_with_callback(CHECK, move |data| {
                    let _ = tx.send(data);
                })
                .unwrap();
            next = now + Duration::from_millis(125);
            pending = true;
        }
    });
    app.shutdown();
    assert_eq!(step, Finished, "WebView2 test did not finish: {last}");
    let snapshot: serde_json::Value =
        serde_json::from_slice(&fs::read(test_export()).expect("missing original export")).unwrap();
    assert_eq!(snapshot["LP0910"], true);
    assert_eq!(snapshot["MB0905"], false);
}
