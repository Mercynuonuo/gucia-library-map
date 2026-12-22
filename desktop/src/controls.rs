mod hold;

use anyhow::Result;
use global_hotkey::{
    GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState,
    hotkey::{Code, HotKey, Modifiers},
};
pub(crate) use hold::Hold;
use std::collections::HashSet;
use tray_icon::{
    MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent,
    menu::{Menu, MenuEvent, MenuItem},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Bind,
    Calibrate,
    Toggle,
    Collect,
    Undo,
    Open,
    Connect,
    Detach,
    Exit,
    Center,
    Detail,
    Follow,
    AutoBind,
    MapCard,
    AltClick,
    Compatibility,
    RestartReader,
    ChooseMap,
    CheckMap,
    AutoUpdate,
    OnlineMap,
    OfflineMap,
    PreviousMap,
    CancelUpdate,
    Photo,
    Peek,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(default)]
pub struct Bindings {
    pub bind: String,
    pub calibrate: String,
    pub toggle: String,
    pub collect: String,
    pub undo: String,
    pub photo: String,
    pub peek: String,
}

impl Default for Bindings {
    fn default() -> Self {
        Self {
            bind: "Alt+F8".into(),
            calibrate: "Alt+F7".into(),
            toggle: "Alt+M".into(),
            collect: "Alt+G".into(),
            undo: "Alt+U".into(),
            photo: String::new(),
            peek: "`".into(),
        }
    }
}

fn chord(action: Action, text: &str) -> Result<HotKey, &'static str> {
    const HINT: &str = "请按 Ctrl 或 Alt 加字母、数字，或使用 F1 至 F11";
    let hotkey = text.parse::<HotKey>().map_err(|_| HINT)?;
    if action == Action::Peek && hotkey.key == Code::Backquote && hotkey.mods.is_empty() {
        return Ok(hotkey);
    }
    let code = hotkey.key.to_string();
    let function = code
        .strip_prefix('F')
        .and_then(|s| s.parse::<u8>().ok())
        .is_some_and(|n| (1..=11).contains(&n));
    let combination = hotkey.mods.intersects(Modifiers::ALT | Modifiers::CONTROL)
        && (code.starts_with("Key") || code.starts_with("Digit"));
    if hotkey.mods.contains(Modifiers::SUPER) || !(combination || function) {
        return Err(HINT);
    }
    if hotkey.key == Code::F4 && hotkey.mods.contains(Modifiers::ALT) {
        return Err("Alt+F4 用于关闭窗口，请换一组");
    }
    Ok(hotkey)
}

#[derive(Debug)]
struct Binding {
    action: Action,
    key: HotKey,
    label: String,
}

impl Bindings {
    fn compile(&self) -> Result<Vec<Binding>, String> {
        use Action::*;
        let mut bindings = Vec::<Binding>::new();
        for (action, text) in [
            (Bind, &self.bind),
            (Calibrate, &self.calibrate),
            (Toggle, &self.toggle),
            (Collect, &self.collect),
            (Undo, &self.undo),
            (Photo, &self.photo),
            (Peek, &self.peek),
        ] {
            if text.is_empty() {
                continue;
            }
            let key = chord(action, text)?;
            if bindings.iter().any(|entry| entry.key == key) {
                return Err(format!("{text} 已用于其他随行操作，请换一组"));
            }
            bindings.push(Binding {
                action,
                key,
                label: text.clone(),
            });
        }
        Ok(bindings)
    }

    pub fn valid(&self) -> bool {
        self.compile().is_ok()
    }
}

pub struct Controls {
    hwnd: isize,
    tray: Option<TrayIcon>,
    manager: GlobalHotKeyManager,
    requested: Vec<Action>,
    bindings: Vec<Binding>,
    active: HashSet<Action>,
    hold: Option<(Hold, crate::windows::peek::Registration)>,
    pub conflicts: Vec<String>,
}

impl Controls {
    pub fn new(demo: bool, icon: tray_icon::Icon, keys: &Bindings, hwnd: isize) -> Result<Self> {
        let tray = if demo {
            None
        } else {
            let menu = Menu::new();
            for (id, label) in [
                ("open", "打开随行地图"),
                ("connect", "立即连接游戏"),
                ("choose_map", "重新选择地图目录"),
                ("restart_reader", "重启定位"),
                ("detach", "解除本次绑定"),
                ("exit", "退出"),
            ] {
                menu.append(&MenuItem::with_id(id, label, true, None))?;
            }
            Some(
                TrayIconBuilder::new()
                    .with_icon(icon)
                    .with_tooltip("白银之城 · 随行地图")
                    .with_menu(Box::new(menu))
                    .with_menu_on_left_click(false)
                    .build()?,
            )
        };
        Ok(Self {
            hwnd,
            tray,
            manager: GlobalHotKeyManager::new()?,
            requested: Vec::new(),
            bindings: keys.compile().map_err(anyhow::Error::msg)?,
            active: HashSet::new(),
            hold: None,
            conflicts: Vec::new(),
        })
    }

    pub fn configure(&mut self, keys: &Bindings, reset: bool) -> Result<(), String> {
        let next = keys.compile()?;
        // Test new combinations before changing the current assignment. Existing
        // bindings (including a re-assignment to a different action) are ours.
        if !cfg!(test) && self.tray.is_some() && !reset {
            for candidate in &next {
                if self.bindings.iter().any(|old| old.key == candidate.key) {
                    continue;
                }
                self.manager
                    .register(candidate.key)
                    .map_err(|_| format!("{} 已被占用，请换一组", candidate.label))?;
                let _ = self.manager.unregister(candidate.key);
            }
        }
        self.update(&[]);
        self.bindings = next;
        Ok(())
    }

    pub fn update(&mut self, desired: &[Action]) -> bool {
        if self.requested == desired {
            return false;
        }
        self.requested = desired.to_vec();
        self.conflicts.clear();
        for binding in &self.bindings {
            let action = binding.action;
            if desired.contains(&action) {
                if !self.active.contains(&action) {
                    let registered = if action == Action::Peek {
                        self.hold = Hold::register(binding.key, self.hwnd);
                        self.hold.is_some()
                    } else {
                        self.manager.register(binding.key).is_ok()
                    };
                    if registered {
                        self.active.insert(action);
                    } else {
                        self.conflicts.push(binding.label.clone());
                    }
                }
            } else if self.active.remove(&action) {
                if action == Action::Peek {
                    self.hold = None;
                } else {
                    let _ = self.manager.unregister(binding.key);
                }
            }
        }
        true
    }

    pub fn take(&mut self) -> Vec<Action> {
        let mut actions = Vec::new();
        for event in TrayIconEvent::receiver().try_iter() {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                actions.push(Action::Open);
            }
        }
        for event in GlobalHotKeyEvent::receiver().try_iter() {
            if let Some(binding) = self.bindings.iter().find(|b| b.key.id() == event.id)
                && self.active.contains(&binding.action)
                && binding.action != Action::Peek
                && event.state == HotKeyState::Pressed
            {
                actions.push(binding.action);
            }
        }
        for event in MenuEvent::receiver().try_iter() {
            actions.push(match event.id.as_ref() {
                "open" => Action::Open,
                "connect" => Action::Connect,
                "choose_map" => Action::ChooseMap,
                "restart_reader" => Action::RestartReader,
                "detach" => Action::Detach,
                "exit" => Action::Exit,
                _ => continue,
            });
        }
        actions
    }

    pub fn hold(&mut self) -> Option<&mut Hold> {
        self.hold.as_mut().map(|(key, _registration)| key)
    }
}

impl Drop for Controls {
    fn drop(&mut self) {
        self.update(&[]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_settings_get_an_editable_hold_binding() {
        let mut keys: Bindings =
            serde_json::from_str(r#"{"collect":"Ctrl+1","photo":"F6"}"#).unwrap();
        assert_eq!(keys.peek, "`");
        assert!(keys.valid());
        keys.peek = "F6".into();
        assert!(!keys.valid());
        keys.peek.clear();
        assert!(keys.valid());
    }

    #[test]
    fn shortcuts_keep_existing_defaults_and_reject_conflicts() {
        let mut keys = Bindings::default();
        assert_eq!(keys.compile().unwrap().len(), 6);
        assert_eq!(keys.collect, "Alt+G");
        assert_eq!(keys.undo, "Alt+U");
        for candidate in ["Alt+Q", "Ctrl+1", "Ctrl+Shift+Z", "F6", "Alt+F3", ""] {
            keys.photo = candidate.into();
            assert!(keys.valid(), "{candidate}");
        }
        for candidate in [
            "W", "1", "Shift+A", "alt+g", "Alt+U", "Alt+M", "Alt+F7", "Alt+F8", "Alt+F4", "F12",
            "Super+Q", "Ctrl+Tab", "Alt",
        ] {
            keys.photo = candidate.into();
            assert!(!keys.valid(), "{candidate}");
        }
        keys.collect.clear();
        keys.photo = "Alt+G".into();
        assert!(keys.valid());
        keys.undo = "ALT+G".into();
        assert!(!keys.valid());
    }
}
