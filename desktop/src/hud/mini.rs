//! A compact crop attached to the game client. Neither an extra map nor a capture source.
use super::{capture, overlaps};
use crate::settings::{Bounds, display::Mini};
use serde::Serialize;

/// The layout editor uses these same client-pixel limits. No global desktop
/// coordinates are sent to the page, including on monitors left of the primary.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Limits {
    pub width: i32,
    pub height: i32,
    pad: i32,
    min: i32,
    max: i32,
    avoid: Bounds,
}

impl Limits {
    pub fn for_game(game: Bounds, calibration: Option<[f64; 3]>) -> Self {
        let width = game.width;
        let height = game.height;
        let base = height.min(width * 9 / 16);
        let pad = (base / 60).clamp(6, 28);
        let min = (base / 5).max(216);
        let max = (base * 4 / 5).max(min);
        let avoid = capture(
            Bounds {
                x: 0,
                y: 0,
                width,
                height,
            },
            calibration,
        );
        Self {
            width,
            height,
            pad,
            min,
            max,
            avoid,
        }
    }

    fn preferred(self, mini: Mini, width: i32) -> Bounds {
        let height = (width * 10 + 8) / 16;
        let pos = |range: i32, fraction: u16| {
            self.pad + ((range - 2 * self.pad) * i32::from(fraction) + 500) / 1000
        };
        Bounds {
            x: pos(self.width - width, mini.x),
            y: pos(self.height - height, mini.y),
            width,
            height,
        }
    }

    fn width(self, mini: Mini) -> i32 {
        self.min + ((self.max - self.min) * i32::from(mini.size) + 500) / 1000
    }
}

/// Respect the requested placement whenever possible. Never cover the calibrated
/// crop, a resource card (including its photo button), or the navigation bar.
/// Temporary displacements must not change the player's saved placement.
pub fn layout(
    game: Bounds,
    calibration: Option<[f64; 3]>,
    mini: Mini,
    navigation: Option<Bounds>,
    card: Option<Bounds>,
) -> Option<Bounds> {
    if game.width < 620 || game.height < 360 {
        return None;
    }
    let limit = Limits::for_game(game, calibration);
    let relative = |b: Bounds| Bounds {
        x: b.x - game.x,
        y: b.y - game.y,
        ..b
    };
    let blocks = [
        Some(limit.avoid),
        navigation.map(relative),
        card.map(relative),
    ];
    let width = limit.width(mini);
    for pct in [100, 85, 70, 55, 0] {
        let w = (width * pct / 100).max(limit.min);
        let prefer = limit.preferred(mini, w);
        let h = prefer.height;
        let gap = limit.pad / 2;
        let mut xs = [prefer.x; 7];
        let mut ys = [prefer.y; 7];
        let mut n = 1;
        for b in blocks.iter().flatten() {
            xs[n] = b.x + b.width + gap;
            xs[n + 1] = b.x - w - gap;
            ys[n] = b.y + b.height + gap;
            ys[n + 1] = b.y - h - gap;
            n += 2;
        }
        let mut best = None;
        let mut distance = i64::MAX;
        for &x in &xs[..n] {
            for &y in &ys[..n] {
                let area = Bounds { x, y, ..prefer };
                if x < limit.pad
                    || x + w > game.width - limit.pad
                    || y < limit.pad
                    || y + h > game.height - limit.pad
                    || blocks.iter().flatten().any(|b| overlaps(area, *b))
                {
                    continue;
                }
                let d = i64::from(x - prefer.x).pow(2) + i64::from(y - prefer.y).pow(2);
                if d < distance {
                    best = Some(Bounds {
                        x: x + game.x,
                        y: y + game.y,
                        ..area
                    });
                    distance = d;
                }
            }
        }
        if best.is_some() || w == limit.min {
            return best;
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn respects_edges_dpi_changes_negative_origins_and_minimap() {
        for (width, height) in [
            (620, 360),
            (1280, 720),
            (1920, 1080),
            (2560, 1440),
            (3440, 1440),
            (1080, 1920),
        ] {
            let game = Bounds {
                x: -3100,
                y: -465,
                width,
                height,
            };
            for cal in [None, Some([0.5, 0.5, 0.2]), Some([0.91, 0.86, 0.15])] {
                let avoid = capture(game, cal);
                for (x, y) in [(0, 0), (1000, 1000), (1000, 0), (0, 1000), (500, 500)] {
                    for size in [0, 333, 1000] {
                        let prefs = Mini {
                            x,
                            y,
                            size,
                            ..Mini::default()
                        };
                        let area = layout(game, cal, prefs, None, None).unwrap();
                        assert!(!overlaps(area, avoid));
                        assert!(area.x >= game.x && area.y >= game.y && area.width >= 216);
                        assert!(
                            area.x + area.width <= game.x + width
                                && area.y + area.height <= game.y + height
                        );
                        assert!((area.width * 10 - area.height * 16).abs() <= 8);
                    }
                }
            }
        }
    }

    #[test]
    fn avoids_other_hints_then_returns_to_saved_corner() {
        let game = Bounds {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1080,
        };
        let prefs = Mini::default();
        let initial = layout(game, None, prefs, None, None).unwrap();
        assert_eq!(
            initial,
            Bounds {
                x: -450,
                y: 792,
                width: 432,
                height: 270
            }
        );
        let card = Bounds {
            x: -360,
            y: 600,
            width: 340,
            height: 460,
        };
        let bar = Bounds {
            x: -760,
            y: 990,
            width: 500,
            height: 80,
        };
        let shifted = layout(game, None, prefs, Some(bar), Some(card)).unwrap();
        assert!(!overlaps(shifted, card) && !overlaps(shifted, bar));
        assert_eq!(layout(game, None, prefs, None, None).unwrap(), initial);
        assert_eq!(layout(game, None, prefs, None, Some(game)), None);
    }
}
