//! Build the toolbar, map and game card from one tracking snapshot.
use super::{App, shortcut_hint};
use serde_json::{Value, json};
use std::time::{Duration, Instant};

impl App {
    fn status(&self, now: Instant) -> (String, String) {
        if let Some(message) = self.reader.status() {
            return (message.into(), String::new());
        }
        if let Some(message) = &self.error {
            return (message.clone(), String::new());
        }
        if self.revision == 0 || !self.reader.ready {
            return ("正在建立地图索引".into(), String::new());
        }
        if let Some((notice, _)) = &self.message {
            return (notice.clone(), String::new());
        }
        if self.paths.demo {
            return ("截图演示 · 临时进度".into(), String::new());
        }
        let keys = &self.settings.preferences.keys;
        let status = if self.paused {
            return (shortcut_hint("已解除", &keys.bind, "绑定"), String::new());
        } else if self.game.is_none() && self.settings.preferences.auto_bind {
            "等待白银之城启动"
        } else if self.game.is_none() {
            return (shortcut_hint("未连接", &keys.bind, "绑定"), String::new());
        } else if !self.active {
            return (
                shortcut_hint("已连接", &keys.toggle, "返回游戏"),
                String::new(),
            );
        } else if !self.track.fresh(now) {
            "正在重新定位"
        } else {
            "实时定位"
        };
        let mut rate = String::new();
        if self.active && self.track.fresh(now) && self.samples.len() > 1 {
            let elapsed = self
                .samples
                .back()
                .unwrap()
                .duration_since(self.samples[0])
                .as_secs_f64();
            rate = format!(
                "{:.1} Hz",
                (self.samples.len() - 1) as f64 / elapsed.max(0.001)
            );
        }
        (status.into(), rate)
    }

    pub(super) fn render(&mut self, now: Instant) {
        self.dirty = false;
        self.next_render = now + Duration::from_millis(250);
        if self.revision == 0 {
            return;
        }
        let live = self.active && self.track.fresh(now);
        let (status, hz) = self.status(now);
        let target = self.track.target();
        let prefs = &self.settings.preferences;
        let mut coordinates = String::new();
        let locked = self.track.locked();
        let mut near = if let Some(p) = target.filter(|_| locked) {
            format!("已锁定     /     {}   ·   {}     等待定位", p.name, p.id)
        } else if !self.track.has_points() {
            "请在左侧开启需要提示的资源".to_string()
        } else {
            "右键点位锁定，再次右键取消　　收录后自动恢复最近点追踪".to_string()
        };
        let mut info = Value::Null;
        let mut card = Value::Null;
        if let Some(at) = self.track.position {
            let nav = at.navigation(target);
            info = json!({"x": at.x, "y": at.y, "heading": at.heading, "nav": nav});
            let timing = if self.paths.demo {
                "演示".into()
            } else if live {
                format!("识别  {} ms", self.latency)
            } else {
                "上次定位".into()
            };
            coordinates = format!("{timing}     /     底图   {:.0}  ·  {:.0}", at.x, at.y);
            if let Some(p) = target {
                let (name, area) = p.name.split_once('-').unwrap_or((&p.name, ""));
                near = format!(
                    "{}     /     {name}   ·   {}      {area}     {:.1} px",
                    if locked {
                        "已锁定"
                    } else {
                        "最近未收录"
                    },
                    p.id,
                    p.distance(at)
                );
                if self.card(now).is_some() {
                    card = json!({
                        "point": p,
                        "day": self.day,
                        "generation": self.track.generation,
                        "distance": p.distance(at),
                        "direction": nav.text,
                        "keys": prefs.keys,
                        "altClick": prefs.alt_click,
                    });
                }
            } else {
                near = "当前筛选下没有未收录点，请检查左侧显示和区域".into();
            }
        }
        if self.hints().cards
            && !self.peeking
            && let Some((message, _)) = &self.message
        {
            card = json!({"message": message, "day": self.day});
        }
        if self.suspended {
            near = "正在查看地图内容，返回地表地图后继续追踪".into();
        }
        if !self.controls.conflicts.is_empty() {
            coordinates = format!("快捷键占用   {}", self.controls.conflicts.join(" / "));
        }
        let center = self.center
            && self.track.position.is_some()
            && (self.paths.demo || prefs.follow || !self.active);
        if self.track.position.is_some() {
            self.center = false;
        }
        let in_map = self.in_map();
        let state = json!({
            "prefs": prefs,
            "multiple": self.multiple,
            "connected": self.game.is_some(),
            "compatibility": self.compatibility.status(),
            "folder": self.paths.map.file_name().map(|v| v.to_string_lossy()),
            "updates": self.updates.view(),
            "program": self.program.take_state(),
            "appVersion": env!("CARGO_PKG_VERSION"),
            "waitingToSwitch": self.downloaded.is_some() || self.pending_map.is_some(),
            "demo": self.paths.demo,
            "epoch": self.revision,
            "status": status,
            "hz": hz,
            "live": live,
            "near": near,
            "coordinates": coordinates,
            "fix": if self.suspended { &Value::Null } else { &info },
            "locked": locked,
            "target": target.map(|p| &p.id),
            "hasPhoto": target.is_some_and(|p| !p.image.is_empty()),
            "center": center,
            "follow": prefs.follow && live,
            "collect": self.collect_id(now).is_some(),
            "undo": self.undo && !self.writing && !self.suspended && !self.viewing_photo() && !self.peeking,
            "card": if in_map { &card } else { &Value::Null },
        });
        self.map.eval(&format!("window.desktop?.update({state})"));
        if let Some(game) = self.region()
            && !in_map
            && let Some(overlay) = &mut self.overlay
        {
            if overlay.enlarged() {
                overlay.place(game);
            } else if !card.is_null() {
                overlay.card(game, &card);
            } else {
                overlay.hide();
            }
        } else {
            self.hide_popup();
        }
    }
}
