//! Explicitly opt-in network test. A new WebView, no actual game or keyboard.
use super::*;
use crate::{
    settings::Preferences,
    updates::{self, Updates},
    windows::startup::Startup,
};
use serde_json::json;

#[test]
#[ignore = "loads the public GitHub release and one photo into a disposable profile"]
fn loads_online_map_and_photo() {
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR"));
    let output = desktop.join("target/preview");
    fs::create_dir_all(&output).unwrap();
    let temp = tempfile::tempdir_in(&output).unwrap();
    let mut paths = Paths {
        home: temp.path().to_owned(),
        desktop: desktop.to_owned(),
        map: Default::default(),
        demo: false,
    };
    paths.map = updates::bootstrap(&paths, &Startup::show(false)).unwrap();
    let info = Updates::new(&paths).view();
    assert_eq!(info["online"], true);
    assert_eq!(info["current"], info["latest"]);
    assert_eq!(info["available"], false);
    let photo = "assets/screenshots/First Crown/LP0910.webp";
    assert!(!paths.map.join(photo).exists());
    let frame = json!({
        "prefs":Preferences::default(), "multiple": false, "connected": false,
        "demo":false, "status":"未连接", "hz":"", "epoch":1, "near":"", "coordinates":"",
        "folder": "online", "updates":info, "appVersion":env!("CARGO_PKG_VERSION")
    });
    let mut events = EventLoopBuilder::<Event>::with_user_event()
        .with_any_thread(true)
        .build();
    let mut host = Host::new(&paths, events.create_proxy()).unwrap();
    let view = host
        .view(
            &events,
            Page::Map,
            Bounds {
                x: -15000,
                y: -15000,
                width: 1080,
                height: 760,
            },
            None,
        )
        .unwrap();
    view.show(true);
    let (tx, rx) = mpsc::channel::<String>();
    let start = Instant::now();
    let mut phase = 0;
    let mut next = start;
    events.run_return(|event,_,flow| {
        *flow=ControlFlow::WaitUntil(Instant::now()+Duration::from_millis(20));
        if start.elapsed()>Duration::from_secs(50) {
            *flow=ControlFlow::Exit;
            return;
        }
        match event {
            NativeEvent::UserEvent(Event::Ui(crate::shell::Command::Sync{..})) if phase==0 => {
                view.eval(&format!(r#"
                    desktop.update({frame});
                    document.querySelector('#sc-settings').click();
                    window.testPhoto = new Image();
                    testPhoto.src='./{photo}';
                "#));
                phase=1;
            }
            NativeEvent::MainEventsCleared if Instant::now()>=next => {
                match phase {
                    1 if paths.map.join(photo).is_file() => {
                        capture(&view.web,&output.join("menu.png"),tx.clone());
                        phase=2;
                    }
                    2 if rx.try_recv().is_ok_and(|s|s=="captured") => {
                        view.eval("document.querySelector('#sc-open-updates').click()");
                        phase=3;
                    }
                    3 => {
                        let sender = tx.clone();
                        view.web.evaluate_script_with_callback(
                            "document.querySelector('#sc-updates').open && testPhoto.naturalWidth>0 && document.querySelector('#sc-version').textContent.startsWith('在线') && !document.querySelector('[data-act=offline_map]').hidden && document.body.scrollWidth <= innerWidth",
                            move |out| {let _ = sender.send(out);}).unwrap();
                        phase=4;
                    }
                    4 if rx.try_recv().is_ok_and(|s|s=="true") => {
                        capture(&view.web,&output.join("updates.png"),tx.clone());
                        phase=5;
                    }
                    5 if rx.try_recv().is_ok_and(|s|s=="captured") => {
                        phase=6;
                        *flow=ControlFlow::Exit;
                    }
                    _=>()
                }
                next=Instant::now()+Duration::from_millis(200);
            }
            _=>()
        }
    });
    assert_eq!(phase, 6);
    assert!(!fs::read(paths.map.join(photo)).unwrap().is_empty());
}
