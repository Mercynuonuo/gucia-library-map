pub mod display;
use self::display::Display;
use crate::{controls::Bindings, tracking::Filter};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone)]
pub struct Screen {
    pub handle: isize,
    pub name: String,
    pub primary: bool,
    pub work: Bounds,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Layout {
    pub screen: String,
    // Relative to the display's work area, excluding the title bar and taskbar.
    pub bounds: Bounds,
    pub work_width: i32,
    pub work_height: i32,
    pub maximized: bool,
}

impl Layout {
    pub fn fitted(&self, work: Bounds) -> Bounds {
        let ratio = |value: i32, new: i32, old: i32| {
            (value as f64 * new as f64 / old.max(1) as f64).round() as i32
        };
        let width = ratio(self.bounds.width, work.width, self.work_width)
            .max(800)
            .min(work.width);
        let height = ratio(self.bounds.height, work.height, self.work_height)
            .max(540)
            .min(work.height - 42);
        let x = ratio(self.bounds.x, work.width, self.work_width).clamp(0, work.width - width);
        let y =
            ratio(self.bounds.y, work.height, self.work_height).clamp(32, work.height - height - 8);
        Bounds {
            x: work.x + x,
            y: work.y + y,
            width,
            height,
        }
    }
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(default)]
pub struct Preferences {
    pub auto_bind: bool,
    pub follow: bool,
    pub map_card: bool,
    pub alt_click: bool,
    pub display: Display,
    pub keys: Bindings,
    pub radius: u16,
    pub filter: Filter,
    pub calibration: Option<[f64; 3]>,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            auto_bind: true,
            follow: true,
            map_card: false,
            alt_click: true,
            display: Display::default(),
            keys: Bindings::default(),
            radius: 45,
            filter: Filter::Selected,
            calibration: None,
        }
    }
}

pub const RADII: [u16; 6] = [20, 30, 45, 70, 100, 150];

pub fn valid_calibration([x, y, d]: [f64; 3]) -> bool {
    (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y) && (0.01..=0.4).contains(&d)
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub preferences: Preferences,
    pub dual: Option<Layout>,
    pub single: Option<Layout>,
}

impl Settings {
    pub fn read(root: &Path) -> Result<Self> {
        let path = root.join("settings.json");
        if !path.exists() {
            return Ok(Self::default());
        }
        let mut settings: Self = serde_json::from_slice(&fs::read(&path)?)
            .with_context(|| format!("设置损坏，请备份并检查 {}", path.display()))?;
        let p = &mut settings.preferences;
        if !RADII.contains(&p.radius) {
            p.radius = 45
        }
        p.calibration = p.calibration.filter(|v| valid_calibration(*v));
        p.display = p.display.normalized();
        if !p.keys.valid() {
            p.keys = Bindings::default();
        }
        Ok(settings)
    }

    pub fn save(&self, root: &Path) -> Result<()> {
        let tmp = root.join("settings.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(self)?)?;
        fs::rename(&tmp, root.join("settings.json"))?;
        Ok(())
    }

    pub fn placement(&self, screens: &[Screen], game: Option<isize>) -> Option<(Bounds, bool)> {
        let saved = if screens.len() > 1 {
            &self.dual
        } else {
            &self.single
        };
        let screen = screens
            .iter()
            .filter(|s| screens.len() == 1 || Some(s.handle) != game)
            .max_by_key(|s| {
                (
                    saved.as_ref().is_some_and(|v| v.screen == s.name),
                    !s.primary,
                )
            })?;
        let work = screen.work;
        if let Some(layout) = saved.as_ref().filter(|v| v.screen == screen.name) {
            return Some((layout.fitted(work), layout.maximized));
        }
        let width = (work.width - 20).min(1420);
        let height = (work.height - 56).min(900);
        Some((
            Bounds {
                x: work.x + (work.width - width) / 2,
                y: work.y + (work.height - height) / 2 + 12,
                width,
                height,
            },
            false,
        ))
    }

    pub fn remember(
        &mut self,
        screens: &[Screen],
        display: isize,
        client: Bounds,
        maximized: bool,
    ) {
        let Some(current) = screens.iter().find(|s| s.handle == display) else {
            return;
        };
        let saved = if screens.len() > 1 {
            &mut self.dual
        } else {
            &mut self.single
        };
        if maximized && let Some(layout) = saved.as_mut().filter(|s| s.screen == current.name) {
            layout.maximized = true;
            return;
        }
        *saved = Some(Layout {
            screen: current.name.clone(),
            bounds: Bounds {
                x: client.x - current.work.x,
                y: client.y - current.work.y,
                ..client
            },
            work_width: current.work.width,
            work_height: current.work.height,
            maximized,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrate_and_roundtrip_shortcuts_without_changing_preferences() {
        let mut settings: Settings = serde_json::from_str(
            r#"{"preferences":{"map_card":true,"radius":70,"auto_bind":false}}"#,
        )
        .unwrap();
        assert_eq!(settings.preferences.keys, Bindings::default());
        assert!(settings.preferences.alt_click);
        settings.preferences.keys.collect = "Alt+Q".into();
        settings.preferences.keys.undo = "Ctrl+Z".into();
        settings.preferences.keys.photo = "F6".into();
        settings.preferences.alt_click = false;
        let folder = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-settings");
        fs::create_dir_all(&folder).unwrap();
        settings.save(&folder).unwrap();
        let mut loaded = Settings::read(&folder).unwrap();
        assert_eq!(loaded.preferences.keys, settings.preferences.keys);
        loaded.preferences.keys = Bindings::default();
        loaded.save(&folder).unwrap();
        let prefs = Settings::read(&folder).unwrap().preferences;
        assert_eq!(prefs.keys, Bindings::default());
        assert_eq!(prefs.radius, 70);
        assert!(prefs.map_card && !prefs.alt_click && !prefs.auto_bind);
    }

    #[test]
    fn restore_portrait_on_the_left_and_keep_single_display_separate() {
        let main = Screen {
            handle: 1,
            name: "main".into(),
            primary: true,
            work: Bounds {
                x: 0,
                y: 0,
                width: 2560,
                height: 1392,
            },
        };
        let side = Screen {
            handle: 2,
            name: "side".into(),
            primary: false,
            work: Bounds {
                x: -1440,
                y: -680,
                width: 1440,
                height: 2512,
            },
        };
        let screens = [main.clone(), side.clone()];
        let wanted = Bounds {
            x: -1435,
            y: 306,
            width: 1420,
            height: 900,
        };
        let mut s = Settings::default();
        s.remember(&screens, 2, wanted, false);
        s.remember(std::slice::from_ref(&main), 1, main.work, false);
        assert_eq!(s.placement(&screens, Some(1)), Some((wanted, false)));
        assert!(s.placement(&screens, Some(2)).unwrap().0.x >= 0);
        s.remember(&screens, 2, side.work, true);
        assert_eq!(s.placement(&screens, None), Some((wanted, true)));
        let work = Bounds {
            x: 0,
            y: 0,
            width: 1152,
            height: 2010,
        };
        assert_eq!(
            s.dual.unwrap().fitted(work),
            Bounds {
                x: 4,
                y: 789,
                width: 1136,
                height: 720
            }
        );
    }
}
