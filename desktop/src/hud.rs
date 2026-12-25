//! The bar and held map share one surface. A separate, optional miniature
//! reuses the same canvas renderer, decoded base image and location snapshot.
pub mod mini;

use crate::{
    Event,
    settings::{
        Bounds,
        display::{Anchor, Hints, MapSize, Zoom},
    },
    shell::{Host, Page, View},
    tracking::{Filter, Fix, Tracker},
    windows,
};
use anyhow::Result;
use serde_json::json;
use tao::event_loop::EventLoopWindowTarget;

pub struct Hud {
    view: View,
    ready: bool,
    shown: Option<(Bounds, u8)>,
    last: String,
}

#[derive(Clone, Copy)]
pub struct Frame {
    pub game: Bounds,
    pub hints: Hints,
    pub calibration: Option<[f64; 3]>,
    pub expanded: bool,
    pub locating: bool,
    pub day: bool,
    pub filter: Filter,
}

// All positions are physical client pixels, including negative monitor origins.
fn capture(game: Bounds, calibration: Option<[f64; 3]>) -> Bounds {
    let w = f64::from(game.width);
    let h = f64::from(game.height);
    let scale = (w / 2560.).min(h / 1440.);
    let (x, y, side) = match calibration {
        Some([x, y, d]) => (w * x, h * y, h * d),
        None => (255. * scale, 189. * scale, 216. * scale),
    };
    // A buffer covers rounded crop edges and the minimap rim.
    let radius = (side * 0.5 + 18. * scale).ceil() as i32 + 2;
    Bounds {
        x: game.x + x.round() as i32 - radius,
        y: game.y + y.round() as i32 - radius,
        width: 2 * radius,
        height: 2 * radius,
    }
}

fn overlaps(a: Bounds, b: Bounds) -> bool {
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

fn layout(frame: Frame) -> Option<Bounds> {
    let game = frame.game;
    let avoid = capture(game, frame.calibration);
    let center_x = game.x + game.width / 2;
    let center_y = game.y + game.height / 2;
    let scale = (game.width as f64 / 1920.).min(game.height as f64 / 1080.);
    let pad = (game.width.min(game.height) * 4 / 100).max(8);
    let (w, h, x, y) = if frame.expanded {
        let frac = match frame.hints.size {
            MapSize::Small => 44,
            MapSize::Medium => 54,
            MapSize::Large => 65,
        };
        let height = (game.height * frac / 100).min((game.width - 2 * pad) * 10 / 16);
        let width = height * 16 / 10;
        (width, height, center_x - width / 2, center_y - height / 2)
    } else {
        let width = ((420. * scale.max(0.92)).round() as i32).min(game.width - 2 * pad);
        let height = width * 58 / 420;
        let (x, y) = match frame.hints.anchor {
            Anchor::Minimap => (
                avoid.x + avoid.width + pad,
                avoid.y + (avoid.height - height) / 2,
            ),
            Anchor::Top => (center_x - width / 2, game.y + pad),
            Anchor::Bottom => (center_x - width / 2, game.y + game.height - height - pad),
        };
        (width, height, x, y)
    };
    // A custom calibration can place the source anywhere. Try the preferred
    // position, then the remaining sides. Shrink a held map as a last resort.
    for percent in [100, 85, 70, 55] {
        let width = w * percent / 100;
        let height = h * percent / 100;
        let x = (x + (w - width) / 2).clamp(game.x + pad, game.x + game.width - width - pad);
        let y = (y + (h - height) / 2).clamp(game.y + pad, game.y + game.height - height - pad);
        for (x, y) in [
            (x, y),
            (avoid.x + avoid.width, y),
            (avoid.x - width, y),
            (x, avoid.y + avoid.height),
            (x, avoid.y - height),
        ] {
            let rect = Bounds {
                x,
                y,
                width,
                height,
            };
            if x >= game.x + pad
                && y >= game.y + pad
                && x + width <= game.x + game.width - pad
                && y + height <= game.y + game.height - pad
                && !overlaps(rect, avoid)
            {
                return Some(rect);
            }
        }
        if !frame.expanded {
            break;
        }
    }
    None
}

impl Hud {
    pub fn new(host: &mut Host, target: &EventLoopWindowTarget<Event>) -> Result<Self> {
        Self::create(host, target, Page::Hud)
    }

    pub fn mini(host: &mut Host, target: &EventLoopWindowTarget<Event>) -> Result<Self> {
        Self::create(host, target, Page::Mini)
    }

    fn create(host: &mut Host, target: &EventLoopWindowTarget<Event>, page: Page) -> Result<Self> {
        let view = host.view(
            target,
            page,
            Bounds {
                x: -16000,
                y: -16000,
                width: 420,
                height: 58,
            },
            None,
        )?;
        Ok(Self {
            view,
            ready: false,
            shown: None,
            last: String::new(),
        })
    }

    pub fn ready(&mut self) {
        self.ready = true;
        self.last.clear();
    }

    pub fn area(&self) -> Option<Bounds> {
        self.shown.map(|(area, _)| area)
    }

    pub fn hide(&mut self) {
        if self.shown.take().is_some() {
            self.view.show(false);
            self.view.eval("window.hud?.clear()");
            self.last.clear();
        }
    }

    pub fn draw(&mut self, frame: Frame, track: &Tracker) {
        if !self.ready {
            return;
        }
        let Some(area) = layout(frame) else {
            return self.hide();
        };
        if frame.locating {
            // A deliberate hold gets feedback even before the first fix. Never
            // present an old position or bearing as live navigation.
            let value = json!({"locating":true,"day":frame.day,"expanded":false});
            self.present(area, frame.hints.opacity, value.to_string());
            return;
        }
        let Some(at) = track.position else {
            return self.hide();
        };
        let value = Self::snapshot(frame, track, at, frame.hints.zoom);
        self.present(area, frame.hints.opacity, value.to_string());
    }

    pub fn draw_mini(
        &mut self,
        frame: Frame,
        track: &Tracker,
        nav: Option<Bounds>,
        card: Option<Bounds>,
    ) {
        let mini = frame.hints.mini;
        if !self.ready || !mini.enabled || frame.locating || frame.expanded {
            return self.hide();
        }
        let Some(at) = track.position else {
            return self.hide();
        };
        let Some(area) = mini::layout(frame.game, frame.calibration, mini, nav, card) else {
            return self.hide();
        };
        let value = Self::snapshot(
            Frame {
                expanded: true,
                ..frame
            },
            track,
            at,
            mini.zoom,
        );
        self.present(area, mini.opacity, value.to_string());
    }

    /// Example positioning is confined to the editor. It never reaches Tracker,
    /// saves, navigation, or game overlays.
    pub fn preview(view: &View, frame: Frame, track: &Tracker) {
        let at = track.position.unwrap_or(Fix {
            x: 1735.,
            y: 2871.,
            heading: 79.,
            inliers: 0,
        });
        let sample = Self::snapshot(frame, track, at, Zoom::Wide);
        let limits = mini::Limits::for_game(frame.game, frame.calibration);
        let data = json!({
            "sample":sample, "mini":frame.hints.mini, "limits":limits,
            "example":track.position.is_none(), "defaults":crate::settings::display::Mini::default()
        });
        view.eval(&format!("window.miniEditor?.open({data})"));
    }

    fn snapshot(frame: Frame, track: &Tracker, at: Fix, zoom: Zoom) -> serde_json::Value {
        let target = track.target();
        let nav = at.navigation(target);
        let span = match zoom {
            Zoom::Wide => 560.,
            Zoom::Normal => 350.,
            Zoom::Close => 210.,
        };
        let points = if frame.expanded {
            track
                .nearby(at, frame.filter, span)
                .into_iter()
                .map(|p| json!([p.x, p.y, p.icon]))
                .collect::<Vec<_>>()
        } else {
            Vec::new()
        };
        let destination = target.map(|p| {
            json!({
                "id":p.id,"name":p.name.split('-').next(),"x":p.x,"y":p.y,
                "icon":p.icon,"distance":p.distance(at)
            })
        });
        json!({
            "x":at.x,"y":at.y,"heading":at.heading,"facing":nav.facing,
            "turn":nav.bearing.map(|bearing| bearing-at.heading),
            "text":nav.text,"target":destination,"locked":track.locked(),
            "day":frame.day,"expanded":frame.expanded,"span":span,"points":points
        })
    }

    fn present(&mut self, area: Bounds, opacity: u8, value: String) {
        if self.last != value {
            self.view.eval(&format!("window.hud?.show({value})"));
            self.last = value;
        }
        if self.shown != Some((area, opacity)) {
            windows::opacity(self.view.hwnd(), opacity);
            windows::show_topmost(self.view.hwnd(), area);
            self.shown = Some((area, opacity));
        }
    }

    #[cfg(test)]
    pub fn surface(&self) -> &View {
        &self.view
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::display::Display;

    #[test]
    fn game_hud_never_covers_the_calibrated_capture_or_crosses_a_monitor() {
        for (width, height) in [
            (620, 360),
            (1280, 720),
            (1920, 1080),
            (2560, 1440),
            (3440, 1440),
            (3840, 2160),
            (1080, 1920),
        ] {
            let game = Bounds {
                x: -2410,
                y: -640,
                width,
                height,
            };
            for anchor in [Anchor::Minimap, Anchor::Top, Anchor::Bottom] {
                for size in [MapSize::Small, MapSize::Medium, MapSize::Large] {
                    for calibration in [
                        None,
                        Some([0.1, 0.15, 0.15]),
                        Some([0.86, 0.16, 0.2]),
                        Some([0.5, 0.5, 0.2]),
                    ] {
                        for expanded in [false, true] {
                            let hints = Hints {
                                anchor,
                                size,
                                ..Display::default().single
                            };
                            let frame = Frame {
                                game,
                                hints,
                                calibration,
                                expanded,
                                locating: false,
                                day: false,
                                filter: Filter::Selected,
                            };
                            let area = layout(frame).unwrap();
                            assert!(
                                area.x >= game.x
                                    && area.y >= game.y
                                    && area.width > 0
                                    && area.height > 0
                            );
                            assert!(
                                area.x + area.width <= game.x + width
                                    && area.y + area.height <= game.y + height
                            );
                            assert!(!overlaps(area, capture(game, calibration)));
                        }
                    }
                }
            }
        }
    }
}
