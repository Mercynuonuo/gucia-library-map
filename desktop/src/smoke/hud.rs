//! Verify the passive window with the actual base image in a hidden WebView.
//! The fixture drives the presentation directly, without touching the game or keyboard.
use super::{capture, overlay::assert_background_input};
use crate::{
    Event,
    controls::{Bindings, Hold},
    hud::{Frame, Hud},
    settings::{Bounds, display::Display},
    shell::{Command, Host, Page},
    tracking::{Filter, Fix, Tracker},
    windows,
};
use std::{
    fs,
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};
use tao::{
    event::{ElementState, Event as NativeEvent, RawKeyEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    keyboard::KeyCode,
    platform::{run_return::EventLoopExtRunReturn, windows::EventLoopBuilderExtWindows},
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetLayeredWindowAttributes, GetWindowLongPtrW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
    WS_EX_TRANSPARENT,
};

const CHECK: &str = r#"(() => {
  const q = s=>document.querySelector(s);
  const canvas=q('canvas');
  return {
    label:q('small').textContent,
    title:q('strong').textContent,
    distance:q('.distance b').textContent,
    needle:q('#turn').style.display,
    width:Math.round(innerWidth*devicePixelRatio),
    height:innerHeight,
    expanded:!q('section').hidden,
    loaded:q('#loading').hidden && canvas.width > 320,
    fits:document.body.scrollWidth<=innerWidth && document.body.scrollHeight<=innerHeight,
    day:document.documentElement.dataset.theme==='parchment'
  };
})()"#;

#[test]
#[ignore = "needs a Windows desktop and WebView2"]
fn single_screen_hud() {
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR"));
    let home = desktop.join("target/preview/single");
    fs::create_dir_all(&home).unwrap();
    let mut events = EventLoopBuilder::<Event>::with_user_event()
        .with_any_thread(true)
        .build();
    let mut host = Host::for_test(
        desktop.parent().unwrap(),
        &home,
        true,
        events.create_proxy(),
    )
    .unwrap();
    let game = Bounds {
        x: -16000,
        y: -16000,
        width: 1920,
        height: 1080,
    };
    let map = host.view(&events, Page::Map, game, None).unwrap();
    let _receiver = windows::peek::Receiver::attach(map.hwnd()).unwrap();
    let mut hud = Hud::new(&mut host, &events).unwrap();
    let mut mini = Hud::mini(&mut host, &events).unwrap();
    let mut hold = Hold::new(Bindings::default().peek.parse().unwrap());
    let key = |state| RawKeyEvent {
        physical_key: KeyCode::Backquote,
        state,
    };
    let mut input = windows::BackgroundInput::default();
    input.update(&events, false, true);
    assert_background_input(false, true);
    let mut track = Tracker::default();
    let mut frame = Frame {
        game,
        hints: Display::default().single,
        calibration: None,
        expanded: false,
        locating: false,
        day: false,
        filter: Filter::Selected,
    };
    let hwnd = hud.surface().hwnd();
    frame.hints.mini.enabled = true;
    let flags = unsafe { GetWindowLongPtrW(hwnd as _, GWL_EXSTYLE) as u32 };
    for style in [WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TRANSPARENT] {
        assert_ne!(flags & style, 0);
    }
    assert!(!map.visible());
    let (tx, rx) = mpsc::channel::<String>();
    let start = Instant::now();
    let mut next = start;
    let mut last = String::new();
    let mut pending = false;
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Stage {
        Bar,
        CaptureBar,
        Mini,
        CaptureMini,
        Pulse,
        PulseEnd,
        Map,
        CaptureMap,
        FarTarget,
        NoFix,
        Release,
        Done,
    }
    use Stage::*;
    let mut step = Bar;

    events.run_return(|event, target, flow| {
        let now = Instant::now();
        *flow = ControlFlow::WaitUntil(now + Duration::from_millis(25));
        match event {
            NativeEvent::UserEvent(Event::Ui(Command::HudReady)) => hud.ready(),
            NativeEvent::UserEvent(Event::Ui(Command::MiniReady)) => mini.ready(),
            NativeEvent::UserEvent(Event::Ui(Command::Sync { points, .. })) => {
                track.replace_points(points, Some("MB0905"), Filter::Selected);
                track.observe(
                    Some(Fix {
                        x: 1735.,
                        y: 2871.,
                        heading: 79.,
                        inliers: 55,
                    }),
                    now,
                    Filter::Selected,
                    45,
                );
            }
            NativeEvent::MainEventsCleared => {}
            _ => return,
        }
        if step == Done || start.elapsed() > Duration::from_secs(20) {
            *flow = ControlFlow::Exit;
            return;
        }
        if !track.locked() {
            return;
        }
        // Deliberately model a game where polling always returns zero.
        frame.expanded = hold.poll(|_| false) && !frame.locating;
        hud.draw(frame, &track);
        mini.draw_mini(frame, &track, hud.area(), None);
        if frame.expanded || frame.locating {
            assert!(!mini.surface().visible());
        }
        if !hud.surface().visible() {
            return;
        }
        if let Ok(result) = rx.try_recv() {
            if result != last {
                eprintln!("{step:?} {result}");
                last = result.clone();
            }
            pending = false;
            let state: serde_json::Value = serde_json::from_str(&result).unwrap_or_default();
            let ready = state["fits"] == true
                && state["label"]
                    .as_str()
                    .is_some_and(|s| s.contains("MB0905"));
            match step {
                Bar if ready
                    && state["expanded"] == false
                    && state["width"].as_i64().is_some_and(|w| (w - 420).abs() < 3) =>
                {
                    capture(&hud.surface().web, &home.join("navigation.png"), tx.clone());
                    pending = true;
                    step = CaptureBar;
                }
                CaptureBar if result == "captured" => step = Mini,
                Mini if ready && state["loaded"] == true && state["width"] == 432 => {
                    assert!(mini.surface().visible());
                    let hwnd = mini.surface().hwnd();
                    let flags = unsafe { GetWindowLongPtrW(hwnd as _, GWL_EXSTYLE) as u32 };
                    for style in [
                        WS_EX_LAYERED,
                        WS_EX_NOACTIVATE,
                        WS_EX_TRANSPARENT,
                        windows_sys::Win32::UI::WindowsAndMessaging::WS_EX_TOPMOST,
                    ] {
                        assert_ne!(flags & style, 0);
                    }
                    let mut alpha = 0;
                    assert_ne!(
                        unsafe {
                            GetLayeredWindowAttributes(
                                hwnd as _,
                                std::ptr::null_mut(),
                                &mut alpha,
                                std::ptr::null_mut(),
                            )
                        },
                        0
                    );
                    assert_eq!(alpha, 229);
                    assert_ne!(windows::foreground(), hwnd);
                    capture(&mini.surface().web, &home.join("mini.png"), tx.clone());
                    pending = true;
                    step = CaptureMini;
                }
                CaptureMini if result == "captured" => {
                    // Exercise the actual Tao Windows message pump. No keyboard,
                    // no raw event and no GetAsyncKeyState signal.
                    windows::peek::post_test_pulse(map.hwnd());
                    step = Pulse;
                }
                Pulse if state["expanded"] == true && state["loaded"] == true => {
                    step = PulseEnd;
                }
                PulseEnd if ready && state["expanded"] == false => {
                    input.update(target, true, true);
                    assert_background_input(true, true);
                    hold.input(&key(ElementState::Pressed), |_| false);
                    input.update(target, false, true);
                    assert_background_input(false, true);
                    next = now + Duration::from_millis(350);
                    step = Map;
                }
                Map if ready && state["expanded"] == true && state["loaded"] == true => {
                    capture(&hud.surface().web, &home.join("held-map.png"), tx.clone());
                    pending = true;
                    step = CaptureMap;
                }
                CaptureMap if result == "captured" => {
                    // Force a second crop, a new heading and an off-map destination.
                    track.observe(
                        Some(Fix {
                            x: 2400.,
                            y: 3110.,
                            heading: 310.,
                            inliers: 26,
                        }),
                        now,
                        Filter::Selected,
                        45,
                    );
                    frame.hints.size = crate::settings::display::MapSize::Small;
                    frame.hints.zoom = crate::settings::display::Zoom::Wide;
                    next = now + Duration::from_millis(300);
                    step = FarTarget;
                }
                FarTarget
                    if ready
                        && state["loaded"] == true
                        && state["distance"]
                            .as_str()
                            .and_then(|n| n.parse::<f64>().ok())
                            .is_some_and(|n| n > 500.) =>
                {
                    assert!(hold.poll(|_| false));
                    frame.locating = true;
                    next = now + Duration::from_millis(200);
                    step = NoFix;
                }
                NoFix
                    if state["title"] == "正在定位"
                        && state["expanded"] == false
                        && state["needle"] == "none"
                        && state["label"] == "" =>
                {
                    hold.input(&key(ElementState::Released), |_| false);
                    frame.locating = false;
                    frame.day = true;
                    next = now + Duration::from_millis(250);
                    step = Release;
                }
                Release if ready && state["expanded"] == false && state["day"] == true => {
                    assert!(mini.surface().visible());
                    frame.hints.mini.enabled = false;
                    mini.draw_mini(frame, &track, hud.area(), None);
                    assert!(!mini.surface().visible());
                    input.update(target, false, false);
                    assert_background_input(false, false);
                    step = Done;
                }
                _ => {}
            }
        }
        if !pending && now >= next {
            let tx = tx.clone();
            (if step == Mini {
                mini.surface()
            } else {
                hud.surface()
            })
            .web
            .evaluate_script_with_callback(CHECK, move |s| {
                let _ = tx.send(s);
            })
            .unwrap();
            pending = true;
            next = now + Duration::from_millis(120);
        }
    });
    assert_eq!(step, Done, "last HUD response {last}");
    assert!(!map.visible());
    assert_ne!(windows::foreground(), hwnd);
    let mut alpha = 0;
    assert_ne!(
        unsafe {
            GetLayeredWindowAttributes(
                hwnd as _,
                std::ptr::null_mut(),
                &mut alpha,
                std::ptr::null_mut(),
            )
        },
        0
    );
    assert_eq!(alpha, 216);
    hud.hide();
    assert!(!hud.surface().visible());
}
