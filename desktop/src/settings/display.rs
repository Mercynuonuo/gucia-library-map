//! Physical monitor layout is independent from the user's choice of game hints.
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    #[default]
    Auto,
    Single,
    Dual,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Anchor {
    #[default]
    Minimap,
    Top,
    Bottom,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MapSize {
    Small,
    #[default]
    Medium,
    Large,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Zoom {
    Wide,
    #[default]
    Normal,
    Close,
}

/// Thousandths of the available travel, independent of Windows scale or desktop origin.
/// Size is relative to the allowed width range of the current game client.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Mini {
    pub enabled: bool,
    pub x: u16,
    pub y: u16,
    pub size: u16,
    pub opacity: u8,
    pub zoom: Zoom,
}

impl Default for Mini {
    fn default() -> Self {
        Self {
            enabled: false,
            x: 1000,
            y: 1000,
            size: 333,
            opacity: 90,
            zoom: Zoom::Close,
        }
    }
}

impl Mini {
    pub fn normalized(mut self) -> Self {
        self.x = self.x.min(1000);
        self.y = self.y.min(1000);
        self.size = self.size.min(1000);
        self.opacity = self.opacity.clamp(50, 100);
        self
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Hints {
    pub bar: bool,
    pub peek: bool,
    pub cards: bool,
    pub directions: bool,
    pub anchor: Anchor,
    pub opacity: u8,
    pub size: MapSize,
    pub zoom: Zoom,
    #[serde(default)]
    pub mini: Mini,
}

impl Hints {
    fn defaults(single: bool) -> Self {
        Self {
            bar: single,
            peek: single,
            cards: true,
            directions: true,
            anchor: Anchor::Minimap,
            opacity: 85,
            size: MapSize::Medium,
            zoom: Zoom::Normal,
            mini: Mini::default(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Display {
    pub mode: Mode,
    pub single: Hints,
    pub dual: Hints,
}

impl Default for Display {
    fn default() -> Self {
        Self {
            mode: Mode::Auto,
            single: Hints::defaults(true),
            dual: Hints::defaults(false),
        }
    }
}

impl Display {
    pub fn single_screen(self, multiple: bool) -> bool {
        self.mode == Mode::Single || (self.mode == Mode::Auto && !multiple)
    }

    pub fn current(self, multiple: bool) -> Hints {
        if self.single_screen(multiple) {
            self.single
        } else {
            self.dual
        }
    }

    pub fn normalized(mut self) -> Self {
        for hints in [&mut self.single, &mut self.dual] {
            hints.mini = hints.mini.normalized();
            if !matches!(hints.opacity, 60 | 75 | 85 | 95) {
                hints.opacity = 85;
            }
        }
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_profiles_keep_their_switches_and_do_not_enable_mini() {
        let mut display = Display::default();
        display.single.bar = false;
        display.dual.opacity = 75;
        let mut old = serde_json::to_value(display).unwrap();
        for key in ["single", "dual"] {
            old[key].as_object_mut().unwrap().remove("mini");
        }
        let mut restored: Display = serde_json::from_value(old).unwrap();
        assert_eq!(restored, display);
        assert!(!restored.single.mini.enabled && !restored.dual.mini.enabled);
        restored.single.mini = Mini {
            enabled: true,
            x: 117,
            y: 221,
            size: 864,
            opacity: 71,
            zoom: Zoom::Wide,
        };
        let saved: Display =
            serde_json::from_value(serde_json::to_value(restored).unwrap()).unwrap();
        assert_eq!(saved.current(false), restored.single);
        assert_eq!(saved.current(true), display.dual);
        assert!(!saved.single.bar && saved.single.peek && saved.single.cards);
        assert_eq!(saved.single.opacity, 85);
    }

    #[test]
    fn mini_bounds_survive_out_of_range_config() {
        let mut d = Display::default();
        d.dual.mini =
            serde_json::from_str(r#"{"x":35000,"y":1001,"size":1234,"opacity":0}"#).unwrap();
        let m = d.normalized().dual.mini;
        assert_eq!((m.x, m.y, m.size, m.opacity), (1000, 1000, 1000, 50));
        assert!(!m.enabled);
    }

    #[test]
    fn auto_respects_monitors_and_keeps_separate_hints() {
        let mut display = Display::default();
        let dual = display.current(true);
        assert!(dual.cards && dual.directions && !dual.bar && !dual.peek);
        assert!(display.current(false).bar && display.current(false).peek);
        display.mode = Mode::Single;
        display.single.cards = false;
        display.single.opacity = 0;
        assert!(!display.current(true).cards);
        assert_eq!(display.normalized().single.opacity, 85);
        display.mode = Mode::Dual;
        assert_eq!(display.current(false), dual);
        display.mode = Mode::Auto;
        assert!(!display.current(false).cards);
        assert_eq!(display.current(true), dual);
        assert_eq!(
            serde_json::from_str::<Display>(&serde_json::to_string(&display).unwrap()).unwrap(),
            display
        );
    }
}
