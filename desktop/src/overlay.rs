//! The game keeps focus. Only the picture can accept a released pointer.
use crate::{Event, settings::Bounds, shell::View, windows};
use anyhow::Result;
use serde_json::Value;
use std::time::{Duration, Instant};
use tao::{
    dpi::{PhysicalPosition, PhysicalSize},
    event::{DeviceEvent, ElementState, RawKeyEvent},
    event_loop::EventLoopWindowTarget,
    keyboard::KeyCode,
    platform::windows::{WindowBuilderExtWindows, WindowExtWindows},
    window::{CursorIcon, Window, WindowBuilder, WindowId},
};

pub enum PhotoInput {
    Alt { right: bool, down: bool },
    Button(WindowId),
    Pointer,
}

impl PhotoInput {
    pub fn from_device(event: DeviceEvent) -> Option<Self> {
        match event {
            DeviceEvent::Key(RawKeyEvent {
                physical_key: key @ (KeyCode::AltLeft | KeyCode::AltRight),
                state,
            }) => Some(Self::Alt {
                right: key == KeyCode::AltRight,
                down: state == ElementState::Pressed,
            }),
            // Tao numbers the Windows left mouse button from 1.
            DeviceEvent::Button {
                button: 1,
                state: ElementState::Pressed,
                ..
            } => Some(Self::Pointer),
            _ => None,
        }
    }
}

pub struct Overlay {
    view: View,
    button: Window,
    area: Option<Bounds>,
    thumb: Option<(String, Bounds)>,
    hit: Option<Bounds>,
    listening: bool,
    alt: [bool; 2],
    last_click: Option<Instant>,
    height: f64,
    enlarged: bool,
}

fn layout(game: Bounds, dpi: f64, height: f64, enlarged: bool) -> Bounds {
    let px = |size: f64| (size * dpi).round() as i32;
    let margin = px(24.).min(game.width / 20);
    if enlarged {
        // Keep the minimap free, even on a small game window.
        let header = px(48.).min(game.height / 4);
        let width = (game.width * 72 / 100)
            .min((game.height - header - 32) * 16 / 9)
            .min(px(1600.));
        let height = width * 9 / 16 + header;
        return Bounds {
            x: game.x + game.width - width - margin,
            y: game.y + (game.height - height) / 2,
            width,
            height,
        };
    }
    let width = px(302.).min(game.width - margin);
    let height = (height.clamp(85., 520.) * dpi).ceil() as i32;
    let height = height.min(game.height);
    Bounds {
        x: game.x + game.width - width - margin,
        y: game.y
            + (game.height * 22 / 100)
                .min(game.height - height - 8)
                .max(0),
        width,
        height,
    }
}

fn image_area(area: Bounds, rect: Bounds) -> Option<Bounds> {
    // DOM coordinates were reported in physical client pixels.
    let width = rect.width.min(area.width - rect.x.max(0));
    let height = rect.height.min(area.height - rect.y.max(0));
    (width > 0 && height > 0 && rect.x >= 0 && rect.y >= 0).then(|| Bounds {
        x: area.x + rect.x,
        y: area.y + rect.y,
        width,
        height,
    })
}

fn contains(area: Bounds, x: i32, y: i32) -> bool {
    (area.x..area.x + area.width).contains(&x) && (area.y..area.y + area.height).contains(&y)
}

impl Overlay {
    pub fn new(target: &EventLoopWindowTarget<Event>, view: View) -> Result<Self> {
        let button = WindowBuilder::new()
            .with_title("随行地图 · 查看实机图")
            .with_visible(false)
            .with_focused(false)
            .with_focusable(false)
            .with_decorations(false)
            .with_undecorated_shadow(false)
            .with_resizable(false)
            .with_skip_taskbar(true)
            .with_always_on_top(true)
            .with_drag_and_drop(false)
            .with_position(PhysicalPosition::new(-16000, -16000))
            .with_inner_size(PhysicalSize::new(1u32, 1u32))
            .build(target)?;
        windows::overlay_style(button.hwnd(), true);
        Ok(Self {
            view,
            button,
            area: None,
            thumb: None,
            hit: None,
            listening: false,
            alt: [false; 2],
            last_click: None,
            height: 0.,
            enlarged: false,
        })
    }

    pub fn has_picture(&self, current: Option<&str>) -> bool {
        self.visible()
            && (self.enlarged
                || self
                    .thumb
                    .as_ref()
                    .is_some_and(|(id, _)| Some(id.as_str()) == current))
    }

    pub fn listen(&mut self, enabled: bool) {
        if self.listening != enabled {
            self.listening = enabled;
            self.alt = [false; 2];
            // Position the non-activating target before the first hover. This
            // also resolves a DPI change when the map is on another monitor.
            if enabled && let Some(area) = self.picture_area() {
                windows::place(self.button.hwnd(), area);
            }
        }
        if enabled {
            self.update_pointer(windows::free_pointer(), windows::alt_down());
        } else {
            self.button_enabled(false);
        }
    }

    pub fn update_pointer(&mut self, pointer: Option<(i32, i32)>, alt_down: bool) {
        // Hover works independently of both the raw Alt event and the asynchronous
        // key state. Keep the old shortcut as a fallback for games with a custom cursor.
        let hovered = self
            .picture_area()
            .is_some_and(|area| pointer.is_some_and(|(x, y)| contains(area, x, y)));
        self.button_enabled(self.listening && (hovered || self.alt.contains(&true) || alt_down));
    }

    pub fn input(
        &mut self,
        input: PhotoInput,
        cursor: impl FnOnce() -> Option<PhysicalPosition<i32>>,
    ) -> bool {
        if !self.listening {
            return false;
        }
        if matches!(input, PhotoInput::Pointer) && self.hit.is_none() {
            // A fast press can precede the next hover tick.
            self.update_pointer(windows::free_pointer(), false);
        }
        // Games may capture the pointer, so a native button press is not
        // guaranteed. Both routes must refer to the same visible picture.
        let clicked = match input {
            PhotoInput::Alt { right, down } => {
                self.alt[usize::from(right)] = down;
                self.button_enabled(self.alt.contains(&true));
                return false;
            }
            PhotoInput::Button(id) => self.hit.is_some() && id == self.button.id(),
            PhotoInput::Pointer => self
                .hit
                .is_some_and(|hit| cursor().is_some_and(|p| contains(hit, p.x, p.y))),
        };
        // WM_INPUT and WM_LBUTTONDOWN can both describe the same press.
        if !clicked
            || self
                .last_click
                .is_some_and(|t| t.elapsed() < Duration::from_millis(150))
        {
            return false;
        }
        self.last_click = Some(Instant::now());
        true
    }

    #[cfg(test)]
    pub fn test_surfaces(&self) -> (&wry::WebView, isize, isize) {
        (&self.view.web, self.view.hwnd(), self.button.hwnd())
    }

    pub fn visible(&self) -> bool {
        self.area.is_some()
    }

    pub fn area(&self) -> Option<Bounds> {
        self.area
    }

    pub fn enlarged(&self) -> bool {
        self.enlarged
    }

    pub fn measure(&mut self, height: f64, thumb: Option<(String, Bounds)>) {
        if !self.enlarged {
            self.height = height;
            self.thumb = thumb;
        }
    }

    pub fn place(&mut self, game: Bounds) {
        if !self.enlarged && self.height <= 0. {
            return;
        }
        let area = layout(
            game,
            windows::scale(self.view.hwnd()),
            self.height,
            self.enlarged,
        );
        if self.area != Some(area) {
            self.button_enabled(false);
            windows::show_topmost(self.view.hwnd(), area);
            self.area = Some(area);
        }
    }

    pub fn card(&mut self, game: Bounds, card: &Value) {
        self.view.eval(&format!("window.showCard?.({card})"));
        self.place(game);
    }

    pub fn enlarge(&mut self, game: Bounds, data: &Value) {
        self.enlarged = true;
        self.view.eval(&format!("window.showPhoto?.({data})"));
        self.place(game);
    }

    fn picture_area(&self) -> Option<Bounds> {
        if self.enlarged {
            self.area
        } else {
            image_area(self.area?, self.thumb.as_ref()?.1)
        }
    }

    fn button_enabled(&mut self, enabled: bool) {
        let hit = self.picture_area().filter(|_| enabled);
        if self.hit == hit {
            return;
        }
        if self.hit.is_some() != hit.is_some() {
            self.view.eval(if hit.is_some() {
                "window.setPhotoReady?.(true)"
            } else {
                "window.setPhotoReady?.(false)"
            });
        }
        self.hit = hit;
        if let Some(area) = hit {
            self.button.set_cursor_icon(if self.enlarged {
                CursorIcon::ZoomOut
            } else {
                CursorIcon::ZoomIn
            });
            windows::show_topmost(self.button.hwnd(), area);
        } else {
            windows::show(self.button.hwnd(), false);
        }
    }

    pub fn reload(&mut self) {
        self.hide();
        let _ = self.view.web.reload();
    }

    pub fn hide(&mut self) {
        self.button_enabled(false);
        if self.area.take().is_some() || self.height > 0. {
            self.view.eval("window.showCard?.(null)");
            self.view.show(false);
        }
        self.enlarged = false;
        self.height = 0.;
        self.thumb = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hover_uses_physical_pixels_and_excludes_the_card_and_right_edge() {
        let card = layout(
            Bounds {
                x: 0,
                y: 0,
                width: 2560,
                height: 1440,
            },
            1.,
            298.,
            false,
        );
        let image = image_area(
            card,
            Bounds {
                x: 17,
                y: 97,
                width: 268,
                height: 151,
            },
        )
        .unwrap();
        assert!(contains(image, 2251, 413));
        assert!(contains(image, 2518, 563));
        assert!(!contains(image, 2519, 563));
        assert!(!contains(image, 2251, 564));
        assert!(!contains(image, 2385, 360));
        assert!(!contains(image, 2385, 592));
        assert!(!contains(image, 1280, 720));
    }

    #[test]
    fn only_alt_keys_control_the_picture() {
        let key = |physical_key, state| {
            PhotoInput::from_device(DeviceEvent::Key(RawKeyEvent {
                physical_key,
                state,
            }))
        };
        assert!(key(KeyCode::KeyG, ElementState::Pressed).is_none());
        assert!(key(KeyCode::ControlLeft, ElementState::Released).is_none());
        for (code, right) in [(KeyCode::AltLeft, false), (KeyCode::AltRight, true)] {
            for (state, down) in [
                (ElementState::Pressed, true),
                (ElementState::Released, false),
            ] {
                assert!(
                    matches!(key(code,state), Some(PhotoInput::Alt { right: r, down: d }) if (r,d)==(right,down))
                );
            }
        }
    }

    #[test]
    fn alt_click_is_limited_to_the_visible_photo() {
        let card = Bounds {
            x: -399,
            y: 80,
            width: 302,
            height: 314,
        };
        let photo = Bounds {
            x: 17,
            y: 98,
            width: 268,
            height: 151,
        };
        assert_eq!(
            image_area(card, photo),
            Some(Bounds {
                x: -382,
                y: 178,
                width: 268,
                height: 151
            })
        );
        assert_eq!(
            image_area(card, Bounds { y: 300, ..photo }).unwrap().height,
            14
        );
        assert_eq!(image_area(card, Bounds { x: 303, ..photo }), None);
        assert_eq!(image_area(card, Bounds { x: -1, ..photo }), None);
    }

    #[test]
    fn enlarged_picture_leaves_the_minimap_clear_across_dpi_and_monitors() {
        for (width, height) in [(2560, 1440), (1920, 1080), (620, 360), (3440, 1440)] {
            let game = Bounds {
                x: -2400,
                y: -300,
                width,
                height,
            };
            for dpi in [1., 1.25, 1.5, 2.] {
                let area = layout(game, dpi, 350., true);
                assert!(area.x >= game.x + width / 5 && area.y >= game.y);
                assert!(
                    area.x + area.width <= game.x + width
                        && area.y + area.height <= game.y + height
                );
                assert!(area.width > 300 && area.height > 160);
            }
        }
    }
}
