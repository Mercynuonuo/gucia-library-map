//! Isolated WebView2 exercise for the real settings button, preview and its restricted IPC.
use super::*;
use crate::{
    Event, Paths,
    settings::display::{Mode, Zoom},
    smoke::capture,
};
use std::{
    fs,
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};
use tao::{
    event::Event as Native,
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::{run_return::EventLoopExtRunReturn, windows::EventLoopBuilderExtWindows},
};

const OPEN: &str = r#"document.querySelector('#sc-mini-edit').click()"#;
const CHECK: &str = r#"(() => {
  const q = s => document.querySelector(s);
  return !!q('#editor') && !q('#save').disabled && q('#loading').hidden
    && q('canvas').width>200 && q('#surface').clientWidth>200
    && q('#editor').scrollWidth<=q('#editor').clientWidth+1
    && q('#surface').getBoundingClientRect().bottom<=innerHeight+1
    && q('#surface').getBoundingClientRect().right<=innerWidth+1;
})()"#;

#[test]
#[ignore = "isolated Windows / WebView2 layout preview"]
fn mini_layout_editor() {
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR"));
    let home = desktop.join("target/preview/layout");
    fs::create_dir_all(&home).unwrap();
    let mut events = EventLoopBuilder::<Event>::with_user_event()
        .with_any_thread(true)
        .build();
    let mut app = App::new(
        Paths {
            desktop: desktop.to_path_buf(),
            home: home.clone(),
            map: desktop.parent().unwrap().to_owned(),
            demo: true,
        },
        &events,
        events.create_proxy(),
    )
    .unwrap();
    let (tx, rx) = mpsc::channel::<String>();
    let start = Instant::now();
    let mut next = start;
    let mut pending = false;
    let mut last = String::new();
    #[derive(Debug, PartialEq, Clone, Copy)]
    enum Step {
        Wait,
        Opened,
        Captured,
        Edited,
        Saved,
        Reopen,
        Cancelled,
        Done,
    }
    use Step::*;
    let mut step = Wait;
    events.run_return(|event, target, flow| {
        let now = Instant::now();
        *flow = ControlFlow::WaitUntil(now + Duration::from_millis(20));
        match event {
            Native::UserEvent(event) => return app.event(event, target),
            Native::MainEventsCleared => app.tick(target),
            _ => return,
        }
        if step == Done || start.elapsed() > Duration::from_secs(25) {
            *flow = ControlFlow::Exit;
            return;
        }
        if step == Wait && app.track.position.is_some() && app.revision > 0 {
            app.map.eval(
                "document.querySelector('#sc-edit-display').click();
                document.querySelector('[data-mode=single]').click();",
            );
            app.map.eval(OPEN);
            step = Opened;
            next = now + Duration::from_millis(550);
        }
        if step == Saved && app.guide.is_none() {
            let display = app.settings.preferences.display;
            assert_eq!(display.mode, Mode::Single);
            assert_eq!(display.dual.mini, Mini::default());
            let mini = display.single.mini;
            assert_eq!(
                (mini.enabled, mini.opacity, mini.zoom),
                (false, 72, Zoom::Wide)
            );
            assert!(mini.x < 1000 && mini.y < 1000 && mini.size > Mini::default().size);
            assert!(!app.peeking && app.mini.is_none());
            app.map.eval(OPEN);
            step = Reopen;
            next = now + Duration::from_millis(400);
        }
        if step == Cancelled && app.guide.is_none() {
            assert_eq!(app.settings.preferences.display.single.mini.opacity, 72);
            assert!(app.mini.is_none());
            step = Done;
        }
        let Some(Guide::Mini { view, .. }) = &app.guide else {
            return;
        };
        if !view.visible() {
            return;
        }
        if let Ok(result) = rx.try_recv() {
            pending = false;
            if last != result {
                eprintln!("{step:?} {result}");
                last = result.clone();
            }
            match (step, result.as_str()) {
                (Opened, "true") => {
                    capture(&view.web, &home.join("preview.png"), tx.clone());
                    pending = true;
                    step = Captured;
                }
                (Captured, "captured") => {
                    view.eval(include_str!("../../../tests/mini-flow.js"));
                    next = now + Duration::from_millis(400);
                    step = Edited;
                }
                (Edited, "true") => {
                    view.eval("document.querySelector('#save').click()");
                    step = Saved;
                    return;
                }
                (Reopen, "true") => {
                    view.eval(
                        "if(document.querySelector('#opacity').value==='72') {
                        document.querySelector('#reset').click();
                        window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
                    }",
                    );
                    step = Cancelled;
                    return;
                }
                _ => {}
            }
        }
        if !pending && now >= next && matches!(step, Opened | Edited | Reopen) {
            let tx = tx.clone();
            let check = if step == Edited {
                "window.miniTest"
            } else {
                CHECK
            };
            view.web
                .evaluate_script_with_callback(check, move |value| {
                    let _ = tx.send(value);
                })
                .unwrap();
            pending = true;
            next = now + Duration::from_millis(125);
        }
    });
    app.shutdown();
    assert_eq!(step, Done, "last layout state {last}");
}
