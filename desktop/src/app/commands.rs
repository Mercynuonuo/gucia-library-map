//! Translate desktop controls and WebView messages into state transitions.
use super::{App, Guide, Target};
use crate::{
    controls::Action,
    settings::{RADII, valid_calibration},
    shell::{Command, Page},
    windows::{self, Game},
};
use serde_json::json;
use std::time::Instant;

impl App {
    pub(super) fn action(&mut self, action: Action, target: &Target) {
        if self.guide.is_some() || self.closing {
            return;
        }
        use Action::*;
        match action {
            Exit => self.closing = true,
            Open => self.open_map(),
            Bind if !self.paths.demo => {
                if let Some(game) = Game::external(windows::foreground()) {
                    if Some(game) == self.game {
                        self.detach(true);
                    } else if game.active().is_some() {
                        self.attach(game, false);
                    }
                }
            }
            Connect if !self.paths.demo => {
                self.paused = false;
                if let Some(game) = Game::find() {
                    self.attach(game, false)
                } else {
                    self.notify("暂未发现游戏窗口")
                }
            }
            Detach if !self.paths.demo => self.detach(true),
            Toggle => {
                if self.paths.demo {
                    self.center = true;
                } else if let Some(game) = self.game
                    && windows::foreground() == self.map.hwnd()
                {
                    if self
                        .settings
                        .preferences
                        .display
                        .single_screen(self.multiple)
                        || windows::monitor(game.hwnd) == windows::monitor(self.map.hwnd())
                    {
                        self.map.show(false);
                    }
                    windows::focus(game.hwnd);
                } else {
                    self.open_map();
                }
            }
            Calibrate if !self.paths.demo => {
                if let Some(area) = self.region() {
                    self.reset();
                    match self.host.view(
                        target,
                        Page::Calibrate,
                        area,
                        self.settings.preferences.calibration,
                    ) {
                        Ok(guide) => {
                            guide.focus();
                            self.guide = Some(Guide::Calibration(guide));
                        }
                        Err(_) => self.notify("无法打开校准窗口"),
                    }
                }
            }
            Collect => {
                if let Some(id) = self.collect_id(Instant::now()).map(str::to_owned) {
                    self.manual_save(&id, true);
                }
            }
            Photo => self.toggle_photo(),
            Compatibility => self.update_compatibility(true),
            ChooseMap | CheckMap | AutoUpdate | OnlineMap | OfflineMap | PreviousMap
            | CancelUpdate
                if !self.paths.demo =>
            {
                self.map_action(action)
            }
            RestartReader if !self.paths.demo => {
                self.reset();
                self.reader.restart(&self.paths, &self.host.proxy);
                self.notify("正在重启定位");
            }
            AltClick => {
                self.settings.preferences.alt_click = !self.settings.preferences.alt_click;
                self.reset();
                self.layout_changed();
            }
            Undo if self.undo && !self.suspended && !self.viewing_photo() && !self.peeking => {
                self.manual_save("", false)
            }
            Center => self.center = true,
            Detail => {
                if let Some(point) = self.track.target() {
                    self.pin = None;
                    self.map
                        .eval(&format!("desktop.detail({})", json!(point.id)));
                }
            }
            Follow => {
                let prefs = &mut self.settings.preferences;
                prefs.follow = !prefs.follow;
                self.center = prefs.follow;
                self.layout_changed();
            }
            AutoBind if !self.paths.demo => {
                let on = !self.settings.preferences.auto_bind;
                self.settings.preferences.auto_bind = on;
                if !on && self.automatic {
                    self.detach(false);
                }
                self.paused = false;
                self.next_bind = Instant::now();
                self.layout_changed();
            }
            MapCard if !self.paths.demo => {
                self.settings.preferences.map_card = !self.settings.preferences.map_card;
                self.reset();
                self.layout_changed();
            }
            _ => {}
        }
        self.dirty = true;
    }

    pub(super) fn ui(&mut self, command: Command, target: &Target) {
        if self.switching && !matches!(command, Command::PageReady) {
            return;
        }
        match command {
            Command::PageReady => {
                self.switching = false;
                self.program.dirty = true;
            }
            Command::Program { request } if !self.paths.demo => self.program_action(request),
            Command::Seeded if !self.paths.demo => {
                let pending = self.paths.home.join("initial-map.json");
                let imported = self.paths.home.join("initial-map.imported.json");
                if pending.is_file() && !imported.exists() {
                    let _ = std::fs::rename(pending, imported);
                }
            }
            Command::Theme { day } => {
                self.day = day;
                windows::theme(self.map.hwnd(), day);
            }
            Command::Display { value } => {
                self.settings.preferences.display = value.normalized();
                self.hud_failed = false;
                self.mini_failed = false;
                self.reset();
                self.layout_changed();
            }
            Command::HudReady => {
                if let Some(hud) = &mut self.hud {
                    hud.ready();
                }
            }
            Command::MiniReady => {
                if let Some(mini) = &mut self.mini {
                    mini.ready();
                }
            }
            Command::EditMini => self.edit_mini(target),
            Command::MiniEditorReady => self.preview_mini(),
            Command::MiniResult { value } => self.finish_mini(value),
            Command::Sync {
                revision,
                points,
                locked,
                suspended,
                undo,
            } => {
                self.revision = revision;
                self.suspended = suspended;
                self.undo = undo;
                self.track.replace_points(
                    points,
                    locked.as_deref(),
                    self.settings.preferences.filter,
                );
                // Never invalidate a success toast just because our own save refreshed layers.
                let message = self.message.take();
                self.reset();
                self.message = message;
            }
            Command::Action { action } => self.action(action, target),
            Command::Filter { value } => {
                self.settings.preferences.filter = value;
                self.track.select(value);
                self.reset();
                self.layout_changed();
            }
            Command::Radius { value } if RADII.contains(&value) => {
                self.settings.preferences.radius = value;
                self.reset();
                self.layout_changed();
            }
            Command::Saved { message } => {
                self.writing = false;
                self.notify(message);
            }
            Command::Recording { active } => {
                self.configuring = active;
                if active {
                    self.controls.update(&[]);
                }
            }
            Command::Editing { active } => {
                self.editing = active;
                if active && windows::foreground() == self.map.hwnd() {
                    self.controls.update(&[]);
                }
            }
            Command::Keys { value } => {
                let reset = value.is_none();
                let keys = value.unwrap_or_default();
                let result = self.controls.configure(&keys, reset);
                let response = match result {
                    Ok(()) => {
                        self.settings.preferences.keys = keys;
                        self.save_settings();
                        json!({"ok": true, "keys": self.settings.preferences.keys, "reset": reset})
                    }
                    Err(error) => json!({"ok": false, "error": error}),
                };
                self.map
                    .eval(&format!("window.desktop?.keysResult({response})"));
            }
            Command::Popup {
                height,
                photo,
                id,
                generation,
            } => {
                if let Some(game) = self.region()
                    && !self.in_map()
                    && self.hints().cards
                    && !self.peeking
                    && !self.viewing_photo()
                {
                    let valid = self.card(Instant::now()).is_some_and(|p| {
                        id.as_ref() == Some(&p.id) && generation == Some(self.track.generation)
                    });
                    if (valid || (id.is_none() && self.message.is_some()))
                        && let Some(overlay) = &mut self.overlay
                    {
                        overlay.measure(height, id.zip(photo));
                        overlay.place(game);
                    }
                }
            }
            Command::Offered { id, generation } => {
                if self.track.generation == generation
                    && self.card(Instant::now()).is_some_and(|p| p.id == id)
                {
                    self.offered = Some(id);
                }
            }
            Command::Error { message } => self.error = Some(message),
            Command::Calibrated { value } if matches!(self.guide, Some(Guide::Calibration(_))) => {
                if value.is_none_or(valid_calibration) {
                    self.settings.preferences.calibration = value;
                    self.track.clear();
                    self.center = true;
                    self.layout_changed();
                }
                self.finish_guide();
            }
            Command::Cancel if matches!(self.guide, Some(Guide::Calibration(_))) => {
                self.finish_guide()
            }
            _ => {}
        }
        self.dirty = true;
    }
}
