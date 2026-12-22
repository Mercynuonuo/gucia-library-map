//! Isolated Windows hit testing and WebView2 card previews.
use super::capture;
use crate::{Event, settings::Bounds, windows};
use std::{
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};
use tao::{
    event::Event as NativeEvent, event_loop::ControlFlow,
    platform::run_return::EventLoopExtRunReturn,
};

// Check the test process's own Tao registration. No real device events are consumed.
pub(super) fn assert_background_input(mouse: bool, keyboard: bool) {
    use windows_sys::Win32::UI::Input::{
        GetRegisteredRawInputDevices, RAWINPUTDEVICE, RIDEV_INPUTSINK,
    };
    let mut devices = [RAWINPUTDEVICE::default(); 16];
    let mut capacity = devices.len() as u32;
    let count = unsafe {
        GetRegisteredRawInputDevices(
            devices.as_mut_ptr(),
            &mut capacity,
            size_of::<RAWINPUTDEVICE>() as u32,
        )
    };
    assert_ne!(count, u32::MAX);
    for (usage, enabled) in [(2, mouse), (6, keyboard)] {
        let dev = devices[..count as usize]
            .iter()
            .find(|d| d.usUsagePage == 1 && d.usUsage == usage)
            .unwrap();
        assert_eq!(dev.dwFlags & RIDEV_INPUTSINK != 0, enabled);
    }
}

// The test uses only a private, off-screen button. It never sends input to the game.
pub(super) fn check(
    events: &mut tao::event_loop::EventLoop<Event>,
    mut overlay: crate::overlay::Overlay,
    home: &Path,
) {
    use crate::{overlay::PhotoInput, shell::Command};
    use serde_json::json;
    use tao::{
        dpi::PhysicalPosition,
        event::{DeviceEvent, ElementState, MouseButton, RawKeyEvent, WindowEvent},
        keyboard::KeyCode,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, GetWindowLongPtrW, PostMessageW, WM_LBUTTONDOWN, WM_LBUTTONUP,
        WS_EX_NOACTIVATE, WS_EX_TRANSPARENT,
    };
    let game = Bounds {
        x: -16000,
        y: -16000,
        width: 2560,
        height: 1440,
    };
    let image = "./assets/screenshots/UMI Branch Quarter/MB0802.webp";
    let card = json!({"point":{"id":"MB0802","image":image,"name":"邮筒-公司分部","icon":"./assets/icons/mailbox.svg"},
        "generation":17,"distance":42.2,"direction":"左侧 · 左转约105°",
        "keys":{"collect":"Alt+G","undo":"Alt+U","photo":""},"altClick":true});
    let picture =
        json!({"name":"邮筒-公司分部","id":"MB0802","src":image,"key":"","altClick":true});
    let (_, window, button) = overlay.test_surfaces();
    let mut input = windows::BackgroundInput::default();
    let style = |hwnd: isize| unsafe { GetWindowLongPtrW(hwnd as _, GWL_EXSTYLE) as u32 };
    assert_ne!(style(window) & WS_EX_TRANSPARENT, 0);
    assert_eq!(style(button) & WS_EX_TRANSPARENT, 0);
    assert_ne!(style(button) & WS_EX_NOACTIVATE, 0);
    let alt = |physical_key, state| {
        PhotoInput::from_device(DeviceEvent::Key(RawKeyEvent {
            physical_key,
            state,
        }))
        .unwrap()
    };
    let inside = || {
        let rect = windows::client(button).unwrap();
        Some(PhysicalPosition::new(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
        ))
    };
    let click = || unsafe {
        use windows_sys::Win32::{
            Foundation::POINT,
            UI::WindowsAndMessaging::{HTCLIENT, SendMessageW, WM_NCHITTEST, WindowFromPoint},
        };
        let rect = windows::client(button).unwrap();
        let PhysicalPosition { x, y } = inside().unwrap();
        let hit = WindowFromPoint(POINT { x, y }) as isize;
        assert_eq!(hit, button, "Windows did not target the photo");
        assert_ne!(WindowFromPoint(POINT { x: rect.x - 1, y }) as isize, button);
        let pos = (((y as u16 as u32) << 16) | (x as u16 as u32)) as isize;
        assert_eq!(
            SendMessageW(hit as _, WM_NCHITTEST, 0, pos),
            HTCLIENT as isize
        );
        let local = ((rect.height / 2) << 16 | (rect.width / 2)) as isize;
        assert_ne!(PostMessageW(hit as _, WM_LBUTTONDOWN, 1, local), 0);
        assert_ne!(PostMessageW(hit as _, WM_LBUTTONUP, 0, local), 0);
    };
    let (tx, rx) = mpsc::channel();
    let start = Instant::now();
    let mut next = start;
    #[derive(PartialEq, Debug, Clone, Copy)]
    enum Stage {
        Load,
        Ready,
        Highlight,
        Capture,
        Open,
        Large,
        CaptureLarge,
        Close,
        Done,
    }
    use Stage::*;
    let mut stage = Load;
    let mut captured_open = false;
    events.run_return(|event, target, flow| {
        let now = Instant::now();
        *flow = ControlFlow::WaitUntil(now + Duration::from_millis(25));
        if start.elapsed() > Duration::from_secs(15) || stage == Done {
            *flow = ControlFlow::Exit;
            return;
        }
        match event {
            NativeEvent::UserEvent(Event::Ui(Command::Popup {
                height,
                photo,
                id,
                generation,
            })) if id.as_deref() == Some("MB0802")
                && generation == Some(17)
                && !overlay.enlarged() =>
            {
                overlay.measure(height, id.zip(photo));
                overlay.place(game);
                if photo.is_some() && stage == Load {
                    stage = Ready;
                    next = now + Duration::from_millis(350);
                }
            }
            NativeEvent::WindowEvent {
                window_id,
                event:
                    WindowEvent::MouseInput {
                        state: ElementState::Pressed,
                        button: MouseButton::Left,
                        ..
                    },
                ..
            } if overlay.input(PhotoInput::Button(window_id), || None) => {
                if stage == Close {
                    input.update(target, false, false);
                    overlay.listen(false);
                    overlay.hide();
                    stage = Done;
                    return;
                }
                assert_eq!(stage, Open);
                overlay.enlarge(game, &picture);
                input.update(target, true, false);
                overlay.listen(true);
                assert!(
                    !overlay.input(PhotoInput::Pointer, inside),
                    "duplicate mouse event"
                );
                stage = Large;
                next = now + Duration::from_millis(450);
            }
            NativeEvent::MainEventsCleared if now >= next => match stage {
                Load => {
                    overlay.card(game, &card);
                    next = now + Duration::from_millis(120);
                }
                Ready => {
                    assert!(!windows::visible(button));
                    let available = overlay.has_picture(Some("MB0802"));
                    assert!(available);
                    assert!(!overlay.has_picture(Some("MB0801")));
                    assert!(!overlay.input(alt(KeyCode::AltLeft, ElementState::Pressed), || None));
                    assert!(!windows::visible(button));
                    input.update(target, available, false);
                    overlay.listen(available);
                    assert_background_input(true, true);
                    // The second pass deliberately supplies no Alt signal at all.
                    overlay.update_pointer(None, false);
                    assert!(!windows::visible(button));
                    let rect = windows::client(button).unwrap();
                    let outer = windows::client(window).unwrap();
                    assert_eq!(outer.width, (302. * windows::scale(window)).round() as i32);
                    assert_eq!(rect.width, (268. * windows::scale(button)).round() as i32);
                    assert_eq!(
                        rect.x - outer.x,
                        (17. * windows::scale(button)).round() as i32
                    );
                    assert!(
                        rect.width > 150
                            && rect.height > 80
                            && rect.width < outer.width
                            && rect.height < outer.height
                    );
                    assert!(
                        rect.x > outer.x
                            && rect.y > outer.y
                            && rect.y + rect.height < outer.y + outer.height
                    );
                    assert_ne!(windows::foreground(), button);
                    let center = (rect.x + rect.width / 2, rect.y + rect.height / 2);
                    overlay.update_pointer(Some((center.0, outer.y + 10)), false);
                    assert!(
                        !windows::visible(button),
                        "card title must be click-through"
                    );
                    overlay.update_pointer(Some(center), false);
                    assert!(
                        windows::visible(button),
                        "hover alone must enable the picture"
                    );
                    overlay.update_pointer(Some((rect.x + rect.width, center.1)), false);
                    assert!(
                        !windows::visible(button),
                        "moving away must release the mouse"
                    );
                    overlay.update_pointer(Some(center), false);
                    assert!(
                        !overlay.input(PhotoInput::Pointer, || Some(PhysicalPosition::new(
                            rect.x - 1,
                            rect.y
                        )))
                    );
                    overlay.update_pointer(None, false);
                    assert!(!windows::visible(button));
                    assert!(!overlay.input(PhotoInput::Pointer, || panic!("hidden cursor")));
                    if captured_open {
                        overlay.update_pointer(Some(center), false);
                    } else {
                        overlay.input(alt(KeyCode::AltRight, ElementState::Pressed), || None);
                    }
                    stage = Highlight;
                    next = now + Duration::from_millis(200);
                }
                Highlight if captured_open => {
                    // Reopen with no native button press. The game can own mouse
                    // capture even though our thumbnail is clearly visible.
                    assert!(overlay.input(PhotoInput::Pointer, inside));
                    overlay.enlarge(game, &picture);
                    input.update(target, true, false);
                    overlay.listen(true);
                    stage = Large;
                    next = now + Duration::from_millis(450);
                }
                Highlight => {
                    capture(
                        overlay.test_surfaces().0,
                        &home.join("game-card.png"),
                        tx.clone(),
                    );
                    stage = Capture;
                }
                Capture | CaptureLarge => {
                    if let Ok(result) = rx.try_recv() {
                        assert_eq!(result, "captured");
                        if stage == Capture {
                            stage = Open;
                            click();
                        } else {
                            // Simulate capture by the game: no native press is delivered.
                            assert!(overlay.input(PhotoInput::Pointer, inside));
                            input.update(target, false, false);
                            overlay.listen(false);
                            assert_background_input(false, false);
                            overlay.hide();
                            captured_open = true;
                            stage = Load;
                            next = now + Duration::from_millis(100);
                        }
                    }
                }
                Large => {
                    assert!(overlay.enlarged());
                    if !captured_open {
                        overlay.input(alt(KeyCode::AltRight, ElementState::Released), || None);
                    }
                    overlay.update_pointer(None, false);
                    assert!(!windows::visible(button));
                    assert!(!overlay.input(PhotoInput::Pointer, || panic!("hidden cursor")));
                    if captured_open {
                        let rect = windows::client(window).unwrap();
                        overlay.update_pointer(
                            Some((rect.x + rect.width / 2, rect.y + rect.height / 2)),
                            false,
                        );
                    } else {
                        overlay.input(alt(KeyCode::AltLeft, ElementState::Pressed), || None);
                    }
                    assert!(windows::visible(button));
                    assert_eq!(windows::client(button), windows::client(window));
                    assert_ne!(windows::foreground(), window);
                    assert_ne!(windows::foreground(), button);
                    if captured_open {
                        stage = Close;
                        click();
                        return;
                    }
                    capture(
                        overlay.test_surfaces().0,
                        &home.join("game-photo.png"),
                        tx.clone(),
                    );
                    stage = CaptureLarge;
                }
                _ => {}
            },
            _ => {}
        }
    });
    assert_eq!(stage, Done);
    assert!(!windows::visible(button) && !windows::visible(window));
}
