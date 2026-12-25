//! Only the explicit placement preview accepts input. Keep the actual game
//! window permanently passive, including while editing a different profile.
use super::{App, Guide, Target};
use crate::{
    hud::{Frame, Hud},
    settings::display::Mini,
    shell::Page,
    windows,
};

#[cfg(test)]
mod tests;

impl App {
    pub(super) fn edit_mini(&mut self, target: &Target) {
        if self.guide.is_some() || self.writing || self.closing || self.revision == 0 {
            return;
        }
        let area = self
            .game
            .filter(|g| g.exists() && windows::visible(g.hwnd))
            .and_then(|g| windows::client(g.hwnd))
            .filter(|r| r.width >= 620 && r.height >= 360)
            .or_else(|| {
                windows::screens()
                    .into_iter()
                    .find(|s| s.primary)
                    .map(|s| s.work)
            });
        let Some(area) = area.filter(|r| r.width >= 620 && r.height >= 360) else {
            self.notify("请先连接显示器再调整小窗");
            return;
        };
        #[cfg(test)]
        let area = crate::settings::Bounds {
            x: -16000,
            y: -16000,
            width: area.width.min(1280),
            height: area.height.min(720),
        };
        self.reset();
        let single = self
            .settings
            .preferences
            .display
            .single_screen(self.multiple);
        match self.host.view(target, Page::MiniEditor, area, None) {
            Ok(view) => {
                self.guide = Some(Guide::Mini {
                    view,
                    single,
                    area,
                    started: std::time::Instant::now(),
                    restore_map: false,
                });
            }
            Err(_) => self.notify("无法打开置顶小窗预览"),
        }
    }

    pub(super) fn preview_mini(&mut self) {
        let Some(Guide::Mini {
            view,
            single,
            area,
            restore_map,
            ..
        }) = &mut self.guide
        else {
            return;
        };
        let prefs = &self.settings.preferences;
        let hints = if *single {
            prefs.display.single
        } else {
            prefs.display.dual
        };
        Hud::preview(
            view,
            Frame {
                game: *area,
                hints,
                calibration: prefs.calibration,
                expanded: true,
                locating: false,
                day: self.day,
                filter: prefs.filter,
            },
            &self.track,
        );
        if cfg!(test) {
            view.show(true);
        } else {
            view.focus();
            // On one monitor, let the player position the preview against the
            // actual game. The decoded map can still serve tiles while hidden.
            if self.map.visible()
                && self.game.is_some_and(|game| {
                    windows::visible(game.hwnd)
                        && windows::monitor(game.hwnd) == windows::monitor(self.map.hwnd())
                })
            {
                *restore_map = true;
                self.map.show(false);
            }
        }
    }

    pub(super) fn finish_mini(&mut self, value: Option<Mini>) {
        let Some(Guide::Mini { single, .. }) = self.guide else {
            return;
        };
        if let Some(value) = value {
            let display = &mut self.settings.preferences.display;
            let hints = if single {
                &mut display.single
            } else {
                &mut display.dual
            };
            // Preview, reset and save never opt a player into the feature.
            let enabled = hints.mini.enabled;
            hints.mini = Mini {
                enabled,
                ..value.normalized()
            };
            self.mini_failed = false;
            self.layout_changed();
            self.notify(if enabled {
                "置顶小窗布局已保存"
            } else {
                "布局已保存，置顶小窗仍关闭"
            });
        }
        self.finish_guide();
    }
}
