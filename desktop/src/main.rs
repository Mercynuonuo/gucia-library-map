#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod app;
mod assets;
mod bridge;
mod controls;
mod hud;
mod identity;
mod overlay;
mod paths;
mod profile;
mod program;
mod reader;
#[cfg(feature = "portable")]
mod runtime;
mod settings;
mod shell;
#[cfg(test)]
mod smoke;
mod tracking;
mod updates;
mod windows;

use anyhow::{Context, Result};
use paths::Paths;
use std::{
    fs::OpenOptions,
    io::Write,
    os::windows::fs::OpenOptionsExt,
    time::{Duration, Instant},
};
use tao::{
    event::{DeviceEvent, ElementState, Event as TaoEvent, MouseButton, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
};

#[derive(Debug)]
enum Event {
    Frame(u64, reader::Reply),
    Stopped(u64),
    Ui(shell::Command),
}

fn run(check: bool) -> Result<()> {
    let Some(paths) = Paths::load(check)? else {
        anyhow::ensure!(!check, "未选择地图文件");
        return Ok(());
    };
    let mut lock = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .share_mode(1)
        .open(paths.home.join("app.lock"))
        .context("随行地图可能已打开，请检查任务栏或系统托盘")?;
    writeln!(lock, "{}", std::process::id())?;
    let startup = windows::startup::Startup::show(!check && cfg!(feature = "portable"));
    let Some(paths) = paths.prepare(&startup)? else {
        return Ok(());
    };
    if check {
        #[cfg(feature = "portable")]
        anyhow::ensure!(
            identity::companion(&std::env::current_exe()?),
            "随行地图版本资源校验失败"
        );
        return reader::Reader::check(&paths);
    }
    startup.update("正在载入随行设置和收录进度", 96);
    let event_loop = EventLoopBuilder::<Event>::with_user_event().build();
    profile::migrate(&paths, &event_loop)?;
    startup.update("正在打开地图", 99);
    let mut app = app::App::new(paths, &event_loop, event_loop.create_proxy())?;
    drop(startup);
    let mut tick = Instant::now();
    event_loop.run(move |event, target, flow| {
        let _guard = &lock;
        match event {
            TaoEvent::UserEvent(event) => app.event(event, target),
            TaoEvent::DeviceEvent { event, .. } => {
                if let DeviceEvent::Key(ref key) = event {
                    app.hold_input(key);
                }
                if let Some(input) = overlay::PhotoInput::from_device(event) {
                    app.photo_input(input, target);
                }
            }
            TaoEvent::WindowEvent {
                window_id, event, ..
            } => match event {
                WindowEvent::CloseRequested => app.close(window_id),
                WindowEvent::MouseInput {
                    button: MouseButton::Left,
                    state: ElementState::Pressed,
                    ..
                } => app.photo_input(overlay::PhotoInput::Button(window_id), target),
                WindowEvent::Moved(_)
                | WindowEvent::Resized(_)
                | WindowEvent::ScaleFactorChanged { .. }
                    if window_id == app.map.window.id() =>
                {
                    app.layout_changed()
                }
                _ => {}
            },
            TaoEvent::MainEventsCleared if Instant::now() >= tick => {
                app.tick(target);
                tick = Instant::now() + Duration::from_millis(if app.active { 12 } else { 65 });
            }
            TaoEvent::LoopDestroyed => {
                app.shutdown();
                return;
            }
            _ => {}
        }
        *flow = if app.closing {
            ControlFlow::Exit
        } else {
            ControlFlow::WaitUntil(tick)
        };
    })
}

fn main() {
    let check = std::env::args_os().any(|arg| arg == "--self-test");
    if let Err(error) = run(check) {
        if check || program::verifying_startup() {
            eprintln!("{error:#}");
        } else {
            windows::message(&format!("{error:#}"));
        }
        std::process::exit(1);
    }
}
