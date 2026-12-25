//! Own the application state and schedule bounded capture requests on the event loop.
mod commands;
mod maps;
mod mini;
mod presentation;
#[cfg(test)]
mod stability;
mod upgrade;

use crate::{
    Event, Paths,
    controls::{Action, Controls},
    hud::{self, Hud},
    overlay::{Overlay, PhotoInput},
    reader::{Reader, Reply},
    settings::{Bounds, Settings, display::Hints},
    shell::{Host, Page, View},
    tracking::{Point, TTL, Tracker},
    updates::Updates,
    windows::{self, Game},
};
use anyhow::{Context, Result};
use serde_json::json;
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};
use tao::{
    event_loop::{EventLoopProxy, EventLoopWindowTarget},
    window::WindowId,
};

type Target = EventLoopWindowTarget<Event>;
enum Guide {
    Calibration(View),
    Mini {
        view: View,
        single: bool,
        area: Bounds,
        started: Instant,
        restore_map: bool,
    },
}

impl Guide {
    fn view(&self) -> &View {
        match self {
            Self::Calibration(view) | Self::Mini { view, .. } => view,
        }
    }
}
const RETRY: Duration = Duration::from_millis(1250);
const FRAME: Duration = Duration::from_millis(45);

fn shortcut_hint(status: &str, key: &str, action: &str) -> String {
    if key.is_empty() {
        status.into()
    } else {
        format!("{status} · {key} {action}")
    }
}

pub struct App {
    pub map: View,
    pub active: bool,
    pub closing: bool,
    host: Host,
    overlay: Option<Overlay>,
    hud: Option<Hud>,
    hud_failed: bool,
    mini: Option<Hud>,
    mini_failed: bool,
    peeking: bool,
    input: windows::BackgroundInput,
    multiple: bool,
    next_display_check: Instant,
    configuring: bool,
    editing: bool,
    guide: Option<Guide>,
    controls: Controls,
    compatibility: windows::compat::Compatibility,
    reader: Reader,
    program: crate::program::Program,
    verifying_since: Option<Instant>,
    updates: Updates,
    downloaded: Option<std::path::PathBuf>,
    pending_map: Option<(std::path::PathBuf, Instant)>,
    paths: Paths,
    settings: Settings,
    game: Option<Game>,
    automatic: bool,
    paused: bool,
    // Map edits change the revision. Resetting a visual track invalidates
    // in-flight frames independently, via Tracker::generation.
    revision: u64,
    switching: bool,
    suspended: bool,
    undo: bool,
    writing: bool,
    day: bool,
    track: Tracker,
    // The WebView acknowledges which resource it actually displayed before saving.
    offered: Option<String>,
    pin: Option<(String, Instant)>,
    message: Option<(String, Instant)>,
    error: Option<String>,
    samples: VecDeque<Instant>,
    latency: u128,
    next_bind: Instant,
    next_frame: Instant,
    next_render: Instant,
    next_hint: Instant,
    save_at: Option<Instant>,
    center: bool,
    dirty: bool,
}

impl App {
    pub fn new(paths: Paths, target: &Target, proxy: EventLoopProxy<Event>) -> Result<Self> {
        let now = Instant::now();
        let settings = if paths.demo {
            Settings::default()
        } else {
            Settings::read(&paths.home)?
        };
        let mut host = Host::new(&paths, proxy.clone())?;
        let game = if !paths.demo && settings.preferences.auto_bind {
            Game::find()
        } else {
            None
        };
        let screens = windows::screens();
        let (area, max) = if cfg!(test) {
            (
                Bounds {
                    x: -16000,
                    y: -16000,
                    width: 1420,
                    height: 900,
                },
                false,
            )
        } else {
            settings
                .placement(&screens, game.map(|g| windows::monitor(g.hwnd)))
                .context("未找到显示器")?
        };
        let map = host.view(target, Page::Map, area, None)?;
        let overlay = if paths.demo {
            None
        } else {
            Some(Overlay::new(
                target,
                host.view(
                    target,
                    Page::Card,
                    Bounds {
                        x: area.x,
                        y: area.y,
                        width: 302,
                        height: 112,
                    },
                    None,
                )?,
            )?)
        };
        let controls = Controls::new(
            paths.demo,
            host.icon.tray()?,
            &settings.preferences.keys,
            map.hwnd(),
        )?;
        let reader = Reader::start(&paths, &proxy);
        if screens.len() > 1 || game.and_then(Game::active).is_none() {
            map.show(true);
            if max {
                map.window.set_maximized(true)
            }
        }
        Ok(Self {
            map,
            host,
            overlay,
            hud: None,
            hud_failed: false,
            mini: None,
            mini_failed: false,
            peeking: false,
            input: windows::BackgroundInput::default(),
            multiple: screens.len() > 1,
            next_display_check: now + RETRY,
            controls,
            compatibility: Default::default(),
            program: crate::program::Program::new(&paths),
            verifying_since: crate::program::verifying_startup().then_some(now),
            updates: Updates::new(&paths),
            pending_map: None,
            downloaded: None,
            paths,
            reader,
            settings,
            game,
            automatic: game.is_some(),
            paused: false,
            guide: None,
            active: false,
            closing: false,
            track: Tracker::default(),
            revision: 0,
            switching: false,
            suspended: false,
            undo: false,
            writing: false,
            day: false,
            offered: None,
            pin: None,
            message: None,
            error: None,
            samples: VecDeque::new(),
            latency: 0,
            next_bind: now + RETRY,
            next_frame: now,
            next_render: now,
            next_hint: now + Duration::from_secs(5),
            save_at: None,
            center: true,
            configuring: false,
            editing: false,
            dirty: true,
        })
    }

    pub fn layout_changed(&mut self) {
        self.save_at = Some(Instant::now() + Duration::from_millis(450));
        self.dirty = true;
    }

    fn save_settings(&mut self) -> bool {
        self.save_at = None;
        if self.paths.demo {
            return true;
        }
        let screens = windows::screens();
        let monitor = windows::monitor(self.map.hwnd());
        let on_game = screens.len() > 1
            && self
                .game
                .is_some_and(|g| windows::monitor(g.hwnd) == monitor);
        if self.map.visible()
            && !on_game
            && let Some(bounds) = windows::client(self.map.hwnd())
        {
            self.settings
                .remember(&screens, monitor, bounds, self.map.window.is_maximized());
        }
        if self.settings.save(&self.paths.home).is_err() {
            self.error = Some("设置未保存，请检查目录权限".into());
            return false;
        }
        true
    }

    fn reset(&mut self) {
        self.track.reset();
        self.pin = None;
        self.offered = None;
        self.samples.clear();
        self.message = None;
        self.next_frame = Instant::now();
        self.hide_popup();
        if let Some(hud) = &mut self.hud {
            hud.hide();
        }
        if let Some(mini) = &mut self.mini {
            mini.hide();
        }
        self.dirty = true;
    }

    fn hints(&self) -> Hints {
        self.settings.preferences.display.current(self.multiple)
    }

    fn hide_popup(&mut self) {
        if let Some(overlay) = &mut self.overlay {
            overlay.hide();
        }
    }

    fn viewing_photo(&self) -> bool {
        self.overlay.as_ref().is_some_and(Overlay::enlarged)
    }

    fn photo_available(&self, now: Instant) -> bool {
        self.active
            && !self.peeking
            && (self.hints().cards || self.viewing_photo())
            && self.settings.preferences.alt_click
            && !self.in_map()
            && !self.writing
            && !self.suspended
            && self.overlay.as_ref().is_some_and(|overlay| {
                overlay.has_picture(self.track.card(now).map(|point| point.id.as_str()))
                    && (overlay.enlarged() || self.message.is_none())
            })
    }

    pub fn hold_input(&mut self, key: &tao::event::RawKeyEvent) {
        if let Some(hold) = self.controls.hold()
            && self
                .game
                .is_some_and(|game| game.hwnd == windows::foreground())
        {
            hold.input(key, windows::key_down);
        }
    }

    pub fn photo_input(&mut self, input: PhotoInput, target: &Target) {
        if self.photo_available(Instant::now())
            && self.region().is_some()
            && let Some(overlay) = &mut self.overlay
            && overlay.input(input, || target.cursor_position().ok().map(|p| p.cast()))
        {
            self.toggle_photo();
        }
    }

    fn toggle_photo(&mut self) {
        if self.viewing_photo() {
            self.hide_popup();
            self.dirty = true;
            return;
        }
        let Some(game) = self.region() else { return };
        if !self.active || self.in_map() || self.writing || self.suspended || self.peeking {
            return;
        }
        let Some(point) = self.track.target().filter(|p| {
            !p.image.is_empty() && (self.track.locked() || self.track.fresh(Instant::now()))
        }) else {
            self.notify("当前目标暂无可用实机图");
            return;
        };
        let prefs = &self.settings.preferences;
        let data = json!({
            "id": point.id,
            "name": point.name,
            "src": point.image,
            "altClick": prefs.alt_click,
            "key": prefs.keys.photo,
            "day": self.day,
        });
        if let Some(overlay) = &mut self.overlay {
            self.offered = None;
            overlay.enlarge(game, &data);
            self.dirty = true;
        }
    }

    fn attach(&mut self, game: Game, automatic: bool) {
        self.game = Some(game);
        self.automatic = automatic;
        self.paused = false;
        self.track.clear();
        self.reset();
        self.center = true;
        self.active = false;
        let screens = windows::screens();
        if screens.len() == 1 && game.active().is_some() {
            self.map.show(false);
            return;
        }
        let display = windows::monitor(game.hwnd);
        if windows::monitor(self.map.hwnd()) == display
            && let Some((area, max)) = self.settings.placement(&screens, Some(display))
        {
            if self.map.window.is_maximized() {
                self.map.window.set_maximized(false);
            }
            windows::place(self.map.hwnd(), area);
            self.map.show(true);
            if max {
                self.map.window.set_maximized(true);
            }
        } else if !self.map.visible() {
            self.map.show(true);
        }
    }

    fn detach(&mut self, manual: bool) {
        self.compatibility.reset();
        self.game = None;
        self.active = false;
        self.automatic = false;
        self.paused = manual;
        self.track.clear();
        self.reset();
        if !self.map.visible() {
            self.map.show(true);
        }
    }

    fn region(&self) -> Option<Bounds> {
        if self.guide.is_some() {
            None
        } else {
            self.game.and_then(Game::active)
        }
    }

    fn card(&self, now: Instant) -> Option<&Point> {
        if !self.hints().cards
            || self.peeking
            || self.writing
            || self.message.is_some()
            || self.viewing_photo()
        {
            return None;
        }
        if let Some((id, end)) = &self.pin
            && now < *end
            && windows::foreground() == self.map.hwnd()
        {
            return self.track.target().filter(|p| p.id == *id);
        }
        if !self.paths.demo && self.region().is_none() {
            return None;
        }
        self.track.card(now)
    }

    fn in_map(&self) -> bool {
        self.paths.demo || self.settings.preferences.map_card || self.pin.is_some()
    }

    fn collect_id(&self, now: Instant) -> Option<&str> {
        let point = self.card(now)?;
        let visible = if self.in_map() {
            self.map.visible()
        } else {
            self.overlay.as_ref().is_some_and(Overlay::visible)
        };
        (visible && self.offered.as_ref() == Some(&point.id)).then_some(point.id.as_str())
    }

    fn open_map(&mut self) {
        if !self.paths.demo {
            let now = Instant::now();
            let pin = self
                .collect_id(now)
                .map(|id| (id.to_string(), now + Duration::from_secs(10)));
            self.active = false;
            self.reset();
            self.pin = pin;
        }
        self.center = true;
        self.map.focus();
        self.dirty = true;
    }

    fn notify(&mut self, text: impl Into<String>) {
        self.message = Some((text.into(), Instant::now() + Duration::from_millis(1300)));
        self.dirty = true;
    }

    fn manual_save(&mut self, id: &str, value: bool) {
        if self.writing {
            return;
        }
        self.writing = true;
        self.reset();
        self.map.eval(&format!(
            "desktop.save({},{},{value})",
            json!(id),
            self.revision
        ));
    }

    fn finish_guide(&mut self) {
        if let Some(guide) = self.guide.take() {
            let focused = windows::foreground() == guide.view().hwnd();
            guide.view().show(false);
            match guide {
                Guide::Calibration(_) => {
                    if let Some(game) = self.game.filter(|g| g.exists()) {
                        windows::focus(game.hwnd);
                    }
                }
                Guide::Mini { restore_map, .. } => {
                    if restore_map {
                        self.map.show(true);
                    }
                    if focused && !cfg!(test) {
                        self.map.focus();
                    }
                }
            }
        }
    }

    pub fn close(&mut self, id: WindowId) {
        if self.map.window.id() == id {
            self.closing = true;
        } else if self
            .guide
            .as_ref()
            .is_some_and(|v| v.view().window.id() == id)
        {
            self.finish_guide();
        }
    }

    pub fn event(&mut self, event: Event, target: &Target) {
        match event {
            Event::Ui(cmd) => self.ui(cmd, target),
            Event::Frame(epoch, reply) if self.reader.current(epoch) => self.receive(reply),
            Event::Stopped(epoch) if self.reader.current(epoch) => {
                self.reader.failed(Instant::now());
                self.reset();
            }
            Event::Stopped(_) | Event::Frame(_, _) => {}
        }
    }

    fn receive(&mut self, reply: Reply) {
        if reply.ready {
            self.reader.connected();
            self.dirty = true;
            return;
        }
        let Some((generation, start)) = self.reader.pending.take() else {
            return;
        };
        if self.track.generation != generation || !self.paths.demo && self.region().is_none() {
            return;
        }
        let now = Instant::now();
        self.latency = start.elapsed().as_millis();
        if let Some(message) = reply.error {
            self.error = Some(format!("识别失败 · {message}"));
            self.next_frame = now + Duration::from_millis(700);
        } else if self
            .error
            .as_ref()
            .is_some_and(|s| s.starts_with("识别失败"))
        {
            self.error = None;
        }
        let fresh = reply.fix.filter(|_| start.elapsed() <= TTL);
        if fresh.is_some() {
            if self.track.position.is_none() {
                self.center = true;
            }
            if self.samples.len() == 30 {
                self.samples.pop_front();
            }
            self.samples.push_back(start);
        }
        let prefs = &self.settings.preferences;
        self.track.observe(fresh, start, prefs.filter, prefs.radius);
        if self
            .track
            .card(now)
            .is_none_or(|p| self.offered.as_ref() != Some(&p.id))
        {
            self.offered = None;
        }
        self.dirty = true;
    }

    fn update_compatibility(&mut self, manual: bool) {
        if self.paths.demo || cfg!(test) || self.verifying_since.is_some() {
            return;
        }
        let enabled = self.hints().peek;
        self.dirty |= self.compatibility.update(
            self.game,
            enabled,
            &self.settings.preferences.keys.peek,
            &self.paths.home,
            manual,
        );
    }

    fn shortcuts(&mut self, target: &Target) {
        if cfg!(test) {
            return;
        }
        let mut keys = Vec::new();
        let focused = windows::foreground() == self.map.hwnd();
        if self.guide.is_none() && !(focused && (self.configuring || self.editing)) {
            if !self.paths.demo {
                keys.push(Action::Bind);
            }
            if (self.active && !self.paths.demo)
                || focused && (self.game.is_some() || self.paths.demo)
            {
                keys.push(Action::Toggle);
                if !self.suspended && !self.viewing_photo() && !self.peeking {
                    keys.push(Action::Undo);
                    if self.hints().cards {
                        keys.push(Action::Collect);
                    }
                }
                if self.active && !self.paths.demo {
                    keys.push(Action::Calibrate);
                    if self.hints().peek
                        && !self.suspended
                        && !self.viewing_photo()
                        && !self.writing
                    {
                        keys.push(Action::Peek);
                    }
                    if !self.in_map() && !self.suspended && !self.peeking {
                        keys.push(Action::Photo);
                    }
                }
            }
        }
        if self.controls.update(&keys) {
            self.dirty = true;
        }
        let actions = self.controls.take();
        let hold = self.controls.hold();
        let assisted = self
            .compatibility
            .poll(hold.as_deref().map(|h| h.binding()));
        // Drain ordinary pulses even in compatibility mode so a release cannot
        // be extended by the system's initial auto-repeat delay.
        let ordinary = hold.is_some_and(|hold| hold.poll(windows::key_down));
        let peeking = assisted.unwrap_or(ordinary);
        if self.peeking != peeking {
            self.peeking = peeking;
            self.offered = None;
            self.hide_popup();
            self.dirty = true;
        }
        for action in actions {
            self.action(action, target);
        }
    }

    fn prepare_hud(&mut self, target: &Target, now: Instant) {
        if now >= self.next_display_check {
            self.next_display_check = now + RETRY;
            let multiple = windows::screens().len() > 1;
            if self.multiple != multiple {
                self.multiple = multiple;
                self.reset();
            }
        }
        let hints = self.hints();
        if !hints.mini.enabled {
            self.mini = None;
        } else if self.active && !self.paths.demo && self.mini.is_none() && !self.mini_failed {
            match Hud::mini(&mut self.host, target) {
                Ok(mini) => self.mini = Some(mini),
                Err(_) => {
                    self.mini_failed = true;
                    self.notify("置顶小窗未能打开，请在显示与提示中重新开启");
                }
            }
        }
        if !hints.bar && (!hints.peek || self.settings.preferences.keys.peek.is_empty()) {
            // Returning to the stock dual-screen profile releases the extra surface.
            self.hud = None;
            return;
        }
        if self.active && !self.paths.demo && self.hud.is_none() && !self.hud_failed {
            match Hud::new(&mut self.host, target) {
                Ok(hud) => self.hud = Some(hud),
                Err(_) => {
                    self.hud_failed = true;
                    self.notify("导航浮层未能打开，请在显示与提示中重新开启");
                }
            }
        }
    }

    fn draw_hud(&mut self, now: Instant) {
        if self.hud.is_none() && self.mini.is_none() {
            return;
        }
        let prefs = &self.settings.preferences;
        let hints = self.hints();
        let game = self.region();
        let fresh = self.track.fresh(now);
        let allow = self.active && !self.suspended && !self.viewing_photo() && !self.writing;
        let frame = game.filter(|_| allow).map(|game| hud::Frame {
            game,
            hints,
            calibration: prefs.calibration,
            expanded: self.peeking && fresh,
            locating: !fresh,
            day: self.day,
            filter: prefs.filter,
        });
        if let Some(hud) = &mut self.hud {
            if let Some(frame) = frame
                .filter(|_| self.peeking || fresh && hints.bar && self.track.target().is_some())
            {
                hud.draw(frame, &self.track);
            } else {
                hud.hide();
            }
        }
        if let Some(mini) = &mut self.mini {
            if let Some(frame) = frame.filter(|_| fresh && !self.peeking) {
                let nav = self.hud.as_ref().and_then(Hud::area);
                let card = self.overlay.as_ref().and_then(Overlay::area);
                mini.draw_mini(frame, &self.track, nav, card);
            } else {
                mini.hide();
            }
        }
    }

    pub fn tick(&mut self, target: &Target) {
        let now = Instant::now();
        self.update_map(now);
        self.update_program(now);
        if self.closing {
            return;
        }
        if self.game.is_some_and(|g| !g.exists()) {
            self.finish_guide();
            self.detach(false);
        }
        if let Some(Guide::Mini { view, started, .. }) = &self.guide {
            // An incomplete load must not leave a hidden editor blocking controls.
            if !view.visible() && now.saturating_duration_since(*started) > Duration::from_secs(8) {
                self.finish_guide();
                self.notify("置顶小窗预览未能打开，请重试");
            }
        }
        if !self.paths.demo
            && self.game.is_none()
            && self.guide.is_none()
            && !self.paused
            && self.settings.preferences.auto_bind
            && now >= self.next_bind
        {
            self.next_bind = now + RETRY;
            if let Some(game) = Game::find() {
                self.attach(game, true);
            }
        }
        self.update_compatibility(false);
        let active = self.paths.demo || self.region().is_some();
        if self.active != active {
            // Clicking a map-only card moves focus away from the game before mouse-up.
            // Keep only the same confirmed card, under the same time limit as Alt+M.
            let pin = if !active
                && self.settings.preferences.map_card
                && self.hints().cards
                && windows::foreground() == self.map.hwnd()
            {
                self.track
                    .card(now)
                    .filter(|p| self.offered.as_ref() == Some(&p.id))
                    .map(|p| (p.id.clone(), now + Duration::from_secs(10)))
            } else {
                None
            };
            self.active = active;
            self.reset();
            self.pin = pin;
            self.next_hint = now + Duration::from_secs(5);
        }
        if self
            .pin
            .as_ref()
            .is_some_and(|(_, end)| now >= *end || windows::foreground() != self.map.hwnd())
        {
            self.pin = None;
            self.offered = None;
            self.dirty = true;
        }
        self.prepare_hud(target, now);
        self.shortcuts(target);
        if self.message.as_ref().is_some_and(|(_, end)| now >= *end) {
            self.message = None;
            self.dirty = true;
        }
        if self.reader.tick(&self.paths, &self.host.proxy, now) {
            self.reset();
        }
        if self.active
            && self.reader.ready
            && self.revision != 0
            && !self.writing
            && self.reader.pending.is_none()
            && now >= self.next_frame
        {
            self.next_frame = now
                + if self.paths.demo {
                    Duration::from_millis(200)
                } else {
                    FRAME
                };
            if self
                .reader
                .request(
                    self.game,
                    self.settings.preferences.calibration,
                    self.track.generation,
                )
                .is_err()
            {
                self.reader.failed(now);
                self.reset();
            }
        }
        if self.track.last.is_some() && !self.track.fresh(now) {
            self.reset();
        }
        if self.active && !self.paths.demo && self.track.position.is_none() && now >= self.next_hint
        {
            self.notify(shortcut_hint(
                "未识别小地图",
                &self.settings.preferences.keys.calibrate,
                "校准",
            ));
            self.next_hint = now + Duration::from_secs(18);
        }
        if self.save_at.is_some_and(|t| t <= now) {
            self.save_settings();
        }
        if self.dirty || (self.active && now >= self.next_render) {
            self.render(now);
            self.draw_hud(now);
        }
        let clickable = self.photo_available(now);
        self.input
            .update(target, clickable, self.controls.hold().is_some());
        if let Some(overlay) = &mut self.overlay {
            overlay.listen(clickable);
        }
    }

    pub fn shutdown(&mut self) {
        self.program.cancel();
        self.updates.cancel();
        self.compatibility.reset();
        self.reader.stop();
        self.save_settings();
        self.controls.update(&[]);
        self.hide_popup();
        if let Some(hud) = &mut self.hud {
            hud.hide();
        }
        if let Some(mini) = &mut self.mini {
            mini.hide();
        }
    }
}
