//! Rust owns the native windows. The map and HUD share a local, restricted WebView2 origin.
use crate::{
    Event, Paths,
    controls::{Action, Bindings},
    settings::{
        Bounds,
        display::{Display, Mini},
    },
    tracking::{Filter, Point},
    updates::media::Source,
    windows,
};
use anyhow::{Context, Result, ensure};
use serde::Deserialize;
use std::{
    fs::{self, File},
    io::BufReader,
    path::Path,
    sync::{Arc, RwLock},
};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    event_loop::{EventLoopProxy, EventLoopWindowTarget},
    platform::windows::{WindowBuilderExtWindows, WindowExtWindows},
    window::{Window, WindowBuilder},
};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Environment;
use wry::{
    NewWindowResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows,
    WebViewExtWindows,
};

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Command {
    PageReady,
    Program {
        request: crate::program::Request,
    },
    Sync {
        revision: u64,
        points: Vec<Point>,
        locked: Option<String>,
        suspended: bool,
        undo: bool,
    },
    Theme {
        day: bool,
    },
    Display {
        value: Display,
    },
    HudReady,
    MiniReady,
    EditMini,
    MiniEditorReady,
    MiniResult {
        value: Option<Mini>,
    },
    Seeded,
    Action {
        action: Action,
    },
    Filter {
        value: Filter,
    },
    Radius {
        value: u16,
    },
    Saved {
        message: String,
    },
    Popup {
        height: f64,
        photo: Option<Bounds>,
        id: Option<String>,
        generation: Option<u64>,
    },
    Keys {
        value: Option<Bindings>,
    },
    Recording {
        active: bool,
    },
    Editing {
        active: bool,
    },
    Offered {
        id: String,
        generation: u64,
    },
    Calibrated {
        value: Option<[f64; 3]>,
    },
    Cancel,
    Error {
        message: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Page {
    Map,
    Card,
    Hud,
    Mini,
    MiniEditor,
    Calibrate,
}

impl Page {
    fn accepts(self, command: &Command) -> bool {
        use Command::*;
        match command {
            Sync { .. }
            | PageReady
            | Program { .. }
            | Theme { .. }
            | Display { .. }
            | EditMini
            | Action { .. }
            | Seeded
            | Filter { .. }
            | Radius { .. }
            | Keys { .. }
            | Recording { .. }
            | Editing { .. }
            | Saved { .. }
            | Error { .. } => self == Self::Map,
            Popup { .. } => self == Self::Card,
            HudReady => self == Self::Hud,
            MiniReady => self == Self::Mini,
            MiniEditorReady | MiniResult { .. } => self == Self::MiniEditor,
            Offered { .. } => matches!(self, Self::Map | Self::Card),
            Calibrated { .. } | Cancel => self == Self::Calibrate,
        }
    }
}

pub struct View {
    pub web: WebView,
    pub window: Window,
}

pub struct Icon {
    data: Vec<u8>,
    width: u32,
    height: u32,
}
impl Icon {
    pub fn load(root: &Path) -> Result<Self> {
        let file = File::open(root.join("assets/icons/icon_character_head_1016.png"))?;
        let mut reader = png::Decoder::new(BufReader::new(file)).read_info()?;
        let mut data = vec![0; reader.output_buffer_size().context("请检查地图图标")?];
        let info = reader.next_frame(&mut data)?;
        ensure!(info.color_type == png::ColorType::Rgba, "图标格式错误");
        Ok(Self {
            data,
            width: info.width,
            height: info.height,
        })
    }
    pub fn tray(&self) -> Result<tray_icon::Icon> {
        Ok(tray_icon::Icon::from_rgba(
            self.data.clone(),
            self.width,
            self.height,
        )?)
    }
}

pub struct Host {
    context: WebContext,
    environment: Option<ICoreWebView2Environment>,
    pub icon: Icon,
    pub proxy: EventLoopProxy<Event>,
    root: Arc<RwLock<Arc<Source>>>,
    demo: bool,
    seed: String,
}

impl Host {
    #[cfg(test)]
    pub fn for_test(
        root: &Path,
        home: &Path,
        demo: bool,
        proxy: EventLoopProxy<Event>,
    ) -> Result<Self> {
        Self::new(
            &Paths {
                desktop: Path::new(env!("CARGO_MANIFEST_DIR")).to_owned(),
                map: root.to_owned(),
                home: home.to_owned(),
                demo,
            },
            proxy,
        )
    }

    pub fn new(paths: &Paths, proxy: EventLoopProxy<Event>) -> Result<Self> {
        let (root, home, demo) = (&paths.map, &paths.home, paths.demo);
        let icon = Icon::load(root)?;
        let seed = if !demo && home.join("initial-map.json").is_file() {
            let values: std::collections::BTreeMap<String, String> =
                serde_json::from_slice(&fs::read(home.join("initial-map.json"))?)?;
            serde_json::to_string(&values)?
        } else {
            "{}".into()
        };
        Ok(Self {
            context: WebContext::new(Some(home.join("webview"))),
            environment: None,
            icon,
            proxy,
            root: Arc::new(RwLock::new(Arc::new(Source::new(paths, root)?))),
            demo,
            seed,
        })
    }

    pub fn change_root(&mut self, paths: &Paths, path: &Path) -> Result<()> {
        let root = Source::new(paths, path)?;
        self.icon = Icon::load(path)?;
        *self.root.write().unwrap() = Arc::new(root);
        Ok(())
    }

    pub fn view(
        &mut self,
        target: &EventLoopWindowTarget<Event>,
        page: Page,
        area: Bounds,
        calibration: Option<[f64; 3]>,
    ) -> Result<View> {
        // After a relaunch the previous runtime can briefly hold this profile with
        // different compositor options (HRESULT_FROM_WIN32(ERROR_INVALID_STATE)).
        let mut retries = if self.environment.is_none() { 4 } else { 0 };
        loop {
            match self.create_view(target, page, area, calibration) {
                Err(error)
                    if retries > 0
                        && matches!(error.downcast_ref::<wry::Error>(),
                    Some(wry::Error::WebView2Error(webview2_com::Error::WindowsError(e)))
                        if e.code().0 as u32 == 0x8007139F) =>
                {
                    retries -= 1;
                    std::thread::sleep(std::time::Duration::from_millis(500));
                }
                result => return result.with_context(|| format!("无法打开随行地图窗口 {page:?}")),
            }
        }
    }

    fn create_view(
        &mut self,
        target: &EventLoopWindowTarget<Event>,
        page: Page,
        area: Bounds,
        calibration: Option<[f64; 3]>,
    ) -> Result<View> {
        let (path, title) = match page {
            Page::Map => (
                "desktop.html",
                if self.demo {
                    "截图演示 · 临时进度"
                } else {
                    "白银之城 · 随行地图"
                },
            ),
            Page::Card => ("card.html", "随行地图 · 附近资源"),
            Page::Hud => ("hud.html", "随行地图 · 单屏导航"),
            Page::Mini => ("hud.html", "随行地图 · 置顶小窗"),
            Page::MiniEditor => ("hud.html", "随行地图 · 调整置顶小窗"),
            Page::Calibrate => ("calibrate.html", "随行地图 · 小地图校准"),
        };
        let mut builder = WindowBuilder::new()
            .with_title(format!("{title}    |    Gucia Library / Hyperlayer"))
            .with_window_icon(Some(tao::window::Icon::from_rgba(
                self.icon.data.clone(),
                self.icon.width,
                self.icon.height,
            )?))
            .with_visible(false)
            .with_focused(false)
            .with_focusable(!matches!(page, Page::Card | Page::Hud | Page::Mini))
            .with_inner_size(PhysicalSize::new(
                area.width.max(1) as u32,
                area.height.max(1) as u32,
            ))
            .with_position(PhysicalPosition::new(area.x, area.y))
            .with_drag_and_drop(false);
        if page == Page::Map {
            builder = builder
                .with_min_inner_size(LogicalSize::new(800, 540))
                .with_skip_taskbar(cfg!(test));
        } else {
            builder = builder
                .with_decorations(false)
                .with_undecorated_shadow(false)
                .with_resizable(false)
                .with_skip_taskbar(true)
                .with_always_on_top(true)
                .with_transparent(matches!(page, Page::Calibrate | Page::MiniEditor));
        }
        let window = builder.build(target)?;
        windows::place(window.hwnd(), area);
        if matches!(page, Page::Card | Page::Hud | Page::Mini) {
            windows::overlay_style(window.hwnd(), false);
        }
        if page == Page::Map {
            windows::theme(window.hwnd(), false);
        }
        let proxy = self.proxy.clone();
        let root = self.root.clone();
        let boot = if page == Page::Map {
            format!(
                "{}({},{});",
                include_str!("../ui/init.js"),
                self.demo,
                self.seed
            )
        } else if matches!(page, Page::Mini | Page::MiniEditor) {
            format!(
                "window.__mini=true;window.__miniEditor={};",
                page == Page::MiniEditor
            )
        } else {
            format!(
                "window.__calibration={};",
                serde_json::to_string(&calibration)?
            )
        };
        let url = format!("gucia://localhost/{path}");
        let local = format!("http://gucia.localhost/{path}");
        let builder = WebViewBuilder::new_with_web_context(&mut self.context)
            .with_asynchronous_custom_protocol("gucia".into(), move |_, request, reply| {
                let map = root.read().unwrap().clone();
                map.serve(request, reply)
            })
            .with_url(url.clone())
            .with_incognito(self.demo)
            .with_initialization_script(boot)
            .with_navigation_handler(move |uri| {
                uri == url
                    || uri == local
                    || uri == "about:blank"
                    || (page == Page::Map && uri == "http://gucia.localhost/index.html")
            })
            .with_new_window_req_handler(move |uri, _| {
                // Keep author links in their own window, out of the local map and its IPC.
                if page == Page::Map && uri.starts_with("https://") {
                    NewWindowResponse::Allow
                } else {
                    NewWindowResponse::Deny
                }
            })
            .with_focused(false)
            .with_devtools(false)
            .with_hotkeys_zoom(false)
            .with_browser_accelerator_keys(false)
            .with_default_context_menus(false)
            .with_transparent(matches!(page, Page::Calibrate | Page::MiniEditor))
            .with_ipc_handler(move |request| {
                if request.uri().host() != Some("gucia.localhost")
                    || request.body().len() > 4 * 1024 * 1024
                {
                    return;
                }
                if let Ok(command) = serde_json::from_str::<Command>(request.body())
                    && page.accepts(&command)
                {
                    let _ = proxy.send_event(Event::Ui(command));
                }
            });
        // Keep a single browser environment for the map, card and calibration view.
        let builder = if let Some(environment) = &self.environment {
            builder.with_environment(environment.clone())
        } else {
            let software = std::env::var_os("GUCIA_SOFTWARE_RENDERING").is_some_and(|v| v == "1");
            builder.with_additional_browser_args(if software {
                "--disable-gpu --disable-gpu-compositing"
            } else {
                ""
            })
        };
        #[cfg(test)]
        let builder = builder.with_download_started_handler(|url, path| {
            if !url.starts_with("blob:http://gucia.localhost/")
                || path.extension().is_none_or(|ext| ext != "json")
            {
                return false;
            }
            *path = crate::smoke::test_export();
            true
        });
        let web = builder.build(&window)?;
        self.environment.get_or_insert_with(|| web.environment());
        Ok(View { web, window })
    }
}

impl View {
    pub fn hwnd(&self) -> isize {
        self.window.hwnd()
    }
    pub fn visible(&self) -> bool {
        windows::visible(self.hwnd())
    }
    pub fn eval(&self, script: &str) {
        let _ = self.web.evaluate_script(script);
    }
    pub fn show(&self, visible: bool) {
        windows::show(self.hwnd(), visible);
    }
    pub fn focus(&self) {
        self.show(true);
        windows::focus(self.hwnd());
        let _ = self.web.focus();
    }
}
