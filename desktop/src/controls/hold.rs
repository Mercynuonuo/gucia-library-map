//! Only the assigned peek key and its modifiers are relevant. A raw make/break
//! pair is authoritative even when Windows reports no asynchronous key state.
use crate::windows::peek;
use global_hotkey::hotkey::{Code, HotKey, Modifiers};
use std::time::{Duration, Instant};
use tao::{
    event::{ElementState, RawKeyEvent},
    keyboard::KeyCode,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    VK_CONTROL, VK_F1, VK_LWIN, VK_MENU, VK_OEM_3, VK_RWIN, VK_SHIFT,
};

pub(crate) struct Hold {
    key: KeyCode,
    vk: u16,
    required: Modifiers,
    sides: [Modifiers; 2],
    physical: bool,
    held: bool,
    released: bool,
    deadline: Option<Instant>,
    repeat: (Duration, Duration),
}

impl Hold {
    pub(super) fn register(hotkey: HotKey, hwnd: isize) -> Option<(Self, peek::Registration)> {
        let hold = Self::new(hotkey);
        let registration = peek::Registration::new(hwnd, hold.vk, hold.required)?;
        Some((hold, registration))
    }

    pub fn new(hotkey: HotKey) -> Self {
        // controls::chord accepts only these three families of keys.
        let code = hotkey.key.to_string();
        let name = code
            .strip_prefix("Key")
            .or_else(|| code.strip_prefix("Digit"))
            .unwrap_or(&code);
        let vk = match hotkey.key {
            Code::Backquote => VK_OEM_3,
            _ if name.len() == 1 => u16::from(name.as_bytes()[0]),
            _ => VK_F1 + name[1..].parse::<u16>().expect("validated function key") - 1,
        };
        Self {
            key: name.parse().expect("validated peek key"),
            vk,
            required: hotkey.mods,
            sides: [Modifiers::empty(); 2],
            physical: false,
            held: false,
            released: false,
            deadline: None,
            repeat: peek::repeat_windows(),
        }
    }

    fn matches(&self, down: impl Fn(u16) -> bool) -> bool {
        let mut mods = self.sides[0] | self.sides[1];
        for (flag, vk) in [
            (Modifiers::ALT, VK_MENU),
            (Modifiers::CONTROL, VK_CONTROL),
            (Modifiers::SHIFT, VK_SHIFT),
            (Modifiers::SUPER, VK_LWIN),
            (Modifiers::SUPER, VK_RWIN),
        ] {
            if down(vk) {
                mods.insert(flag);
            }
        }
        // Sprinting should not disable the default key. Custom combinations
        // remain exact so Ctrl+Q and Ctrl+Shift+Q cannot trigger each other.
        if self.key == KeyCode::Backquote {
            mods.remove(Modifiers::SHIFT);
        }
        mods == self.required
    }

    pub fn input(&mut self, event: &RawKeyEvent, down: impl Fn(u16) -> bool) {
        let pressed = event.state == ElementState::Pressed;
        if event.physical_key == self.key {
            if !pressed || !self.physical {
                self.physical = pressed;
                self.released = !pressed;
                self.deadline = None;
                self.held = pressed && self.matches(down);
            }
            return;
        }
        let (flag, side) = match event.physical_key {
            KeyCode::AltLeft => (Modifiers::ALT, 0),
            KeyCode::AltRight => (Modifiers::ALT, 1),
            KeyCode::ControlLeft => (Modifiers::CONTROL, 0),
            KeyCode::ControlRight => (Modifiers::CONTROL, 1),
            KeyCode::ShiftLeft => (Modifiers::SHIFT, 0),
            KeyCode::ShiftRight => (Modifiers::SHIFT, 1),
            KeyCode::SuperLeft => (Modifiers::SUPER, 0),
            KeyCode::SuperRight => (Modifiers::SUPER, 1),
            _ => return,
        };
        self.sides[side].set(flag, pressed);
        if !pressed && self.required.contains(flag) && !self.sides[1 - side].contains(flag) {
            self.held = false;
            self.released = true;
            self.deadline = None;
        }
    }

    pub fn poll(&mut self, down: impl Fn(u16) -> bool) -> bool {
        self.sample(Instant::now(), peek::take(), down)
    }

    pub fn binding(&self) -> u16 {
        crate::bridge::binding(self.vk, peek::flags(self.required))
            .expect("validated peek shortcut")
    }

    fn sample(&mut self, now: Instant, pulse: bool, down: impl Fn(u16) -> bool) -> bool {
        if std::mem::take(&mut self.released) || self.physical {
            return self.held;
        }
        if down(self.vk) {
            self.deadline = None;
            self.held = pulse || self.matches(down);
        } else {
            // Higher-integrity foreground apps may hide both the physical
            // transition and GetAsyncKeyState. Windows still posts WM_HOTKEY.
            if pulse {
                let repeating = self.deadline.is_some_and(|until| now < until);
                self.deadline = Some(
                    now + if repeating {
                        self.repeat.1
                    } else {
                        self.repeat.0
                    },
                );
            }
            self.held = self.deadline.is_some_and(|until| now < until);
        }
        self.held
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::controls::{Action, chord};
    use tao::event::ElementState::{Pressed, Released};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{VK_1, VK_F3, VK_F6, VK_Q};

    fn key(code: KeyCode, state: ElementState) -> RawKeyEvent {
        RawKeyEvent {
            physical_key: code,
            state,
        }
    }

    fn binding(text: &str) -> Hold {
        Hold::new(chord(Action::Peek, text).unwrap())
    }

    #[test]
    fn raw_key_works_while_sprinting_even_with_no_hotkey_or_async_state() {
        let mut hold = binding("`");
        for other in [KeyCode::ShiftLeft, KeyCode::KeyW, KeyCode::Digit1] {
            hold.input(&key(other, Pressed), |_| false);
            assert!(!hold.poll(|_| false));
        }
        hold.input(&key(KeyCode::Backquote, Pressed), |_| false);
        for _ in 0..100 {
            assert!(hold.poll(|_| false));
        }
        assert!(hold.sample(Instant::now(), true, |_| false));
        hold.input(&key(KeyCode::ShiftLeft, Released), |_| false);
        assert!(hold.poll(|_| false));
        hold.input(&key(KeyCode::Backquote, Released), |_| false);
        assert!(!hold.poll(|_| false));
    }

    #[test]
    fn modifier_up_ends_a_hold_and_repeats_do_not_reopen_it() {
        let mut hold = binding("Ctrl+Shift+Q");
        for code in [
            KeyCode::ControlLeft,
            KeyCode::ControlRight,
            KeyCode::ShiftRight,
            KeyCode::KeyQ,
        ] {
            hold.input(&key(code, Pressed), |_| false);
        }
        assert!(hold.poll(|_| false));
        hold.input(&key(KeyCode::ControlLeft, Released), |_| false);
        assert!(hold.poll(|_| false));
        hold.input(&key(KeyCode::ControlRight, Released), |_| false);
        assert!(!hold.poll(|_| false));
        hold.input(&key(KeyCode::ControlRight, Pressed), |_| false);
        hold.input(&key(KeyCode::KeyQ, Pressed), |_| false);
        assert!(!hold.poll(|_| false));
        hold.input(&key(KeyCode::KeyQ, Released), |_| false);
        hold.input(&key(KeyCode::KeyQ, Pressed), |_| false);
        assert!(hold.poll(|_| false));
        hold.input(&key(KeyCode::ShiftRight, Released), |_| false);
        assert!(!hold.poll(|_| false));
    }

    #[test]
    fn polling_does_not_require_a_delivered_hotkey_and_obeys_the_binding() {
        for (text, matching) in [
            ("`", vec![VK_OEM_3]),
            ("`", vec![VK_OEM_3, VK_SHIFT]),
            ("F6", vec![VK_F6]),
            ("Ctrl+1", vec![VK_CONTROL, VK_1]),
            ("Ctrl+Shift+Q", vec![VK_CONTROL, VK_SHIFT, VK_Q]),
            ("Alt+F3", vec![VK_MENU, VK_F3]),
        ] {
            let mut hold = binding(text);
            assert!(hold.poll(|vk| matching.contains(&vk)));
            for removed in &matching {
                if text == "`" && *removed == VK_SHIFT {
                    continue;
                }
                assert!(!hold.poll(|vk| matching.contains(&vk) && vk != *removed));
            }
        }
        assert!(!binding("Ctrl+Q").poll(|vk| [VK_CONTROL, VK_SHIFT, VK_Q].contains(&vk)));
        assert!(!binding("`").poll(|vk| [VK_MENU, VK_OEM_3].contains(&vk)));
    }

    #[test]
    fn registered_messages_sustain_a_hold_when_both_input_sources_are_silent() {
        let mut hold = binding("`");
        hold.repeat = (Duration::from_millis(650), Duration::from_millis(123));
        let start = Instant::now();
        let mut sample =
            |ms, pulse| hold.sample(start + Duration::from_millis(ms), pulse, |_| false);
        assert!(!sample(0, false));
        assert!(sample(1, true));
        assert!(sample(495, false));
        for n in 0..100 {
            assert!(sample(500 + n * 35, true));
        }
        assert!(sample(4075, false));
        assert!(!sample(4090, false));
        assert!(sample(4200, true));
        assert!(!sample(4851, false));
    }

    #[test]
    fn real_release_immediately_overrides_a_queued_repeat() {
        let mut hold = binding("F6");
        let now = Instant::now();
        assert!(hold.sample(now, true, |_| false));
        hold.input(&key(KeyCode::F6, Released), |_| false);
        assert!(!hold.sample(now, true, |_| false));
        assert!(!hold.sample(now, false, |_| false));
        assert!(hold.sample(now, true, |vk| vk == VK_F6));
        assert!(!hold.sample(now, false, |_| false));
    }

    #[test]
    fn every_allowed_main_key_maps_to_a_physical_key() {
        for key in ('A'..='Z').chain('0'..='9') {
            let hold = binding(&format!("Ctrl+{key}"));
            assert_eq!(hold.vk, key as u16);
            assert!(hold.key.to_scancode().is_some());
        }
        for n in 1..=11 {
            let hold = binding(&format!("F{n}"));
            assert_eq!(hold.vk, VK_F1 + n - 1);
            assert!(hold.key.to_scancode().is_some());
        }
        assert_eq!(binding("`").key.to_scancode(), Some(0x29));
    }
}
