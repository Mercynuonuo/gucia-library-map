//! Exercise the real controls, including source changes, with synthetic replies.
use super::*;
use crate::{program::Request, settings::Preferences, shell::Command};
use serde_json::json;

#[test]
#[ignore = "needs a Windows desktop and WebView2"]
fn program_update_controls() {
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR"));
    let output = desktop.join("target/preview");
    fs::create_dir_all(&output).unwrap();
    let temp = tempfile::tempdir_in(&output).unwrap();
    let mut events = EventLoopBuilder::<Event>::with_user_event()
        .with_any_thread(true)
        .build();
    let mut host = Host::for_test(
        desktop.parent().unwrap(),
        temp.path(),
        false,
        events.create_proxy(),
    )
    .unwrap();
    let area = Bounds {
        x: -15000,
        y: -15000,
        width: 1024,
        height: 720,
    };
    let view = host.view(&events, Page::Map, area, None).unwrap();
    view.show(true);
    let frame = json!({
        "prefs":Preferences::default(), "multiple": false, "connected": false,
        "demo":false, "status":"未连接", "hz":"", "epoch":1, "near":"", "coordinates":"",
        "folder":"本地地图", "appVersion":concat!("v",env!("CARGO_PKG_VERSION"))
    });
    let (tx, rx) = mpsc::channel::<String>();
    let start = Instant::now();
    let mut phase = 0;
    let mut next = start;
    let mut actions = vec![];
    let mut last = String::new();
    events.run_return(|event, _, flow| {
        *flow = ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(20));
        if start.elapsed() > Duration::from_secs(20) {
            *flow = ControlFlow::Exit;
            return;
        }
        match event {
            NativeEvent::UserEvent(Event::Ui(Command::Sync { .. })) if phase == 0 => {
                view.eval(&format!(
                    "window.programTestFrame={frame};\n{}",
                    include_str!("../../tests/program-flow.js")
                ));
                phase = 1;
                next = Instant::now() + Duration::from_millis(650);
            }
            NativeEvent::UserEvent(Event::Ui(Command::Program { request })) => match request {
                Request::Save { source } => actions.push(source),
                Request::Cancel => actions.push("cancel".into()),
                _ => actions.push("unexpected".into()),
            },
            NativeEvent::MainEventsCleared if Instant::now() >= next => {
                if let Ok(value) = rx.try_recv() {
                    last = value;
                }
                match phase {
                    1 => {
                        capture(&view.web, &output.join("program.png"), tx.clone());
                        phase = 2;
                    }
                    2 if last == "captured" => {
                        let sender = tx.clone();
                        view.web
                            .evaluate_script_with_callback("showTestRelease()", move |out| {
                                let _ = sender.send(out);
                            })
                            .unwrap();
                        phase = 3;
                    }
                    3 if last == "\"passed\"" => {
                        capture(&view.web, &output.join("program-release.png"), tx.clone());
                        phase = 4;
                    }
                    4 if last == "captured" => {
                        phase = 5;
                        *flow = ControlFlow::Exit;
                    }
                    _ => (),
                }
                next = Instant::now() + Duration::from_millis(240);
            }
            _ => (),
        }
    });
    assert_eq!(phase, 5, "{last}");
    assert_eq!(
        actions,
        [
            "not a source",
            "example/companion",
            "https://downloads.example.com/companion/latest.json",
            "cancel"
        ]
    );
}
