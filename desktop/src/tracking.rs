//! Map-space distances and bearings. Input points have already passed the map's layer filters.

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

pub const TTL: Duration = Duration::from_millis(800);
const STABLE_FRAMES: u8 = 3;
// Distances are measured in original map pixels, independently of zoom.
const SWITCH_MARGIN: f64 = 3.;
const CLEAR_LEAD: f64 = 8.;

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct Fix {
    pub x: f64,
    pub y: f64,
    pub heading: f64,
    pub inliers: u32,
}

#[derive(Debug, Deserialize, Serialize, Default)]
pub struct Point {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub image: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Filter {
    #[default]
    Selected,
    Chest,
    Gather,
    Explore,
    Collect,
    Package,
    Mail,
    Supplies,
    Stories,
}

impl Filter {
    fn includes(self, kind: &str) -> bool {
        match self {
            Self::Selected => true,
            Self::Chest => kind == "chest",
            Self::Gather => kind == "gather",
            Self::Explore => matches!(kind, "explore" | "package"),
            Self::Collect => kind == "collect",
            Self::Package => kind == "package",
            Self::Mail => kind == "mail",
            Self::Supplies => matches!(kind, "chest" | "gather"),
            Self::Stories => matches!(kind, "errand" | "anecdote"),
        }
    }
}

impl Point {
    fn distance_squared(&self, at: Fix) -> f64 {
        (self.x - at.x).powi(2) + (self.y - at.y).powi(2)
    }

    pub fn distance(&self, at: Fix) -> f64 {
        self.distance_squared(at).sqrt()
    }
}

#[derive(Serialize, Debug)]
pub struct Navigation {
    pub facing: String,
    pub text: String,
    pub bearing: Option<f64>,
}

fn sector(degrees: f64) -> usize {
    ((degrees + 22.5).rem_euclid(360.) / 45.) as usize % 8
}

impl Fix {
    pub fn navigation(self, target: Option<&Point>) -> Navigation {
        const NORTH: [&str; 8] = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];
        const RELATIVE: [&str; 8] = [
            "正前方",
            "右前方",
            "右侧",
            "右后方",
            "正后方",
            "左后方",
            "左侧",
            "左前方",
        ];
        let mut nav = Navigation {
            facing: format!(
                "面朝{} {}°",
                NORTH[sector(self.heading)],
                self.heading.round() as u32 % 360
            ),
            text: String::new(),
            bearing: None,
        };
        let Some(point) = target else { return nav };
        if point.distance(self) <= 5.0 {
            nav.text = "已在近旁，留意上下层".into();
            return nav;
        }
        // Image y grows south. Screen bearings are clockwise from north.
        let bearing = (point.x - self.x)
            .atan2(self.y - point.y)
            .to_degrees()
            .rem_euclid(360.);
        let turn = (bearing - self.heading + 180.).rem_euclid(360.) - 180.;
        let action = if turn.abs() < 10. {
            "直行".into()
        } else if turn.abs() > 170. {
            "回头".into()
        } else {
            format!(
                "{}转约{}°",
                if turn > 0. { "右" } else { "左" },
                (turn.abs() / 5.).round() as u32 * 5
            )
        };
        nav.bearing = Some(bearing);
        nav.text = format!("{} · {}", RELATIVE[sector(turn)], action);
        nav
    }
}

#[derive(Default)]
pub struct Tracker {
    points: Vec<Point>,
    pub position: Option<Fix>,
    pub last: Option<Instant>,
    pub generation: u64,
    locked: Option<usize>,
    target_index: Option<usize>,
    challenger: Option<usize>,
    streak: u8,
}

impl Tracker {
    pub fn reset(&mut self) {
        self.challenger = None;
        self.generation += 1;
        self.last = None;
        self.streak = 0;
    }

    pub fn clear(&mut self) {
        self.reset();
        self.position = None;
        self.target_index = self.locked;
    }

    // Resolve IDs again on every snapshot. The site can remove, hide or reorder points.
    pub fn replace_points(&mut self, points: Vec<Point>, locked: Option<&str>, filter: Filter) {
        self.locked = locked.and_then(|id| points.iter().position(|p| p.id == id));
        self.points = points;
        self.select(filter);
        self.streak = 0;
    }

    pub fn locked(&self) -> bool {
        self.locked.is_some()
    }

    pub fn has_points(&self) -> bool {
        !self.points.is_empty()
    }

    pub fn select(&mut self, filter: Filter) {
        self.challenger = None;
        self.streak = 0;
        self.target_index = self
            .locked
            .or_else(|| self.position.and_then(|at| self.closest(at, filter)));
    }

    fn closest(&self, at: Fix, filter: Filter) -> Option<usize> {
        self.points
            .iter()
            .enumerate()
            .filter(|(_, p)| filter.includes(&p.kind))
            .min_by(|(_, a), (_, b)| a.distance_squared(at).total_cmp(&b.distance_squared(at)))
            .map(|(index, _)| index)
    }

    fn follow_nearest(&mut self, at: Fix, filter: Filter, continuous: bool) {
        if !continuous
            || self.locked.is_some()
            || !self.target().is_some_and(|old| filter.includes(&old.kind))
        {
            self.challenger = None;
            self.target_index = self.locked.or_else(|| self.closest(at, filter));
            return;
        }
        let previous = self.challenger.take();
        let Some(next) = self.closest(at, filter) else {
            return;
        };
        if self.target_index == Some(next) {
            return;
        }
        let current = self.target().unwrap().distance(at);
        let lead = current - self.points[next].distance(at);
        // Require a consistent lead for two fixes. Tight clusters get a
        // smaller margin so walking right up to a neighbour still selects it.
        if lead >= CLEAR_LEAD {
            self.target_index = Some(next);
        } else if lead > (current * 0.25).min(SWITCH_MARGIN) {
            if previous == Some(next) {
                self.target_index = Some(next);
            } else {
                self.challenger = Some(next);
            }
        }
    }

    pub fn target(&self) -> Option<&Point> {
        self.points.get(self.target_index?)
    }

    // Only transmit nearby, visible points. The selected/locked target is drawn separately.
    pub fn nearby(&self, at: Fix, filter: Filter, span: f64) -> Vec<&Point> {
        let mut points: Vec<_> = self
            .points
            .iter()
            .enumerate()
            .filter(|(index, p)| {
                Some(*index) != self.target_index
                    && filter.includes(&p.kind)
                    && (p.x - at.x).abs() <= span / 2.
                    && (p.y - at.y).abs() <= span / 2.
            })
            .map(|(_, p)| p)
            .collect();
        points.sort_unstable_by(|a, b| a.distance_squared(at).total_cmp(&b.distance_squared(at)));
        points.truncate(96);
        points
    }

    pub fn fresh(&self, now: Instant) -> bool {
        self.last
            .is_some_and(|t| now.saturating_duration_since(t) <= TTL)
    }

    pub fn card(&self, now: Instant) -> Option<&Point> {
        if self.streak >= STABLE_FRAMES && self.fresh(now) {
            self.target()
        } else {
            None
        }
    }

    pub fn observe(&mut self, fix: Option<Fix>, stamp: Instant, filter: Filter, radius: u16) {
        let Some(at) = fix else {
            self.challenger = None;
            self.last = None;
            self.streak = 0;
            return;
        };
        let continuous = self.fresh(stamp)
            && self
                .position
                .is_some_and(|p| (at.x - p.x).hypot(at.y - p.y) <= 40.);
        let old = self.target_index;
        self.position = Some(at);
        self.last = Some(stamp);
        self.follow_nearest(at, filter, continuous);
        self.streak = if !self
            .target()
            .is_some_and(|p| p.distance_squared(at) <= f64::from(radius).powi(2))
        {
            0
        } else if !continuous || self.target_index != old {
            1
        } else {
            self.streak.saturating_add(1)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn at(x: f64, y: f64) -> Fix {
        Fix {
            x,
            y,
            heading: 0.,
            inliers: 30,
        }
    }
    fn point(x: f64, y: f64) -> Point {
        Point {
            x,
            y,
            id: "LP0906".into(),
            kind: "package".into(),
            ..Default::default()
        }
    }
    #[test]
    fn noisy_bisector_keeps_the_card_until_a_consistent_lead() {
        let mut t = Tracker::default();
        let b = Point {
            id: "B".into(),
            ..point(30., 0.)
        };
        t.replace_points(vec![point(0., 0.), b], None, Filter::Selected);
        let now = Instant::now();
        for x in [12., 14., 15.6, 14.8, 16., 14., 17.2, 14.9] {
            t.observe(Some(at(x, 0.)), now, Filter::Selected, 45);
            assert_eq!(t.target().unwrap().id, "LP0906");
        }
        assert!(t.card(now).is_some());
        t.observe(Some(at(17., 0.)), now, Filter::Selected, 45);
        assert_eq!(t.target().unwrap().id, "LP0906");
        t.observe(Some(at(17.1, 0.)), now, Filter::Selected, 45);
        assert_eq!(t.target().unwrap().id, "B");
        assert!(t.card(now).is_none());
        t.observe(Some(at(3., 0.)), now, Filter::Selected, 45);
        assert_eq!(t.target().unwrap().id, "LP0906");
    }

    #[test]
    fn close_neighbors_and_reacquisition_do_not_get_stuck() {
        let mut t = Tracker::default();
        let b = Point {
            id: "B".into(),
            ..point(1., 0.)
        };
        t.replace_points(vec![point(0., 0.), b], None, Filter::Selected);
        let now = Instant::now();
        for x in [0., 1., 1.] {
            t.observe(Some(at(x, 0.)), now, Filter::Selected, 45);
        }
        assert_eq!(t.target().unwrap().id, "B");
        t.observe(None, now, Filter::Selected, 45);
        t.observe(Some(at(0.45, 0.)), now, Filter::Selected, 45);
        assert_eq!(t.target().unwrap().id, "LP0906");
    }

    #[test]
    fn held_map_shows_filtered_neighbors_and_does_not_duplicate_the_lock() {
        let mut t = Tracker::default();
        let mail = Point {
            id: "MB0905".into(),
            kind: "mail".into(),
            ..point(25., 0.)
        };
        t.replace_points(
            vec![mail, point(10., 10.), point(0., 80.), point(350., 0.)],
            Some("MB0905"),
            Filter::Package,
        );
        let p = at(0., 0.);
        assert!(t.locked());
        assert_eq!(t.nearby(p, Filter::Selected, 100.).len(), 1);
        assert_eq!(t.nearby(p, Filter::Package, 200.).len(), 2);
        assert!(t.nearby(p, Filter::Mail, 300.).is_empty());
        assert_eq!(t.nearby(p, Filter::Package, 200.)[0].x, 10.);
    }

    #[test]
    fn locked_target_outranks_closer_points_but_still_requires_a_fresh_card() {
        let mut t = Tracker::default();
        let mailbox = Point {
            id: "MB0905".into(),
            kind: "mail".into(),
            ..point(60., 0.)
        };
        t.replace_points(
            vec![point(0., 0.), mailbox],
            Some("MB0905"),
            Filter::Package,
        );
        assert!(t.locked());
        assert_eq!(t.target().unwrap().id, "MB0905");
        let now = Instant::now();
        for x in [10., 2., 0.] {
            t.observe(Some(at(x, 0.)), now, Filter::Package, 45);
        }
        assert_eq!(t.target().unwrap().id, "MB0905");
        assert!(t.card(now).is_none());
        for frame in 1..=3 {
            t.observe(Some(at(15., 0.)), now, Filter::Package, 45);
            assert_eq!(t.card(now).is_some(), frame == 3);
        }
        assert_eq!(t.card(now).unwrap().id, "MB0905");
        t.observe(None, now, Filter::Package, 45);
        assert!(t.locked() && t.card(now).is_none());
        t.clear();
        assert!(t.locked() && t.position.is_none());
        assert_eq!(t.target().unwrap().id, "MB0905");
    }

    #[test]
    fn lock_follows_id_and_falls_back_on_release_or_removal() {
        let mut t = Tracker::default();
        let other = || Point {
            id: "B".into(),
            ..point(7., 5.)
        };
        let now = Instant::now();
        t.observe(Some(at(0., 0.)), now, Filter::Selected, 45);
        t.replace_points(vec![point(0., 0.), other()], Some("B"), Filter::Selected);
        for _ in 0..3 {
            t.observe(Some(at(0., 0.)), now, Filter::Selected, 45);
        }
        assert_eq!(t.card(now).unwrap().id, "B");
        t.replace_points(vec![other(), point(0., 0.)], Some("B"), Filter::Selected);
        assert!(t.card(now).is_none());
        assert_eq!(t.target().unwrap().id, "B");
        t.replace_points(vec![other(), point(0., 0.)], None, Filter::Selected);
        assert!(!t.locked());
        assert_eq!(t.target().unwrap().id, "LP0906");
        t.replace_points(vec![point(0., 0.)], Some("B"), Filter::Selected);
        assert!(!t.locked());
        assert_eq!(t.target().unwrap().id, "LP0906");
        t.replace_points(vec![], Some("B"), Filter::Selected);
        assert!(t.target().is_none());
    }

    #[test]
    fn compass_and_relative_bearings() {
        let p = point(10., 0.);
        let mut f = at(0., 0.);
        assert_eq!(f.navigation(Some(&p)).text, "右侧 · 右转约90°");
        f.heading = 180.;
        assert_eq!(f.navigation(Some(&p)).text, "左侧 · 左转约90°");
        f.heading = 350.;
        assert_eq!(
            f.navigation(Some(&point(0., -10.))).text,
            "正前方 · 右转约10°"
        );
        assert!(f.navigation(Some(&point(3., 4.))).bearing.is_none());
    }
    #[test]
    fn card_needs_three_fresh_frames_and_respects_filters() {
        let mut t = Tracker {
            points: vec![point(0., 0.)],
            ..Default::default()
        };
        let now = Instant::now();
        let fix = Some(at(10., 0.));
        for i in 1..=3 {
            t.observe(fix, now, Filter::Selected, 45);
            assert_eq!(t.card(now).is_some(), i == 3);
        }
        assert!(t.card(now + Duration::from_secs(1)).is_none());
        t.observe(None, now, Filter::Selected, 45);
        assert!(t.card(now).is_none());
        t.observe(fix, now, Filter::Chest, 45);
        assert!(t.target().is_none());
        t.observe(fix, now, Filter::Explore, 5);
        assert!(t.target().is_some() && t.card(now).is_none());
    }
}
